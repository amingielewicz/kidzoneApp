package com.kidzone.data.repository

import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.Source
import com.kidzone.R
import com.kidzone.analytics.PerformanceTraces
import com.kidzone.data.local.PlaceDao
import com.kidzone.data.local.PlaceEntity
import com.kidzone.data.remote.FirestoreCollections
import com.kidzone.data.remote.dto.PlaceDto
import com.kidzone.domain.model.PagedResult
import com.kidzone.domain.model.GeoBounds
import com.kidzone.domain.model.Place
import com.kidzone.domain.model.PlaceCategory
import com.kidzone.domain.repository.PlaceRepository
import com.kidzone.logging.logFailure
import com.kidzone.sync.SyncManager
import com.kidzone.utils.AppConfig
import com.kidzone.utils.GeoHash
import com.kidzone.utils.OpResult
import com.kidzone.utils.RepositoryException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.*
import kotlinx.coroutines.launch
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withTimeoutOrNull
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeoutException
import javax.inject.Inject
import javax.inject.Singleton
import kotlin.math.*

/**
 * 🎯 Odpowiedzialności:
 * - Implementacja [PlaceRepository] integrująca Firestore z lokalnym cache Room.
 * - Obsługa zaawansowanych zapytań przestrzennych z wykorzystaniem geohashy.
 * - Zarządzanie kolejką synchronizacji operacji modyfikujących.
 *
 * ⚙️ Techniczne:
 * - Wykorzystuje ConcurrentHashMap do cache'owania wyników zapytań o geohashe.
 * - Implementuje logikę "server-wins" poprzez transakcje przy aktualizacji zdjęć.
 */
@Singleton
class FirestorePlaceRepository @Inject constructor(
    private val firestore: FirebaseFirestore,
    private val placeDao: PlaceDao,
    private val syncManager: SyncManager,
    private val performanceTraces: PerformanceTraces,
    private val dailyLimits: DailyLimits
) : PlaceRepository {

    companion object {
        private const val GEO_QUERY_LIMIT = 1500
        private const val MAP_LOAD_TIMEOUT_MS = 10_000L
        private const val KM_PER_DEGREE = 111.0
        private const val MIN_LONGITUDE_COSINE = 0.1
        private const val ROOM_CURSOR_PREFIX = "room:"
        private const val CHANGE_REQUEST_COMMENT_MAX_LENGTH = 500
    }

    private val mapPlacesLoader = MapPlacesLoader(fetchCell = ::fetchMapCell)

    private data class PlacesQueryKey(val category: PlaceCategory?, val query: String?)
    private val sharedPlaceFlows = ConcurrentHashMap<PlacesQueryKey, Flow<List<Place>>>()

    override fun observePlaces(category: PlaceCategory?, query: String?): Flow<List<Place>> {
        val normalizedQuery = query?.trim()?.takeIf { it.isNotEmpty() }
        val key = PlacesQueryKey(category, normalizedQuery)
        return sharedPlaceFlows.getOrPut(key) {
            placeDao.observeAll(GEO_QUERY_LIMIT)
                .map { list ->
                    list.map { it.toDomain() }
                        .filter { category == null || it.category == category }
                }
        }
    }

    override fun observePlacesByOwner(ownerUserId: String): Flow<List<Place>> = channelFlow {
        if (ownerUserId.isBlank()) {
            trySend(emptyList())
            return@channelFlow
        }

        val localFlow = placeDao.observeByOwner(ownerUserId)

        // Uruchom synchronizację w tle
        launch {
            syncPlacesByOwner(ownerUserId)
        }

        localFlow.collectLatest { entities ->
            trySend(entities.map { it.toDomain() })
        }
    }

    override suspend fun syncPlacesByOwner(ownerUserId: String): OpResult<List<Place>> = try {
        if (ownerUserId.isBlank()) {
            OpResult.success(emptyList())
        } else {
            val snapshot = firestore.collection(FirestoreCollections.PLACES)
                .whereEqualTo("ownerUserId", ownerUserId)
                .get()
                .await()

            val places = snapshot.documents.mapNotNull { it.toObject(PlaceDto::class.java)?.toDomain() }
            if (places.isNotEmpty()) {
                placeDao.upsertAll(places.map { PlaceEntity.fromDomain(it) })
            }
            OpResult.success(places)
        }
    } catch (e: Exception) {
        logFailure("syncPlacesByOwner", e)
        OpResult.failure(e)
    }

    override suspend fun getPlace(placeId: String): OpResult<Place> =
        performanceTraces.measureResult(PerformanceTraces.PLACE_LOAD) {
            try {
                val doc = firestore.collection(FirestoreCollections.PLACES).document(placeId).get().await()
                val place = doc.toObject(PlaceDto::class.java)?.toDomain()
                if (place != null) OpResult.success(place) else OpResult.failure(Exception("Not found"))
            } catch (e: Exception) {
                logFailure("getPlace", e)
                val cached = placeDao.getById(placeId)
                if (cached != null) OpResult.success(cached.toDomain()) else OpResult.failure(e)
            }
        }

    override suspend fun getPlacesNear(latitude: Double, longitude: Double, radiusKm: Double): OpResult<List<Place>> =
        performanceTraces.measureResult(PerformanceTraces.NEARBY_PLACES_LOAD) {
            try {
                val precision = GeoHash.prefixLengthForRadius(radiusKm)
                val hash = GeoHash.encode(latitude, longitude, precision)
                val hashEnd = hash.substring(0, hash.length - 1) + (hash.last() + 1)
                val snapshot = firestore.collection(FirestoreCollections.PLACES)
                    .whereGreaterThanOrEqualTo("geohash", hash)
                    .whereLessThan("geohash", hashEnd)
                    .limit(GEO_QUERY_LIMIT.toLong()).get().await()
                val places = snapshot.documents.mapNotNull { it.toObject(PlaceDto::class.java)?.toDomain() }
                if (places.isNotEmpty()) placeDao.upsertAll(places.map(PlaceEntity::fromDomain))
                OpResult.success(places)
            } catch (e: Exception) {
                logFailure("getPlacesNear", e)
                val cached = getCachedPlacesNear(latitude, longitude, radiusKm)
                if (cached.isNotEmpty()) {
                    OpResult.success(cached)
                } else {
                    OpResult.failure(e)
                }
            }
        }

    override suspend fun getCachedPlacesNear(latitude: Double, longitude: Double, radiusKm: Double): List<Place> {
        // Calculate bounds around (lat, lng) and query local Room DB
        val latDelta = radiusKm / KM_PER_DEGREE
        // Adjust longitude delta based on latitude
        val lngDelta = radiusKm / (KM_PER_DEGREE * cos(Math.toRadians(latitude)).coerceAtLeast(MIN_LONGITUDE_COSINE))

        val bounds = GeoBounds(
            north = latitude + latDelta,
            east = longitude + lngDelta,
            south = latitude - latDelta,
            west = longitude - lngDelta
        )

        val cached = if (bounds.west <= bounds.east) {
            placeDao.getPlacesInBounds(bounds.north, bounds.east, bounds.south, bounds.west, GEO_QUERY_LIMIT)
        } else {
            placeDao.getPlacesInWrappedBounds(bounds.north, bounds.east, bounds.south, bounds.west, GEO_QUERY_LIMIT)
        }

        return cached.map { it.toDomain() }
    }

    override suspend fun getTopPlaces(limit: Int): OpResult<List<Place>> =
        performanceTraces.measureResult(PerformanceTraces.TOP_PLACES_LOAD) {
            try {
                val snapshot = firestore.collection(FirestoreCollections.PLACES)
                    .orderBy("averageRating", com.google.firebase.firestore.Query.Direction.DESCENDING)
                    .limit(limit.toLong()).get().await()
                val places = snapshot.documents.mapNotNull { it.toObject(PlaceDto::class.java)?.toDomain() }
                placeDao.upsertAll(places.map(PlaceEntity::fromDomain))
                OpResult.success(places)
            } catch (e: Exception) {
                logFailure("getTopPlaces", e)
                val cached = placeDao.getTopPlaces(limit)
                if (cached.isNotEmpty()) OpResult.success(cached.map { it.toDomain() }) else OpResult.failure(e)
            }
        }

    override suspend fun getPlacesInBounds(
        bounds: GeoBounds,
        category: PlaceCategory?,
        limit: Int
    ): OpResult<List<Place>> = performanceTraces.measureResult(PerformanceTraces.MAP_PLACES_LOAD) {
        try {
            val remote = withTimeoutOrNull(MAP_LOAD_TIMEOUT_MS) { mapPlacesLoader.load(bounds) }
                ?: throw TimeoutException("Map places timeout")
            if (remote.isNotEmpty()) placeDao.upsertAll(remote.map(PlaceEntity::fromDomain))
            OpResult.success(
                remote.filter { category == null || it.category == category }
                    .sortedByDescending { it.averageRating }
                    .take(limit)
            )
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            logFailure("getPlacesInBounds", e)
            // Room zna tylko miejsca już oglądane, więc zastępuje serwer wyłącznie przy błędzie.
            val cached = getCachedPlacesInBounds(bounds, category, limit)
            if (cached.isNotEmpty()) OpResult.success(cached) else OpResult.failure(e)
        }
    }

    private suspend fun fetchMapCell(prefix: String, limit: Int): List<Place> =
        firestore.collection(FirestoreCollections.PLACES)
            .whereGreaterThanOrEqualTo("geohash", prefix)
            .whereLessThanOrEqualTo("geohash", prefix + "\uf8ff")
            .limit(limit.toLong())
            .get(Source.SERVER)
            .await()
            .documents
            .mapNotNull { it.toObject(PlaceDto::class.java)?.toDomain() }

    private suspend fun getCachedPlacesInBounds(bounds: GeoBounds, category: PlaceCategory?, limit: Int): List<Place> {
        val cached = if (bounds.west <= bounds.east) {
            placeDao.getPlacesInBounds(bounds.north, bounds.east, bounds.south, bounds.west, limit)
        } else {
            placeDao.getPlacesInWrappedBounds(bounds.north, bounds.east, bounds.south, bounds.west, limit)
        }
        return cached.map { it.toDomain() }.filter { category == null || it.category == category }.take(limit)
    }

    override suspend fun getPlacesPage(
        pageSize: Int,
        cursor: String?,
        category: PlaceCategory?,
        query: String?
    ): OpResult<PagedResult<Place>> {
        val traceName = if (query.isNullOrBlank()) {
            PerformanceTraces.PLACES_PAGE_LOAD
        } else {
            PerformanceTraces.PLACE_SEARCH_LOAD
        }
        return performanceTraces.measureResult(traceName) {
            try {
                val q = buildPlacesQuery(category, query, cursor)
                val snap = q.limit((pageSize + 1).toLong()).get().await()
                processRemotePlaces(snap, pageSize, cursor, category, query)
            } catch (e: Exception) {
                logFailure("getPlacesPage", e)
                handleGetPlacesPageError(e, pageSize, category, query, cursor)
            }
        }
    }

    private suspend fun buildPlacesQuery(
        category: PlaceCategory?,
        query: String?,
        cursor: String?
    ): com.google.firebase.firestore.Query {
        var q = placesCollection() as com.google.firebase.firestore.Query
        if (category != null) q = q.whereEqualTo("category", category.name)

        q = if (!query.isNullOrBlank()) {
            q.orderBy("name")
        } else {
            q.orderBy("createdAtMillis", com.google.firebase.firestore.Query.Direction.DESCENDING)
        }

        if (!cursor.isNullOrBlank() && !cursor.startsWith(ROOM_CURSOR_PREFIX)) {
            val cs = placesCollection().document(cursor).get().await()
            if (cs.exists()) q = q.startAfter(cs)
        } else if (!query.isNullOrBlank()) {
            q = q.startAt(query)
        }

        if (!query.isNullOrBlank()) q = q.endAt(query + "\uf8ff")
        return q
    }

    private suspend fun processRemotePlaces(
        snap: com.google.firebase.firestore.QuerySnapshot,
        pageSize: Int,
        cursor: String?,
        category: PlaceCategory?,
        query: String?
    ): OpResult<PagedResult<Place>> {
        val docs = snap.documents
        val hasMore = docs.size > pageSize
        val page = if (hasMore) docs.take(pageSize) else docs
        val places = page.mapNotNull { it.toObject(PlaceDto::class.java)?.toDomain() }

        if (places.isNotEmpty()) {
            placeDao.upsertAll(places.map(PlaceEntity::fromDomain))
        } else if (cursor == null && query.isNullOrBlank() && category == null) {
            // Self-heal: Firestore returned success but empty list for unfiltered query.
            val cached = placeDao.getRecentPlaces(pageSize)
            if (cached.isNotEmpty()) {
                return OpResult.success(PagedResult(cached.map { it.toDomain() }, null))
            }
        }

        return OpResult.success(PagedResult(places, if (hasMore) page.lastOrNull()?.id else null))
    }

    private suspend fun handleGetPlacesPageError(
        e: Exception,
        pageSize: Int,
        category: PlaceCategory?,
        query: String?,
        cursor: String?
    ): OpResult<PagedResult<Place>> {
        // Fallback to local cache on any network/firestore error
        val cached = if (cursor == null) {
            placeDao.getPlacesPage(category?.name, query, pageSize, 0)
        } else {
            emptyList()
        }

        return if (cached.isNotEmpty()) {
            OpResult.success(PagedResult(cached.map { it.toDomain() }, null))
        } else {
            OpResult.failure(e)
        }
    }

    override suspend fun addPlace(place: Place): OpResult<Place> =
        performanceTraces.measureResult(PerformanceTraces.ADD_PLACE) {
            try {
                val placeId = place.id.ifBlank {
                    placesCollection().document().id
                }

                val placeWithId = place.copy(id = placeId)

                val reference = placesCollection().document(placeId)
                val counter = dailyLimits.counter(DailyLimit.PLACES)
                firestore.writeOnServer(reference) { transaction, current ->
                    // Poprzednia próba mogła dotrzeć mimo błędu; pól chronionych przez reguły nie zmieniamy.
                    val earlier = current.toObject(PlaceDto::class.java)?.toDomain()
                    val toSave = if (earlier == null) {
                        placeWithId
                    } else {
                        placeWithId.copy(
                            createdAtMillis = earlier.createdAtMillis,
                            averageRating = earlier.averageRating,
                            reviewsCount = earlier.reviewsCount
                        )
                    }
                    if (earlier == null) counter.count(transaction, reference.path)
                    transaction.set(reference, PlaceDto.fromDomain(toSave))
                }
                mapPlacesLoader.invalidate()

                placeDao.upsert(
                    PlaceEntity.fromDomain(placeWithId)
                )

                OpResult.success(placeWithId)
            } catch (e: Exception) {
                logFailure("addPlace", e)
                OpResult.failure(e)
            }
        }

    override suspend fun updatePlace(place: Place): OpResult<Place> = try {
        val reference = placesCollection().document(place.id)
        firestore.writeOnServer(reference) { transaction, _ ->
            transaction.set(reference, PlaceDto.fromDomain(place))
        }
        mapPlacesLoader.invalidate()
        placeDao.upsert(PlaceEntity.fromDomain(place))
        OpResult.success(place)
    } catch (e: Exception) {
        logFailure("updatePlace", e)
        OpResult.failure(e)
    }

    override suspend fun deletePlace(id: String): OpResult<Unit> = try {
        val reference = placesCollection().document(id)
        firestore.writeOnServer(reference) { transaction, current ->
            // Poprzednia próba mogła już usunąć dokument mimo błędu.
            if (current.exists()) transaction.delete(reference)
        }
        mapPlacesLoader.invalidate()
        placeDao.deleteById(id)
        OpResult.success(Unit)
    } catch (e: Exception) {
        logFailure("deletePlace", e)
        OpResult.failure(e)
    }

    override suspend fun reportPlace(
        placeId: String,
        reporterId: String,
        reason: String,
        comment: String
    ): OpResult<Unit> = try {
        require(placeId.isNotBlank()) { "placeId cannot be blank" }
        require(reporterId.isNotBlank()) { "reporterId cannot be blank" }

        val existing = firestore.collection(FirestoreCollections.PLACE_REPORTS)
            .whereEqualTo("reporterId", reporterId)
            .whereEqualTo("placeId", placeId)
            .get()
            .await()
        if (existing.documents.isNotEmpty()) {
            throw RepositoryException.AlreadyReported(R.string.error_already_reported_place)
        }

        val counter = dailyLimits.counter(DailyLimit.REPORTS)
        firestore.writeOnServer(userDocument(reporterId)) { transaction, _ ->
            val report = firestore.collection(FirestoreCollections.PLACE_REPORTS).document()
            counter.count(transaction, report.path)
            transaction.set(
                report,
                mapOf(
                    "placeId" to placeId,
                    "reporterId" to reporterId,
                    "reason" to reason,
                    "comment" to comment,
                    "createdAtMillis" to System.currentTimeMillis(),
                    "status" to "pending"
                )
            )
        }
        OpResult.success(Unit)
    } catch (e: Exception) {
        logFailure("reportPlace", e)
        OpResult.failure(e)
    }

    @Suppress("LongMethod")
    override suspend fun submitChangeRequest(
        placeId: String,
        requesterId: String,
        changes: Map<String, Any>,
        type: String,
        comment: String
    ): OpResult<Unit> = try {
        require(placeId.isNotBlank()) { "placeId cannot be blank" }
        require(requesterId.isNotBlank()) { "requesterId cannot be blank" }
        require(changes.isNotEmpty()) { "changes cannot be empty" }

        val sanitizedComment = comment
            .trim()
            .take(CHANGE_REQUEST_COMMENT_MAX_LENGTH)

        if (type == "EDIT") {
            require(sanitizedComment.isNotBlank()) { "comment cannot be blank" }
        }

        val completed = withTimeoutOrNull(AppConfig.WRITE_TIMEOUT_MS) {
            val existingRequests = firestore
                .collection(FirestoreCollections.PLACE_CHANGE_REQUESTS)
                .whereEqualTo("reporterId", requesterId)
                .get()
                .await()

            val duplicateExists = existingRequests.documents.any { document ->
                val existingPlaceId = document.getString("placeId")
                val existingType = document.getString("type")
                val existingStatus = document.getString("status")
                val existingChanges = document.get("changes") as? Map<*, *>

                existingPlaceId == placeId &&
                        existingType == type &&
                        existingStatus == "pending" &&
                        existingChanges == changes
            }

            if (duplicateExists) {
                throw RepositoryException.AlreadyReported(
                    R.string.error_duplicate_change_request
                )
            }

            val counter = dailyLimits.counter(DailyLimit.CHANGES)
            firestore.writeOnServer(userDocument(requesterId)) { transaction, _ ->
                val request = firestore.collection(FirestoreCollections.PLACE_CHANGE_REQUESTS).document()
                counter.count(transaction, request.path)
                transaction.set(
                    request,
                    mapOf(
                        "placeId" to placeId,
                        "requesterId" to requesterId,
                        "reporterId" to requesterId,
                        "changes" to changes,
                        "comment" to sanitizedComment,
                        "type" to type,
                        "createdAtMillis" to System.currentTimeMillis(),
                        "status" to "pending"
                    )
                )
            }

            true
        }

        if (completed == null) {
            OpResult.failure(
                RepositoryException.Timeout(
                    R.string.error_timeout_report_place
                )
            )
        } else {
            OpResult.success(Unit)
        }
    } catch (e: Exception) {
        logFailure("submitChangeRequest", e)
        OpResult.failure(e)
    }

    override suspend fun reportPhoto(
        photoUrl: String,
        reporterId: String,
        reason: String,
        comment: String
    ): OpResult<Unit> = try {
        require(photoUrl.isNotBlank()) { "photoUrl cannot be blank" }
        require(reporterId.isNotBlank()) { "reporterId cannot be blank" }

        val existing = firestore.collection(FirestoreCollections.PHOTO_REPORTS)
            .whereEqualTo("reporterId", reporterId)
            .whereEqualTo("photoUrl", photoUrl)
            .get()
            .await()
        if (existing.documents.isNotEmpty()) {
            throw RepositoryException.AlreadyReported(R.string.error_already_reported_photo)
        }

        val counter = dailyLimits.counter(DailyLimit.REPORTS)
        firestore.writeOnServer(userDocument(reporterId)) { transaction, _ ->
            val report = firestore.collection(FirestoreCollections.PHOTO_REPORTS).document()
            counter.count(transaction, report.path)
            transaction.set(
                report,
                mapOf(
                    "photoUrl" to photoUrl,
                    "reporterId" to reporterId,
                    "reason" to reason,
                    "comment" to comment,
                    "createdAtMillis" to System.currentTimeMillis(),
                    "status" to "pending"
                )
            )
        }
        OpResult.success(Unit)
    } catch (e: Exception) {
        logFailure("reportPhoto", e)
        OpResult.failure(e)
    }

    override suspend fun addPhotoUrl(
        placeId: String,
        photoUrl: String,
        uploadedByUserId: String,
        photoHash: String
    ): OpResult<Unit> = try {
        require(placeId.isNotBlank()) { "placeId cannot be blank" }
        require(photoUrl.isNotBlank()) { "photoUrl cannot be blank" }
        require(uploadedByUserId.isNotBlank()) { "uploadedByUserId cannot be blank" }
        require(photoHash.isNotBlank()) { "photoHash cannot be blank" }

        val reference = placesCollection().document(placeId)
        firestore.writeOnServer(reference) { transaction, current ->
            val place = current.toObject(PlaceDto::class.java)?.toDomain()
                ?: throw RepositoryException.Generic(R.string.error_load_place)
            transaction.update(
                reference,
                mapOf(
                    "photoUrls" to (place.photoUrls + photoUrl).distinct(),
                    "photoUploadedBy" to (place.photoUploadedBy + (photoUrl to uploadedByUserId)),
                    "photoHashes" to (place.photoHashes + (photoUrl to photoHash))
                )
            )
        }
        OpResult.success(Unit)
    } catch (e: Exception) {
        logFailure("addPhotoUrl", e)
        OpResult.failure(e)
    }

    override suspend fun removePhotoUrl(
        placeId: String,
        photoUrl: String
    ): OpResult<Unit> = try {
        require(placeId.isNotBlank()) { "placeId cannot be blank" }
        require(photoUrl.isNotBlank()) { "photoUrl cannot be blank" }

        // Transakcja, żeby nie skasować zdjęcia dodanego w tej samej chwili przez kogoś innego.
        val reference = placesCollection().document(placeId)
        firestore.writeOnServer(reference) { transaction, current ->
            val place = current.toObject(PlaceDto::class.java)?.toDomain()
                ?: throw RepositoryException.Generic(R.string.error_load_place)
            transaction.update(
                reference,
                mapOf(
                    "photoUrls" to place.photoUrls.filterNot { it == photoUrl },
                    "photoUploadedBy" to place.photoUploadedBy - photoUrl,
                    "photoHashes" to place.photoHashes - photoUrl
                )
            )
        }
        OpResult.success(Unit)
    } catch (e: Exception) {
        logFailure("removePhotoUrl", e)
        OpResult.failure(e)
    }

    override suspend fun hasUserReportedPlace(placeId: String, userId: String): Boolean = try {
        firestore.collection(FirestoreCollections.PLACE_REPORTS)
            .whereEqualTo("reporterId", userId)
            .whereEqualTo("placeId", placeId)
            .limit(1)
            .get()
            .await()
            .documents
            .isNotEmpty()
    } catch (e: Exception) {
        logFailure("hasUserReportedPlace", e)
        false
    }

    override suspend fun getReportedPhotos(userId: String): Set<String> = try {
        firestore.collection(FirestoreCollections.PHOTO_REPORTS)
            .whereEqualTo("reporterId", userId)
            .get()
            .await()
            .documents
            .mapNotNull { it.getString("photoUrl") }
            .toSet()
    } catch (e: Exception) {
        logFailure("getReportedPhotos", e)
        emptySet()
    }

    /** Dokument, który zgłaszający może czytać; samych zgłoszeń przed zapisem reguły nie pokażą. */
    private fun userDocument(userId: String) =
        firestore.collection(FirestoreCollections.USERS).document(userId)

    private fun placesCollection() = firestore.collection(FirestoreCollections.PLACES)
}
