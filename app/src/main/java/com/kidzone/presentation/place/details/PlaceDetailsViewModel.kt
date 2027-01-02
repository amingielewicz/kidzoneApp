@file:Suppress(
    "LargeClass",
    "LongParameterList",
    "ReturnCount",
    "TooGenericExceptionCaught"
)

package com.kidzone.presentation.place.details

import androidx.compose.runtime.Composable
import androidx.compose.ui.res.stringResource
import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.kidzone.R
import com.kidzone.analytics.AnalyticsHelper
import com.kidzone.analytics.PlaceReportReason
import com.kidzone.analytics.ReviewReportReason
import com.kidzone.analytics.PhotoReportReason
import com.kidzone.domain.model.Place
import com.kidzone.domain.model.Review
import com.kidzone.domain.model.User
import com.kidzone.domain.repository.AuthRepository
import com.kidzone.domain.repository.PlaceRepository
import com.kidzone.domain.repository.ReviewRepository
import com.kidzone.domain.service.ImageCompressorPort
import com.kidzone.domain.service.LocationProvider
import com.kidzone.navigation.Route
import com.kidzone.presentation.common.ScreenState
import com.kidzone.presentation.place.add.PLACE_NAME_MAX_LENGTH
import com.kidzone.review.InAppReviewManager
import com.kidzone.utils.OpResult
import com.kidzone.utils.PhotoHasher
import com.kidzone.utils.PhotoUploader
import com.kidzone.utils.RepositoryException
import com.kidzone.utils.UiText
import com.kidzone.utils.toPlacesErrorMessage
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.coroutines.CancellationException
import java.util.UUID
import java.util.concurrent.TimeoutException
import javax.inject.Inject
import timber.log.Timber

private const val TOP_RANKING_POOL = 100
private const val MAX_PLACE_PHOTOS_ON_DETAILS = 5
private const val TOP_RANKING_BADGE_LIMIT = 10
private const val PLACE_PHOTO_UPLOAD_TIMEOUT_MS = 30_000L

/**
 * 🎯 Odpowiedzialności:
 * - Zarządzanie stanem wyświetlania szczegółów miejsca i jego opinii.
 * - Obsługa akcji użytkownika (dodawanie/edycja opinii, zgłaszanie, usuwanie).
 * - Obliczanie agregatów ocen i statusu rankingowego na poziomie UI.
 *
 * 🚫 Poza zakresem:
 * - Brak decyzji o kolejce offline dla opinii (obsługiwane przez [ReviewRepository]).
 * - Brak bezpośredniego zarządzania zdjęciami w Storage (delegowane do [PhotoUploader]).
 *
 * 📥 Wejście:
 * - ID miejsca z [SavedStateHandle].
 * - Strumień opinii z [ReviewRepository].
 * - Interakcje użytkownika (ocena, komentarz, zgłoszenia).
 *
 * 📤 Wyjście:
 * - Stan ekranu szczegółów ([UiState]).
 * - Wydarzenia jednorazowe (ReviewActionEvent).
 *
 * ✅ Gwarancje:
 * - Spójność średniej oceny wyświetlanej lokalnie po dodaniu własnej opinii.
 * - Blokada dodawania opinii przez właściciela miejsca.
 *
 * 🔌 Offline:
 * - Wspiera odczyt szczegółów z cache jeśli Firestore jest nieosiągalny.
 * - Obsługuje ponawianie prób ładowania po błędzie sieci.
 *
 * 🧵 Wątki:
 * - viewModelScope dla wszystkich operacji asynchronicznych.
 * - imageCompressor uruchamiany na odpowiednim wątku roboczym.
 *
 * 🧪 Testowalność:
 * - Pełne DI dla wszystkich serwisów i repozytoriów.
 *
 * 🧼 Lifecycle:
 * - Automatyczne czyszczenie listenerów opinii przy niszczeniu VM.
 */
@HiltViewModel
class PlaceDetailsViewModel @Inject constructor(
    savedStateHandle: SavedStateHandle,
    private val placeRepository: PlaceRepository,
    private val authRepository: AuthRepository,
    private val reviewRepository: ReviewRepository,
    private val locationProvider: LocationProvider,
    private val photoUploader: PhotoUploader,
    private val imageCompressor: ImageCompressorPort,
    private val photoHasher: PhotoHasher,
    private val inAppReviewManager: InAppReviewManager,
    private val analyticsHelper: AnalyticsHelper
) : ViewModel() {

    /**
     * Niezmienny stan ekranu szczegółów miejsca.
     *
     * @property screenState ogólny stan ładowania/treści/błędu dla głównego obiektu [Place].
     * @property author dane użytkownika, który dodał to miejsce.
     * @property reviews lista opinii przypisanych do tego miejsca.
     * @property isDeleting czy trwa operacja usuwania miejsca.
     * @property isDeleted true gdy miejsce zostało pomyślnie usunięte (sygnał do nawigacji).
     * @property deleteErrorMessage komunikat błędu przy nieudanej próbie usunięcia.
     * @property showAddReviewSheet czy arkusz dodawania opinii jest widoczny.
     * @property isAddingReview czy trwa operacja zapisu nowej/edytowanej opinii.
     * @property addReviewError komunikat błędu przy zapisie opinii.
     * @property editingReview opcjonalna opinia, która jest aktualnie edytowana.
     * @property sortOrder bieżący sposób sortowania opinii.
     * @property reviewActionEvent typ ostatnio zakończonej akcji na opiniach (np. ADDED).
     * @property topRank pozycja miejsca w TOP 100 (jeśli się kwalifikuje).
     * @property userLocation bieżące współrzędne użytkownika do obliczania dystansu.
     * @property isUsingStaleLocation czy dystans oparty jest na nieaktualnej lokalizacji.
     * @property staleLocationAgeMinutes wiek nieaktualnej lokalizacji w minutach.
     * @property isUploadingPlacePhoto czy trwa przesyłanie nowego zdjęcia do miejsca.
     * @property placePhotoDuplicateEvent sygnał wykrycia duplikatu zdjęcia w miejscu.
     * @property placePhotoError komunikat o nieudanym dodaniu lub usunięciu zdjęcia miejsca.
     * @property deletionError komunikat o nieudanym usunięciu opinii lub jej zdjęcia.
     * @property submissionMessage wynik wysłania zgłoszenia lub propozycji zmiany.
     * @property reviewPhotoDuplicateEvent sygnał wykrycia duplikatu zdjęcia w opinii.
     * @property isPlaceReported czy bieżący użytkownik zgłosił już to miejsce.
     * @property reportedPhotoUrls zbiór URL-i zdjęć już zgłoszonych przez użytkownika.
     * @property reportedReviewIds zbiór ID opinii już zgłoszonych przez użytkownika.
     * @property shouldRequestReview czy należy wyświetlić prośbę o ocenę aplikacji (In-App Review).
     */
    data class UiState(
        val screenState: ScreenState<Place> = ScreenState.Loading,
        val author: User? = null,
        val reviews: List<Review> = emptyList(),
        val isDeleting: Boolean = false,
        val isDeleted: Boolean = false,
        val deleteErrorMessage: UiText? = null,
        val showAddReviewSheet: Boolean = false,
        val isAddingReview: Boolean = false,
        val addReviewError: UiText? = null,
        val editingReview: Review? = null,
        val sortOrder: ReviewSortOrder = ReviewSortOrder.NEWEST,
        val reviewActionEvent: ReviewActionEvent? = null,
        val topRank: Int? = null,
        val userLocation: Pair<Double, Double>? = null,
        val isUsingStaleLocation: Boolean = false,
        val staleLocationAgeMinutes: Int? = null,
        val isUploadingPlacePhoto: Boolean = false,
        val placePhotoDuplicateEvent: Boolean = false,
        val placePhotoError: UiText? = null,
        val deletionError: UiText? = null,
        val submissionMessage: UiText? = null,
        val reviewPhotoDuplicateEvent: Boolean = false,
        val isPlaceReported: Boolean = false,
        val reportedPhotoUrls: Set<String> = emptySet(),
        val reportedReviewIds: Set<String> = emptySet(),
        val shouldRequestReview: Boolean = false
    )

    /**
     * Dostępne opcje sortowania opinii o miejscu.
     *
     * @property labelRes zasób zlokalizowanej etykiety opcji.
     * @property comparator logika porównywania dwóch opinii dla danego porządku.
     */
    enum class ReviewSortOrder(val labelRes: Int, val comparator: Comparator<Review>) {
        NEWEST(
            labelRes = R.string.sort_recently_added,
            comparator = compareByDescending { it.createdAtMillis }
        ),
        OLDEST(
            labelRes = R.string.sort_oldest,
            comparator = compareBy { it.createdAtMillis }
        ),
        HIGHEST(
            labelRes = R.string.sort_best_rated,
            comparator = compareByDescending<Review> { it.rating }
                .thenByDescending { it.createdAtMillis }
        ),
        LOWEST(
            labelRes = R.string.sort_worst_rated,
            comparator = compareBy<Review> { it.rating }
                .thenByDescending { it.createdAtMillis }
        );

        @Composable
        fun getLabel(): String = stringResource(labelRes)
    }

    enum class ReviewActionEvent { ADDED, UPDATED }

    private val placeId: String =
        savedStateHandle.get<String>(Route.PlaceDetails.ARG_PLACE_ID).orEmpty()

    private val _uiState = MutableStateFlow(UiState())
    val uiState: StateFlow<UiState> = _uiState.asStateFlow()

    val currentUser: StateFlow<User?> = authRepository.currentUser
        .stateIn(viewModelScope, SharingStarted.Eagerly, null)

    init {
        loadPlace()
        refreshLocation()
        viewModelScope.launch {
            reviewRepository.observeReviewsForPlace(placeId)
                .catch { e ->
                    _uiState.update {
                        if (it.screenState is ScreenState.Loading) {
                            it.copy(
                                screenState = ScreenState.Error(
                                    UiText.StringResource(R.string.error_fetch_list)
                                )
                            )
                        } else {
                            it
                        }
                    }
                }
                .collect { reviews ->
                    _uiState.update {
                        it.copy(
                            reviews = reviews.sortedByDescending { r -> r.createdAtMillis }
                        )
                    }
                }
        }
    }

    fun retry() {
        loadPlace()
    }

    private fun loadPlace() {
        if (placeId.isBlank()) {
            _uiState.update {
                it.copy(
                    screenState = ScreenState.Error(
                        UiText.StringResource(R.string.error_fetch_places)
                    )
                )
            }
            return
        }
        _uiState.update { it.copy(screenState = ScreenState.Loading) }
        viewModelScope.launch {
            when (val result = placeRepository.getPlace(placeId)) {
                is OpResult.Success -> {
                    _uiState.update {
                        it.copy(screenState = ScreenState.Content(result.data))
                    }
                    loadAuthor(result.data.ownerUserId)
                    loadTopRank()
                    seedPlacePhotoHashes(result.data.photoHashes.values)
                    loadUserReports()
                }

                is OpResult.Failure -> _uiState.update {
                    it.copy(
                        screenState = ScreenState.Error(
                            UiText.StringResource(R.string.error_load_place)
                        )
                    )
                }
            }
        }
    }

    private fun loadTopRank() {
        val placeSnapshot = (_uiState.value.screenState as? ScreenState.Content)?.data ?: return
        val placeIdSnapshot = placeSnapshot.id
        viewModelScope.launch {
            when (val result = placeRepository.getTopPlaces(TOP_RANKING_POOL)) {
                is OpResult.Success -> {
                    val rank = result.data.indexOfFirst { it.id == placeIdSnapshot }
                    val rankOrNull = if (rank in 0 until TOP_RANKING_BADGE_LIMIT) {
                        rank + 1
                    } else null
                    _uiState.update { it.copy(topRank = rankOrNull) }
                }

                is OpResult.Failure -> {}
            }
        }
    }

    private fun loadAuthor(ownerUserId: String) {
        if (ownerUserId.isBlank()) return
        viewModelScope.launch {
            when (val result = authRepository.getUserById(ownerUserId)) {
                is OpResult.Success -> _uiState.update { it.copy(author = result.data) }
                is OpResult.Failure -> {}
            }
        }
    }

    fun delete() {
        val place = (_uiState.value.screenState as? ScreenState.Content)?.data ?: return
        viewModelScope.launch {
            _uiState.update { it.copy(isDeleting = true, deleteErrorMessage = null) }

            val user = authRepository.currentUser.first()
            if (user == null || user.id != place.ownerUserId) {
                _uiState.update {
                    it.copy(
                        isDeleting = false,
                        deleteErrorMessage = UiText.StringResource(R.string.error_unauthorized)
                    )
                }
                return@launch
            }

            when (val result = placeRepository.deletePlace(place.id)) {
                is OpResult.Success -> _uiState.update {
                    it.copy(isDeleting = false, isDeleted = true)
                }

                is OpResult.Failure -> _uiState.update {
                    it.copy(
                        isDeleting = false,
                        deleteErrorMessage = result.error.toPlacesErrorMessage(
                            UiText.StringResource(R.string.error_unknown)
                        )
                    )
                }
            }
        }
    }

    fun consumeDeleteError() {
        _uiState.update { it.copy(deleteErrorMessage = null) }
    }

    fun refresh() {
        loadPlace()
        refreshLocation()
    }

    fun signOut(onSignedOut: () -> Unit) {
        viewModelScope.launch {
            authRepository.signOut()
            onSignedOut()
        }
    }

    private fun refreshLocation() {
        if (!locationProvider.hasPermission()) {
            useStaleLocationOrClear()
            return
        }

        viewModelScope.launch {
            applyCurrentOrStaleLocation(locationProvider.getCurrentLocation())
        }
    }

    private fun useStaleLocationOrClear() {
        val stale = locationProvider.getLastKnownLocation()

        if (stale == null) {
            _uiState.update {
                it.copy(
                    userLocation = null,
                    isUsingStaleLocation = false,
                    staleLocationAgeMinutes = null
                )
            }
            return
        }

        _uiState.update {
            it.copy(
                userLocation = stale,
                isUsingStaleLocation = true,
                staleLocationAgeMinutes = locationProvider.getLastKnownLocationAgeMinutes()
            )
        }
    }

    private fun applyCurrentOrStaleLocation(location: Pair<Double, Double>?) {
        if (location != null) {
            _uiState.update {
                it.copy(
                    userLocation = location,
                    isUsingStaleLocation = false,
                    staleLocationAgeMinutes = null
                )
            }
            return
        }

        useStaleLocationOrClear()
    }

    fun deleteReview(reviewId: String) {
        val place = (_uiState.value.screenState as? ScreenState.Content)?.data ?: return
        val deleted = _uiState.value.reviews.firstOrNull { it.id == reviewId }
        viewModelScope.launch {
            when (val result = reviewRepository.deleteReview(reviewId)) {
                is OpResult.Success -> {
                    if (deleted != null) {
                        val oldCount = place.reviewsCount
                        val oldAvg = place.averageRating
                        val newCount = (oldCount - 1).coerceAtLeast(0)
                        val newAvg = if (newCount > 0) {
                            ((oldAvg * oldCount) - deleted.rating) / newCount
                        } else 0.0
                        _uiState.update {
                            it.copy(
                                screenState = ScreenState.Content(
                                    place.copy(reviewsCount = newCount, averageRating = newAvg)
                                )
                            )
                        }
                    }
                }

                is OpResult.Failure -> {
                    Timber.w(result.error, "Could not delete the review")
                    _uiState.update {
                        it.copy(deletionError = UiText.StringResource(R.string.error_delete_review))
                    }
                }
            }
        }
    }

    fun setSortOrder(order: ReviewSortOrder) {
        _uiState.update { it.copy(sortOrder = order) }
    }

    fun consumeReviewActionEvent() {
        _uiState.update { it.copy(reviewActionEvent = null) }
    }

    fun consumeReviewRequest() {
        _uiState.update { it.copy(shouldRequestReview = false) }
    }

    /** Stałe do zamknięcia formularza: ponowny zapis po błędzie nie może utworzyć drugiej opinii. */
    private var newReviewId = UUID.randomUUID().toString()

    /** Zdjęcia wysłane w nieudanej próbie zapisu nowej opinii (adres i hash). */
    private val uploadedReviewPhotos = mutableMapOf<android.net.Uri, Pair<String, String>>()

    fun openAddReviewSheet() {
        newReviewId = UUID.randomUUID().toString()
        uploadedReviewPhotos.clear()
        _uiState.update {
            it.copy(showAddReviewSheet = true, addReviewError = null, editingReview = null)
        }
    }

    fun openEditReviewSheet(review: Review) {
        _uiState.update {
            it.copy(showAddReviewSheet = true, addReviewError = null, editingReview = review)
        }
    }

    fun dismissAddReviewSheet() {
        if (_uiState.value.isAddingReview) return
        _uiState.update {
            it.copy(showAddReviewSheet = false, addReviewError = null, editingReview = null)
        }
    }

    fun submitReview(
        rating: Int,
        comment: String,
        photoUris: List<android.net.Uri> = emptyList(),
        retainedPhotoUrls: List<String> = emptyList()
    ) {
        val place = (_uiState.value.screenState as? ScreenState.Content)?.data ?: return
        val user = currentUser.value
        if (user == null) {
            _uiState.update {
                it.copy(addReviewError = UiText.StringResource(R.string.login_no_account))
            }
            return
        }
        if (user.id == place.ownerUserId) {
            _uiState.update {
                it.copy(addReviewError = UiText.StringResource(R.string.error_owner_cannot_review))
            }
            return
        }
        if (user.isBanned) {
            _uiState.update {
                it.copy(
                    addReviewError = if (user.bannedUntilMillis == -1L) {
                        UiText.StringResource(R.string.ban_permanent)
                    } else {
                        val date = java.text.SimpleDateFormat(
                            "dd.MM.yyyy HH:mm",
                            java.util.Locale.getDefault()
                        ).format(java.util.Date(user.bannedUntilMillis))
                        UiText.StringResource(R.string.ban_temporary, date)
                    }
                )
            }
            return
        }
        if (rating !in 1..5) {
            _uiState.update {
                it.copy(addReviewError = UiText.StringResource(R.string.error_invalid_rating))
            }
            return
        }

        val editing = _uiState.value.editingReview
        viewModelScope.launch {
            _uiState.update { it.copy(isAddingReview = true, addReviewError = null) }

            if (editing == null) {
                submitNewReview(place, user, rating, comment, photoUris)
            } else {
                submitEditedReview(place, editing, rating, comment, photoUris, retainedPhotoUrls)
            }
        }
    }

    private suspend fun submitNewReview(
        place: Place,
        user: User,
        rating: Int,
        comment: String,
        photoUris: List<android.net.Uri>
    ) {
        val targetReviewId = newReviewId
        var photoError: Exception? = null
        val uploadedPhotoUrls = mutableListOf<String>()
        val photoHashesMap = mutableMapOf<String, String>()
        val seenHashes = mutableSetOf<String>()

        val (sentEarlier, toSend) = photoUris.partition { it in uploadedReviewPhotos }
        sentEarlier.mapNotNull(uploadedReviewPhotos::get).forEach { (url, hash) ->
            uploadedPhotoUrls.add(url)
            photoHashesMap[url] = hash
            seenHashes.add(hash)
        }

        for (uri in toSend) {
            val bytes = imageCompressor.compressToWebp(uri)
            if (bytes != null) {
                val hash = photoHasher.computeHash(bytes)
                if (photoHasher.isDuplicate(hash, seenHashes)) continue
                seenHashes.add(hash)
                try {
                    val url = photoUploader.uploadReviewPhoto(
                        ownerUserId = user.id,
                        reviewId = targetReviewId,
                        imageBytes = bytes
                    )
                    uploadedPhotoUrls.add(url)
                    photoHashesMap[url] = hash
                    uploadedReviewPhotos[uri] = url to hash
                } catch (e: Exception) {
                    Timber.w(e, "Could not upload a review photo")
                    photoError = e
                }
            }
        }

        val review = Review(
            id = targetReviewId,
            placeId = place.id,
            userId = user.id,
            authorName = user.name,
            rating = rating,
            comment = comment.trim(),
            photoUrls = uploadedPhotoUrls,
            photoHashes = photoHashesMap,
            createdAtMillis = System.currentTimeMillis()
        )

        when (val result = reviewRepository.addReview(review)) {
            is OpResult.Success -> {
                val oldCount = place.reviewsCount
                val oldAvg = place.averageRating
                val newCount = oldCount + 1
                val newAvg = (oldAvg * oldCount + rating) / newCount

                _uiState.update {
                    it.copy(
                        screenState = ScreenState.Content(
                            place.copy(
                                reviewsCount = newCount,
                                averageRating = newAvg
                            )
                        ),
                        isAddingReview = false,
                        showAddReviewSheet = false,
                        addReviewError = null,
                        editingReview = null,
                        reviewActionEvent = ReviewActionEvent.ADDED,
                        placePhotoError = photoUploadError(photoError),
                        shouldRequestReview = inAppReviewManager.onReviewSubmitted()
                    )
                }
            }

            is OpResult.Failure -> _uiState.update {
                it.copy(
                    isAddingReview = false,
                    addReviewError = mapReviewError(result.error)
                )
            }
        }
    }

    private suspend fun submitEditedReview(
        place: Place,
        existing: Review,
        rating: Int,
        comment: String,
        photoUris: List<android.net.Uri>,
        retainedPhotoUrls: List<String>
    ) {
        val finalHashesMap = mutableMapOf<String, String>()
        val seenHashes = mutableSetOf<String>()

        for (url in retainedPhotoUrls) {
            existing.photoHashes[url]?.let { hash ->
                finalHashesMap[url] = hash
                seenHashes.add(hash)
            }
        }

        val newUploadedUrls = mutableListOf<String>()
        var reviewDuplicatesSkipped = 0
        var photoError: Exception? = null

        for (uri in photoUris) {
            val bytes = imageCompressor.compressToWebp(uri)
            if (bytes != null) {
                val hash = photoHasher.computeHash(bytes)
                if (photoHasher.isDuplicate(hash, seenHashes)) {
                    reviewDuplicatesSkipped++
                    continue
                }
                seenHashes.add(hash)
                try {
                    val url = photoUploader.uploadReviewPhoto(
                        ownerUserId = existing.userId,
                        reviewId = existing.id,
                        imageBytes = bytes
                    )
                    newUploadedUrls.add(url)
                    finalHashesMap[url] = hash
                } catch (e: Exception) {
                    Timber.w(e, "Could not upload a review photo")
                    photoError = e
                }
            }
        }

        if (reviewDuplicatesSkipped > 0 && newUploadedUrls.isEmpty() && photoUris.isNotEmpty()
            && rating == existing.rating && comment.trim() == existing.comment
        ) {
            _uiState.update {
                it.copy(
                    isAddingReview = false,
                    showAddReviewSheet = false,
                    editingReview = null,
                    reviewPhotoDuplicateEvent = true
                )
            }
            return
        }

        val finalPhotoUrls = retainedPhotoUrls + newUploadedUrls
        val removedUrls = existing.photoUrls.filter { it !in retainedPhotoUrls }

        val updated = existing.copy(
            rating = rating,
            comment = comment.trim(),
            photoUrls = finalPhotoUrls,
            photoHashes = finalHashesMap,
            updatedAtMillis = System.currentTimeMillis()
        )

        when (val result = reviewRepository.updateReview(updated)) {
            is OpResult.Success -> {
                for (url in removedUrls) {
                    try {
                        photoUploader.deletePhoto(url)
                    } catch (e: Exception) {
                        Timber.e(e, "Could not delete review photo: $url")
                    }
                }

                val count = place.reviewsCount
                val oldAvg = place.averageRating
                val oldRating = existing.rating
                val newAvg = if (count > 0) {
                    (oldAvg * count - oldRating + rating) / count
                } else {
                    rating.toDouble()
                }
                _uiState.update {
                    it.copy(
                        screenState = ScreenState.Content(
                            place.copy(averageRating = newAvg)
                        ),
                        isAddingReview = false,
                        showAddReviewSheet = false,
                        addReviewError = null,
                        editingReview = null,
                        reviewActionEvent = ReviewActionEvent.UPDATED,
                        placePhotoError = photoUploadError(photoError)
                    )
                }
            }

            is OpResult.Failure -> _uiState.update {
                it.copy(
                    isAddingReview = false,
                    addReviewError = mapReviewError(result.error)
                )
            }
        }
    }

    private fun loadUserReports() {
        val user = currentUser.value ?: return
        viewModelScope.launch {
            val hasReportedPlace = placeRepository.hasUserReportedPlace(placeId, user.id)
            val reportedPhotos = placeRepository.getReportedPhotos(user.id)
            val reportedReviews = reviewRepository.getReportedReviews(user.id)

            _uiState.update {
                it.copy(
                    isPlaceReported = hasReportedPlace,
                    reportedPhotoUrls = reportedPhotos,
                    reportedReviewIds = reportedReviews
                )
            }
        }
    }

    fun reportPlace(reason: PlaceReportReason, comment: String = "") {
        val place = (_uiState.value.screenState as? ScreenState.Content)?.data ?: return
        val user = currentUser.value ?: return
        viewModelScope.launch {
            val result = placeRepository.reportPlace(
                placeId = place.id,
                reporterId = user.id,
                reason = reason.name,
                comment = comment
            )
            if (result is OpResult.Success) {
                analyticsHelper.logReportPlace(reason)
                _uiState.update { it.copy(isPlaceReported = true) }
            }
            showSubmissionResult(result, R.string.thank_you_report)
        }
    }

    fun reportReview(reviewId: String, reason: ReviewReportReason, comment: String = "") {
        val user = currentUser.value ?: return
        viewModelScope.launch {
            val result = reviewRepository.reportReviewAsSpam(
                reviewId = reviewId,
                reporterId = user.id,
                reason = reason.name,
                comment = comment
            )
            if (result is OpResult.Success) {
                analyticsHelper.logReportReview(reason)
                _uiState.update { it.copy(reportedReviewIds = it.reportedReviewIds + reviewId) }
            }
            showSubmissionResult(result, R.string.thank_you_report_review)
        }
    }

    fun reportPhoto(photoUrl: String, reason: PhotoReportReason, comment: String = "") {
        val user = currentUser.value ?: return
        viewModelScope.launch {
            val result = placeRepository.reportPhoto(
                photoUrl = photoUrl,
                reporterId = user.id,
                reason = reason.name,
                comment = comment
            )
            if (result is OpResult.Success) {
                analyticsHelper.logReportPhoto(reason)
                _uiState.update { it.copy(reportedPhotoUrls = it.reportedPhotoUrls + photoUrl) }
            }
            showSubmissionResult(result, R.string.thank_you_report_photo)
        }
    }

    private val placePhotoHashes = mutableSetOf<String>()

    private enum class PlacePhotoUploadResult {
        ADDED,
        DUPLICATE,
        LIMIT_REACHED,
        FAILED
    }

    fun consumePlacePhotoDuplicateEvent() {
        _uiState.update { it.copy(placePhotoDuplicateEvent = false) }
    }

    fun consumeDeletionError() {
        _uiState.update { it.copy(deletionError = null) }
    }

    fun consumeSubmissionMessage() {
        _uiState.update { it.copy(submissionMessage = null) }
    }

    fun consumePlacePhotoError() {
        _uiState.update { it.copy(placePhotoError = null) }
    }

    fun consumeReviewPhotoDuplicateEvent() {
        _uiState.update { it.copy(reviewPhotoDuplicateEvent = false) }
    }

    fun addPhotoToPlace(photoUri: android.net.Uri) {
        addPhotosToPlace(listOf(photoUri))
    }

    fun addPhotosToPlace(photoUris: List<android.net.Uri>) {
        if (photoUris.isEmpty()) return
        val user = currentUser.value ?: return
        viewModelScope.launch {
            _uiState.update { it.copy(isUploadingPlacePhoto = true) }
            var results = setOf(PlacePhotoUploadResult.FAILED)
            try {
                withTimeoutOrNull(PLACE_PHOTO_UPLOAD_TIMEOUT_MS) {
                    uploadPickedPlacePhotos(photoUris, user.id)
                }?.let { results = it }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                Timber.e(e, "Could not add photos to place")
            } finally {
                _uiState.update {
                    it.copy(
                        isUploadingPlacePhoto = false,
                        placePhotoDuplicateEvent = it.placePhotoDuplicateEvent ||
                            PlacePhotoUploadResult.DUPLICATE in results,
                        placePhotoError = when {
                            PlacePhotoUploadResult.LIMIT_REACHED in results ->
                                UiText.StringResource(R.string.error_daily_limit)
                            PlacePhotoUploadResult.FAILED in results ->
                                UiText.StringResource(R.string.error_save_photo)
                            else -> it.placePhotoError
                        }
                    )
                }
            }
        }
    }

    private suspend fun uploadPickedPlacePhotos(
        photoUris: List<android.net.Uri>,
        userId: String
    ): Set<PlacePhotoUploadResult> {
        val results = mutableSetOf<PlacePhotoUploadResult>()
        for (photoUri in photoUris) {
            val place = (_uiState.value.screenState as? ScreenState.Content)?.data ?: return results
            if (place.photoUrls.size >= MAX_PLACE_PHOTOS_ON_DETAILS) {
                return results
            }
            results += uploadPickedPlacePhoto(photoUri, place, userId)
        }
        return results
    }

    private suspend fun uploadPickedPlacePhoto(
        photoUri: android.net.Uri,
        place: Place,
        userId: String
    ): PlacePhotoUploadResult {
        val newBytes = imageCompressor.compressToWebp(photoUri)
            ?: return PlacePhotoUploadResult.FAILED
        val newHash = photoHasher.computeHash(newBytes)

        if (photoHasher.isDuplicate(newHash, placePhotoHashes)) {
            return PlacePhotoUploadResult.DUPLICATE
        }

        return try {
            val url = photoUploader.uploadPlacePhoto(
                ownerUserId = userId,
                placeId = place.id,
                imageBytes = newBytes
            )
            when (val result = placeRepository.addPhotoUrl(place.id, url, userId, newHash)) {
                is OpResult.Success -> {
                    addUploadedPlacePhoto(url, userId, newHash)
                    PlacePhotoUploadResult.ADDED
                }

                is OpResult.Failure -> {
                    Timber.w(result.error, "Could not save the photo in the place document")
                    PlacePhotoUploadResult.FAILED
                }
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: RepositoryException.DailyLimitReached) {
            Timber.d(e, "Daily photo limit reached")
            PlacePhotoUploadResult.LIMIT_REACHED
        } catch (e: Exception) {
            Timber.e(e, "Could not upload place photo")
            PlacePhotoUploadResult.FAILED
        }
    }

    private fun addUploadedPlacePhoto(
        url: String,
        userId: String,
        hash: String
    ) {
        placePhotoHashes.add(hash)
        _uiState.update { state ->
            val place = (state.screenState as? ScreenState.Content)?.data ?: return@update state
            if (place.photoUrls.size >= MAX_PLACE_PHOTOS_ON_DETAILS || url in place.photoUrls) {
                state
            } else {
                state.copy(
                    screenState = ScreenState.Content(
                        place.copy(
                            photoUrls = place.photoUrls + url,
                            photoUploadedBy = place.photoUploadedBy + (url to userId),
                            photoHashes = place.photoHashes + (url to hash)
                        )
                    )
                )
            }
        }
    }

    fun deletePhotoFromPlace(photoUrl: String) {
        val place = (_uiState.value.screenState as? ScreenState.Content)?.data ?: return
        val user = currentUser.value ?: return

        val uploaderId = place.photoUploadedBy[photoUrl]
        if (uploaderId != user.id) return

        viewModelScope.launch {
            _uiState.update { it.copy(isUploadingPlacePhoto = true) }

            when (val result = placeRepository.removePhotoUrl(place.id, photoUrl)) {
                is OpResult.Success -> {
                    try {
                        photoUploader.deletePhoto(photoUrl)
                    } catch (_: Exception) {
                    }

                    _uiState.update {
                        it.copy(
                            screenState = ScreenState.Content(
                                place.copy(
                                    photoUrls = place.photoUrls - photoUrl,
                                    photoUploadedBy = place.photoUploadedBy - photoUrl,
                                    photoHashes = place.photoHashes - photoUrl
                                )
                            ),
                            isUploadingPlacePhoto = false
                        )
                    }
                    val currentPlace = (_uiState.value.screenState as? ScreenState.Content)?.data
                    seedPlacePhotoHashes((currentPlace?.photoHashes?.values).orEmpty())
                }

                is OpResult.Failure -> {
                    Timber.w(result.error, "Could not remove the photo from the place document")
                    _uiState.update {
                        it.copy(
                            isUploadingPlacePhoto = false,
                            placePhotoError = UiText.StringResource(R.string.error_delete_photo)
                        )
                    }
                }
            }
        }
    }

    fun deletePhotoFromReview(review: Review, photoUrl: String) {
        val user = currentUser.value ?: return
        if (review.userId != user.id || photoUrl !in review.photoUrls) return

        viewModelScope.launch {
            val updated = review.copy(
                photoUrls = review.photoUrls - photoUrl,
                photoHashes = review.photoHashes - photoUrl
            )
            when (val result = reviewRepository.updateReview(updated)) {
                is OpResult.Success -> {
                    try {
                        photoUploader.deletePhoto(photoUrl)
                    } catch (_: Exception) {
                    }

                    _uiState.update { state ->
                        state.copy(
                            reviews = state.reviews.map {
                                if (it.id == review.id) updated else it
                            }
                        )
                    }
                }

                is OpResult.Failure -> {
                    Timber.w(result.error, "Could not remove the photo from the review")
                    _uiState.update {
                        it.copy(deletionError = UiText.StringResource(R.string.error_delete_photo))
                    }
                }
            }
        }
    }

    private fun seedPlacePhotoHashes(hashes: Collection<String>) {
        placePhotoHashes.clear()
        placePhotoHashes.addAll(hashes)
    }

    fun submitSuggestedEdit(
        name: String,
        description: String,
        category: String,
        amenities: Set<String>,
        comment: String
    ) {
        val place = (_uiState.value.screenState as? ScreenState.Content)?.data ?: return
        val user = currentUser.value ?: return
        val changes = mutableMapOf<String, Any>()
        val trimmedName = name.trim().take(PLACE_NAME_MAX_LENGTH).trim()
        if (trimmedName != place.name) changes["name"] = trimmedName
        if (description.trim() != place.description) changes["description"] = description.trim()
        if (category != place.category.name) changes["category"] = category
        if (amenities != place.amenities.map { it.name }.toSet()) {
            changes["amenities"] = amenities.toList()
        }
        if (changes.isEmpty()) return
        viewModelScope.launch {
            val result = placeRepository.submitChangeRequest(
                placeId = place.id,
                requesterId = user.id,
                changes = changes,
                type = "EDIT",
                comment = comment.trim()
            )
            showSubmissionResult(result, R.string.thank_you_suggest_edit)
        }
    }

    fun submitLocationCorrection(latitude: Double, longitude: Double, address: String?) {
        val place = (_uiState.value.screenState as? ScreenState.Content)?.data ?: return
        val user = currentUser.value ?: return
        val changes = mutableMapOf<String, Any>(
            "latitude" to latitude,
            "longitude" to longitude
        )
        if (!address.isNullOrBlank()) changes["address"] = address
        viewModelScope.launch {
            val result = placeRepository.submitChangeRequest(
                placeId = place.id,
                requesterId = user.id,
                changes = changes,
                type = "LOCATION"
            )
            showSubmissionResult(result, R.string.thank_you_location_correction)
        }
    }

    private fun photoUploadError(error: Exception?): UiText? = when (error) {
        null -> null
        is RepositoryException.DailyLimitReached -> UiText.StringResource(R.string.error_review_photo_limit)
        else -> UiText.StringResource(R.string.error_review_photo_skipped)
    }

    /** Dziękujemy dopiero, gdy serwer przyjął zgłoszenie. */
    private fun showSubmissionResult(result: OpResult<*>, thanksRes: Int) {
        val message = when (result) {
            is OpResult.Success -> UiText.StringResource(thanksRes)
            is OpResult.Failure -> result.error.toPlacesErrorMessage(UiText.StringResource(R.string.error_unknown))
        }
        _uiState.update { it.copy(submissionMessage = message) }
    }

    private fun mapReviewError(e: Throwable): UiText = when (e) {
        is TimeoutException ->
            UiText.StringResource(R.string.error_timeout)

        else -> e.toPlacesErrorMessage(UiText.StringResource(R.string.error_unknown))
    }

}
