package com.kidzone.data.repository

import com.google.firebase.firestore.FirebaseFirestore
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
import com.kidzone.sync.SyncManager
import com.kidzone.utils.AppConfig
import com.kidzone.utils.GeoHash
import com.kidzone.utils.OpResult
import com.kidzone.utils.RepositoryException
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.coroutineScope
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
    private val performanceTraces: PerformanceTraces
) : PlaceRepository {

    companion object {
        private const val GEO_QUERY_LIMIT = 1500
        private const val MAP_GEOHASH_PREFIX_LIMIT = 9 // 3x3 grid (much faster loading)
        private const val PER_PREFIX_FETCH_LIMIT = 200
        private const val KM_PER_DEGREE = 111.0
        private const val MIN_LONGITUDE_COSINE = 0.1
        private const val ROOM_CURSOR_PREFIX = "room:"
        private const val CHANGE_REQUEST_COMMENT_MAX_LENGTH = 500
    }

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
        OpResult.failure(e)
    }

    override suspend fun getPlace(placeId: String): OpResult<Place> =
        performanceTraces.measureResult(PerformanceTraces.PLACE_LOAD) {
            try {
                val doc = firestore.collection(FirestoreCollections.PLACES).document(placeId).get().await()
                val place = doc.toObject(PlaceDto::class.java)?.toDomain()
                if (place != null) OpResult.success(place) else OpResult.failure(Exception("Not found"))
            } catch (e: Exception) {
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
                val cached = placeDao.getTopPlaces(limit)
                if (cached.isNotEmpty()) OpResult.success(cached.map { it.toDomain() }) else OpResult.failure(e)
            }
        }

    override suspend fun getPlacesInBounds(bounds: GeoBounds, category: PlaceCategory?, limit: Int): OpResult<List<Place>> {
        return performanceTraces.measureResult(PerformanceTraces.MAP_PLACES_LOAD) {
            val cached = getCachedPlacesInBounds(bounds, category, limit)
            if (cached.isNotEmpty()) {
                OpResult.success(cached)
            } else {
                try {
                    val remote = fetchRemotePlacesInBounds(bounds, category, limit)
                    if (remote.isNotEmpty()) placeDao.upsertAll(remote.map(PlaceEntity::fromDomain))
                    OpResult.success(remote)
                } catch (e: Exception) { OpResult.failure(e) }
            }
        }
    }

    private suspend fun fetchRemotePlacesInBounds(bounds: GeoBounds, category: PlaceCategory?, limit: Int): List<Place> {
        val prefixes = viewportPrefixes(bounds)
        return coroutineScope {
            prefixes.map { prefix ->
                async { fetchPlacesForPrefix(prefix, PER_PREFIX_FETCH_LIMIT) }
            }.awaitAll()
        }.flatten().distinctBy { it.id }
            .filter { bounds.contains(it.latitude, it.longitude) }
            .filter { category == null || it.category == category }
            .sortedByDescending { it.averageRating }
            .take(limit)
    }

    private suspend fun fetchPlacesForPrefix(prefix: String, limit: Int): List<Place> = try {
        firestore.collection(FirestoreCollections.PLACES)
            .whereGreaterThanOrEqualTo("geohash", prefix)
            .whereLessThanOrEqualTo("geohash", prefix + "\uf8ff")
            .orderBy("geohash")
            .orderBy("averageRating", com.google.firebase.firestore.Query.Direction.DESCENDING)
            .limit(limit.toLong()).get().await().documents.mapNotNull { it.toObject(PlaceDto::class.java)?.toDomain() }
    } catch (e: Exception) {
        firestore.collection(FirestoreCollections.PLACES)
            .whereGreaterThanOrEqualTo("geohash", prefix)
            .whereLessThanOrEqualTo("geohash", prefix + "\uf8ff")
            .limit(limit.toLong()).get().await().documents.mapNotNull { it.toObject(PlaceDto::class.java)?.toDomain() }
    }

    private suspend fun getCachedPlacesInBounds(bounds: GeoBounds, category: PlaceCategory?, limit: Int): List<Place> {
        val cached = if (bounds.west <= bounds.east) {
            placeDao.getPlacesInBounds(bounds.north, bounds.east, bounds.south, bounds.west, limit)
        } else {
            placeDao.getPlacesInWrappedBounds(bounds.north, bounds.east, bounds.south, bounds.west, limit)
        }
        return cached.map { it.toDomain() }.filter { category == null || it.category == category }.take(limit)
    }

    private fun viewportPrefixes(bounds: GeoBounds): List<String> {
        val latSpan = bounds.north - bounds.south
        val lngSpan = if (bounds.west <= bounds.east) bounds.east - bounds.west else 360.0 - bounds.west + bounds.east
        val radiusKm = max(latSpan * KM_PER_DEGREE, lngSpan * KM_PER_DEGREE * cos(Math.toRadians(bounds.centerLatitude)).coerceAtLeast(MIN_LONGITUDE_COSINE)) / 2.0
        val precision = when {
            radiusKm < 10 -> 5
            radiusKm < 50 -> 4
            else -> 3
        }
        val steps = 3
        val lats = (0 until steps).map { bounds.south + latSpan * it / (steps - 1) }
        val lngs = (0 until steps).map {
            var lng = bounds.west + lngSpan * it / (steps - 1)
            if (lng > 180.0) lng -= 360.0
            if (lng < -180.0) lng += 360.0
            lng
        }
        return lats.flatMap { la -> lngs.map { lo -> GeoHash.encode(la, lo, precision) } }.distinct().take(MAP_GEOHASH_PREFIX_LIMIT)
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

                placesCollection()
                    .document(placeId)
                    .set(PlaceDto.fromDomain(placeWithId))
                    .await()

                placeDao.upsert(
                    PlaceEntity.fromDomain(placeWithId)
                )

                OpResult.success(placeWithId)
            } catch (e: Exception) {
                OpResult.failure(e)
            }
        }

    override suspend fun updatePlace(place: Place): OpResult<Place> = try {
        placesCollection().document(place.id).set(PlaceDto.fromDomain(place)).await()
        placeDao.upsert(PlaceEntity.fromDomain(place))
        OpResult.success(place)
    } catch (e: Exception) { OpResult.failure(e) }

    override suspend fun deletePlace(id: String): OpResult<Unit> = try {
        placesCollection().document(id).delete().await()
        placeDao.deleteById(id)
        OpResult.success(Unit)
    } catch (e: Exception) { OpResult.failure(e) }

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

        val completed = withTimeoutOrNull(AppConfig.WRITE_TIMEOUT_MS) {
            firestore.collection(FirestoreCollections.PLACE_REPORTS)
                .add(
                    mapOf(
                        "placeId" to placeId,
                        "reporterId" to reporterId,
                        "reason" to reason,
                        "comment" to comment,
                        "createdAtMillis" to System.currentTimeMillis(),
                        "status" to "pending"
                    )
                )
                .await()
            true
        }
        if (completed == null) {
            OpResult.failure(RepositoryException.Timeout(R.string.error_timeout_report_place))
        } else {
            OpResult.success(Unit)
        }
    } catch (e: Exception) {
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

            firestore
                .collection(FirestoreCollections.PLACE_CHANGE_REQUESTS)
                .add(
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
                .await()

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

        val completed = withTimeoutOrNull(AppConfig.WRITE_TIMEOUT_MS) {
            firestore.collection(FirestoreCollections.PHOTO_REPORTS)
                .add(
                    mapOf(
                        "photoUrl" to photoUrl,
                        "reporterId" to reporterId,
                        "reason" to reason,
                        "comment" to comment,
                        "createdAtMillis" to System.currentTimeMillis(),
                        "status" to "pending"
                    )
                )
                .await()
            true
        }
        if (completed == null) {
            OpResult.failure(RepositoryException.Timeout(R.string.error_timeout_report_place))
        } else {
            OpResult.success(Unit)
        }
    } catch (e: Exception) {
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

        val completed = withTimeoutOrNull(AppConfig.WRITE_TIMEOUT_MS) {
            val reference = placesCollection().document(placeId)
            firestore.runTransaction { transaction ->
                val place = transaction.get(reference).toObject(PlaceDto::class.java)?.toDomain()
                    ?: throw RepositoryException.Generic(R.string.error_load_place)
                transaction.update(
                    reference,
                    mapOf(
                        "photoUrls" to (place.photoUrls + photoUrl).distinct(),
                        "photoUploadedBy" to (place.photoUploadedBy + (photoUrl to uploadedByUserId)),
                        "photoHashes" to (place.photoHashes + (photoUrl to photoHash))
                    )
                )
            }.await()
            true
        }
        if (completed == null) {
            OpResult.failure(RepositoryException.Timeout(R.string.error_timeout_report_place))
        } else {
            OpResult.success(Unit)
        }
    } catch (e: Exception) {
        OpResult.failure(e)
    }

    override suspend fun removePhotoUrl(
        placeId: String,
        photoUrl: String
    ): OpResult<Unit> = try {
        require(placeId.isNotBlank()) { "placeId cannot be blank" }
        require(photoUrl.isNotBlank()) { "photoUrl cannot be blank" }

        val completed = withTimeoutOrNull(AppConfig.WRITE_TIMEOUT_MS) {
            // Transakcja, żeby nie skasować zdjęcia dodanego w tej samej chwili przez kogoś innego.
            val reference = placesCollection().document(placeId)
            firestore.runTransaction { transaction ->
                val place = transaction.get(reference).toObject(PlaceDto::class.java)?.toDomain()
                    ?: throw RepositoryException.Generic(R.string.error_load_place)
                transaction.update(
                    reference,
                    mapOf(
                        "photoUrls" to place.photoUrls.filterNot { it == photoUrl },
                        "photoUploadedBy" to place.photoUploadedBy - photoUrl,
                        "photoHashes" to place.photoHashes - photoUrl
                    )
                )
            }.await()
            true
        }
        if (completed == true) {
            OpResult.success(Unit)
        } else {
            OpResult.failure(TimeoutException("Przekroczono czas oczekiwania na usunięcie zdjęcia"))
        }
    } catch (e: Exception) {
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
    } catch (_: Exception) {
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
    } catch (_: Exception) {
        emptySet()
    }

    private fun placesCollection() = firestore.collection(FirestoreCollections.PLACES)
}
