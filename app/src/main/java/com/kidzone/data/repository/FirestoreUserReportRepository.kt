package com.kidzone.data.repository

import com.google.firebase.firestore.FirebaseFirestore
import com.kidzone.R
import com.kidzone.data.remote.FirestoreCollections
import com.kidzone.domain.repository.UserReportRepository
import com.kidzone.logging.logFailure
import com.kidzone.utils.OpResult
import com.kidzone.utils.RepositoryException
import com.kidzone.utils.withFirestoreTimeout
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.tasks.await
import javax.inject.Inject
import javax.inject.Singleton

/**
 * 🎯 Odpowiedzialności:
 * - Zapis zgłoszeń użytkowników w kolekcji `user_reports`.
 */
@Singleton
class FirestoreUserReportRepository @Inject constructor(
    private val firestore: FirebaseFirestore,
    private val dailyLimits: DailyLimits
) : UserReportRepository {

    @Suppress("TooGenericExceptionCaught")
    override suspend fun reportUser(
        reportedUserId: String,
        reporterId: String,
        reason: String,
        comment: String
    ): OpResult<Unit> = try {
        require(reportedUserId.isNotBlank()) { "reportedUserId cannot be blank" }
        require(reporterId.isNotBlank()) { "reporterId cannot be blank" }
        require(reportedUserId != reporterId) { "cannot report yourself" }

        withFirestoreTimeout {
            val reports = firestore.collection(FirestoreCollections.USER_REPORTS)
            val previous = reports
                .whereEqualTo("reporterId", reporterId)
                .whereEqualTo("reportedUserId", reportedUserId)
                .get()
                .await()
            if (previous.documents.any { it.getString("status") == STATUS_PENDING }) {
                throw RepositoryException.AlreadyReported(R.string.error_already_reported_user)
            }
            // Samego zgłoszenia przed zapisem reguły nie pokażą, więc czytamy profil zgłaszającego.
            val reporter = firestore.collection(FirestoreCollections.USERS).document(reporterId)
            val counter = dailyLimits.counter(DailyLimit.REPORTS)
            firestore.writeOnServer(reporter) { transaction, _ ->
                val report = reports.document()
                counter.count(transaction, report.path)
                transaction.set(
                    report,
                    mapOf(
                        "reportedUserId" to reportedUserId,
                        "reporterId" to reporterId,
                        "reason" to reason,
                        "comment" to comment,
                        "createdAtMillis" to System.currentTimeMillis(),
                        "status" to STATUS_PENDING
                    )
                )
            }
        }
    } catch (e: CancellationException) {
        throw e
    } catch (e: Exception) {
        logFailure("reportUser", e)
        OpResult.failure(e)
    }

    private companion object {
        const val STATUS_PENDING = "pending"
    }
}
