package com.kidzone.data.repository

import com.google.firebase.firestore.FirebaseFirestore
import com.kidzone.data.local.ReviewDao
import com.kidzone.data.local.ReviewEntity
import com.kidzone.data.remote.FirestoreCollections
import com.kidzone.data.remote.dto.ReviewDto
import com.kidzone.domain.model.Review
import com.kidzone.domain.repository.ReviewRepository
import com.kidzone.R
import com.kidzone.logging.logFailure
import com.kidzone.sync.NetworkUtils
import com.kidzone.utils.AppConfig
import com.kidzone.utils.OpResult
import com.kidzone.utils.RepositoryException
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.flow.channelFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.launch
import kotlinx.coroutines.tasks.await
import javax.inject.Inject
import javax.inject.Singleton

/**
 * 🎯 Odpowiedzialności:
 * - Implementacja [ReviewRepository] oparta o Firestore + Room cache.
 * - Reaktywna obserwacja opinii dla miejsc i konkretnych użytkowników.
 * - Zarządzanie synchronizacją i usuwaniem opinii.
 *
 * 🔌 Strategia Cache:
 * - Wykorzystuje [ReviewDao] do udostępniania danych w trybie offline.
 */
@Singleton
class FirestoreReviewRepository @Inject constructor(
    private val firestore: FirebaseFirestore,
    private val reviewDao: ReviewDao,
    private val dailyLimits: DailyLimits
) : ReviewRepository {

    override fun observeReviewsForPlace(placeId: String): Flow<List<Review>> = channelFlow {
        if (placeId.isBlank()) {
            trySend(emptyList())
            return@channelFlow
        }

        val localFlow = reviewDao.observeByPlace(placeId)

        launch {
            val firestoreFlow = callbackFlow {
                val registration = reviewsCollection()
                    .whereEqualTo("placeId", placeId)
                    .addSnapshotListener { snapshot, error ->
                        if (error != null) {
                            close(error)
                            return@addSnapshotListener
                        }
                        val reviews = snapshot?.documents
                            ?.mapNotNull { it.toObject(ReviewDto::class.java) }
                            ?.filterNot { it.reportedAsSpam }
                            ?.map { it.toDomain() }
                            .orEmpty()
                        trySend(reviews)
                    }
                awaitClose { registration.remove() }
            }
            firestoreFlow.collect { reviews ->
                reviewDao.deleteByPlace(placeId)
                reviewDao.upsertAll(reviews.map(ReviewEntity::fromDomain))
            }
        }

        localFlow.collectLatest { entities ->
            trySend(entities.map { it.toDomain() })
        }
    }

    override fun observeReviewsByUser(userId: String): Flow<List<Review>> = channelFlow {
        if (userId.isBlank()) {
            trySend(emptyList())
            return@channelFlow
        }

        val localFlow = reviewDao.observeByUser(userId)

        // Uruchom synchronizację w tle
        launch {
            syncReviewsByUser(userId)
        }

        // 3. Emituj dane z Room.
        localFlow.collectLatest { entities ->
            trySend(entities.map { it.toDomain() })
        }
    }

    override suspend fun syncReviewsByUser(userId: String): OpResult<List<Review>> = try {
        if (userId.isBlank()) {
            OpResult.success(emptyList())
        } else {
            val snapshot = reviewsCollection()
                .whereEqualTo("userId", userId)
                .get()
                .await()

            val reviews = snapshot.documents
                .mapNotNull { it.toObject(ReviewDto::class.java)?.toDomain() }

            if (reviews.isNotEmpty()) {
                reviewDao.upsertAll(reviews.map { ReviewEntity.fromDomain(it) })
            }
            OpResult.success(reviews)
        }
    } catch (e: Exception) {
        logFailure("syncReviewsByUser", e)
        OpResult.failure(e)
    }

    override suspend fun addReview(review: Review): OpResult<Review> = try {
        require(review.placeId.isNotBlank()) { "Review.placeId cannot be blank" }
        require(review.rating in 1..5) { "Review.rating must be in range 1..5" }
        require(review.comment.length <= AppConfig.REVIEW_COMMENT_MAX_LENGTH) {
            "Review.comment exceeds the ${AppConfig.REVIEW_COMMENT_MAX_LENGTH} character limit"
        }

        val reviewId = review.id.ifBlank {
            reviewsCollection().document().id
        }

        val reviewWithId = review.copy(id = reviewId)

        val reference = reviewsCollection().document(reviewId)
        val counter = dailyLimits.counter(DailyLimit.REVIEWS)
        firestore.writeOnServer(reference) { transaction, current ->
            // Poprzednia próba mogła dotrzeć mimo błędu; reguły nie pozwalają zmienić daty dodania.
            val earlier = current.toObject(ReviewDto::class.java)
            val toSave = earlier?.let { reviewWithId.copy(createdAtMillis = it.createdAtMillis) } ?: reviewWithId
            if (earlier == null) counter.count(transaction, reference.path)
            transaction.set(reference, ReviewDto.fromDomain(toSave))
        }
        reviewDao.upsert(ReviewEntity.fromDomain(reviewWithId))
        OpResult.success(reviewWithId)
    } catch (e: Exception) {
        logFailure("addReview", e)
        if (NetworkUtils.isNetworkError(e)) {
            offlineSyncDisabledFailure()
        } else {
            OpResult.failure(e)
        }
    }

    override suspend fun updateReview(review: Review): OpResult<Review> = try {
        require(review.id.isNotBlank()) { "Review.id must be known for update" }
        require(review.rating in 1..5) { "Review.rating must be in range 1..5" }
        require(review.comment.length <= AppConfig.REVIEW_COMMENT_MAX_LENGTH) {
            "Review.comment exceeds the ${AppConfig.REVIEW_COMMENT_MAX_LENGTH} character limit"
        }

        val updatedReview = review.copy(updatedAtMillis = System.currentTimeMillis())

        val reference = reviewsCollection().document(updatedReview.id)
        firestore.writeOnServer(reference) { transaction, _ ->
            transaction.set(reference, ReviewDto.fromDomain(updatedReview))
        }
        reviewDao.upsert(ReviewEntity.fromDomain(updatedReview))
        OpResult.success(updatedReview)
    } catch (e: Exception) {
        logFailure("updateReview", e)
        if (NetworkUtils.isNetworkError(e)) {
            offlineSyncDisabledFailure()
        } else {
            OpResult.failure(e)
        }
    }

    override suspend fun reportReviewAsSpam(
        reviewId: String,
        reporterId: String,
        reason: String,
        comment: String
    ): OpResult<Unit> = try {
        require(reviewId.isNotBlank()) { "reviewId cannot be blank" }
        require(reporterId.isNotBlank()) { "reporterId cannot be blank" }

        val existing = firestore.collection(FirestoreCollections.REVIEW_REPORTS)
            .whereEqualTo("reporterId", reporterId)
            .whereEqualTo("reviewId", reviewId)
            .get()
            .await()
        if (existing.documents.isNotEmpty()) {
            throw RepositoryException.AlreadyReported(R.string.error_already_reported_review)
        }

        val reportData = mapOf(
            "reviewId" to reviewId,
            "reporterId" to reporterId,
            "reason" to reason,
            "comment" to comment,
            "createdAtMillis" to System.currentTimeMillis(),
            "status" to "pending"
        )
        // Samego zgłoszenia przed zapisem reguły nie pokażą, więc czytamy profil zgłaszającego.
        val reporter = firestore.collection(FirestoreCollections.USERS).document(reporterId)
        val counter = dailyLimits.counter(DailyLimit.REPORTS)
        firestore.writeOnServer(reporter) { transaction, _ ->
            val report = firestore.collection(FirestoreCollections.REVIEW_REPORTS).document()
            counter.count(transaction, report.path)
            transaction.set(report, reportData)
        }
        OpResult.success(Unit)
    } catch (e: Exception) {
        logFailure("reportReviewAsSpam", e)
        OpResult.failure(e)
    }

    override suspend fun getReportedReviews(userId: String): Set<String> = try {
        val snapshot = firestore.collection(FirestoreCollections.REVIEW_REPORTS)
            .whereEqualTo("reporterId", userId)
            .get()
            .await()
        snapshot.documents.mapNotNull { it.getString("reviewId") }.toSet()
    } catch (e: Exception) {
        logFailure("getReportedReviews", e)
        emptySet()
    }

    override suspend fun deleteReview(reviewId: String): OpResult<Unit> = try {
        require(reviewId.isNotBlank()) { "reviewId cannot be blank" }

        val reference = reviewsCollection().document(reviewId)
        firestore.writeOnServer(reference) { transaction, current ->
            // Poprzednia próba mogła już usunąć dokument mimo błędu.
            if (current.exists()) transaction.delete(reference)
        }
        reviewDao.deleteById(reviewId)
        OpResult.success(Unit)
    } catch (e: Exception) {
        logFailure("deleteReview", e)
        if (NetworkUtils.isNetworkError(e)) {
            offlineSyncDisabledFailure()
        } else {
            OpResult.failure(e)
        }
    }

    private fun reviewsCollection() = firestore.collection(FirestoreCollections.REVIEWS)

    private fun <T> offlineSyncDisabledFailure(): OpResult<T> =
        OpResult.failure(RepositoryException.OfflineSyncDisabled(R.string.error_offline_sync_disabled))
}
