package com.kidzone.presentation.place.details

import androidx.lifecycle.SavedStateHandle
import com.kidzone.R
import com.kidzone.analytics.AnalyticsHelper
import com.kidzone.analytics.PlaceReportReason
import com.kidzone.domain.model.Review
import com.kidzone.domain.repository.AuthRepository
import com.kidzone.domain.repository.PlaceRepository
import com.kidzone.domain.repository.ReviewRepository
import com.kidzone.domain.service.ImageCompressorPort
import com.kidzone.domain.service.LocationProvider
import com.kidzone.navigation.Route
import com.kidzone.presentation.common.ScreenState
import com.kidzone.review.InAppReviewManager
import com.kidzone.testutil.MainDispatcherRule
import com.kidzone.testutil.TestFixtures
import com.kidzone.utils.OpResult
import com.kidzone.utils.PhotoHasher
import com.kidzone.utils.PhotoUploader
import com.kidzone.utils.RepositoryException
import com.kidzone.utils.UiText
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.runTest
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.DisplayName
import org.junit.jupiter.api.Nested
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.extension.RegisterExtension

/**
 * 🧪 Cel testu:
 * - Weryfikacja zarządzania stanem szczegółów miejsca w [PlaceDetailsViewModel].
 * - Sprawdzenie poprawności przejść między stanami [ScreenState] (Loading, Content, Error).
 * - Weryfikacja akcji użytkownika takich jak odświeżanie i usuwanie miejsca.
 *
 * 🛠️ Środowisko:
 * - Mockowanie repozytoriów, usług lokalizacji i analityki.
 * - [MainDispatcherRule] dla testów asynchronicznych operacji Flow i Coroutines.
 *
 * 🔍 Scenariusze:
 * - Stan początkowy to Loading.
 * - Pomyślne załadowanie danych miejsca zmienia stan na Content.
 * - Błąd pobierania danych zmienia stan na Error z odpowiednim komunikatem.
 * - Funkcja retry() poprawnie wymusza ponowne ładowanie po wystąpieniu błędu.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class PlaceDetailsViewModelTest {

    companion object {
        @JvmField
        @RegisterExtension
        val mainDispatcherRule = MainDispatcherRule()
    }

    private lateinit var placeRepository: PlaceRepository
    private lateinit var authRepository: AuthRepository
    private lateinit var reviewRepository: ReviewRepository
    private lateinit var locationProvider: LocationProvider
    private lateinit var photoUploader: PhotoUploader
    private lateinit var imageCompressor: ImageCompressorPort
    private lateinit var photoHasher: PhotoHasher
    private lateinit var inAppReviewManager: InAppReviewManager
    private lateinit var analyticsHelper: AnalyticsHelper
    private lateinit var viewModel: PlaceDetailsViewModel

    private val placeId = "test-place-id"
    private val savedStateHandle = SavedStateHandle(mapOf(Route.PlaceDetails.ARG_PLACE_ID to placeId))

    @BeforeEach
    fun setUp() {
        placeRepository = mockk(relaxed = true)
        authRepository = mockk(relaxed = true)
        reviewRepository = mockk(relaxed = true)
        locationProvider = mockk(relaxed = true)
        photoUploader = mockk(relaxed = true)
        imageCompressor = mockk(relaxed = true)
        photoHasher = mockk(relaxed = true)
        inAppReviewManager = mockk(relaxed = true)
        analyticsHelper = mockk(relaxed = true)

        every { authRepository.currentUser } returns MutableStateFlow(null)
        every { reviewRepository.observeReviewsForPlace(any()) } returns flowOf(emptyList())
        coEvery { placeRepository.getTopPlaces(any()) } returns OpResult.success(emptyList())
    }

    private fun createViewModel() = PlaceDetailsViewModel(
        savedStateHandle,
        placeRepository,
        authRepository,
        reviewRepository,
        locationProvider,
        photoUploader,
        imageCompressor,
        photoHasher,
        inAppReviewManager,
        analyticsHelper
    )

    @Nested
    @DisplayName("Adding photos")
    inner class AddingPhotos {

        private fun addPhoto(saveResult: OpResult<Unit>) {
            every { authRepository.currentUser } returns MutableStateFlow(TestFixtures.user())
            coEvery { placeRepository.getPlace(placeId) } returns OpResult.success(TestFixtures.place(id = placeId))
            coEvery { imageCompressor.compressToWebp(any()) } returns byteArrayOf(1)
            every { photoHasher.computeHash(any()) } returns "hash"
            coEvery { photoUploader.uploadPlacePhoto(any(), any(), any()) } returns "https://example.com/new"
            coEvery { placeRepository.addPhotoUrl(any(), any(), any(), any()) } returns saveResult
            viewModel = createViewModel()
        }

        @Test
        fun `rejected save is reported to the user`() = runTest {
            addPhoto(OpResult.failure(Exception("PERMISSION_DENIED")))
            backgroundScope.launch { viewModel.currentUser.collect {} }
            advanceUntilIdle()

            viewModel.addPhotoToPlace(mockk())
            advanceUntilIdle()

            val error = viewModel.uiState.value.placePhotoError as UiText.StringResource
            assertEquals(R.string.error_save_photo, error.resId)
            assertEquals(false, viewModel.uiState.value.isUploadingPlacePhoto)
        }

        @Test
        fun `rejected removal keeps the photo and is reported to the user`() = runTest {
            val url = "https://example.com/mine"
            val user = TestFixtures.user()
            val place = TestFixtures.place(id = placeId)
                .copy(photoUrls = listOf(url), photoUploadedBy = mapOf(url to user.id))
            every { authRepository.currentUser } returns MutableStateFlow(user)
            coEvery { placeRepository.getPlace(placeId) } returns OpResult.success(place)
            coEvery { placeRepository.removePhotoUrl(placeId, url) } returns
                OpResult.failure(Exception("PERMISSION_DENIED"))
            viewModel = createViewModel()
            backgroundScope.launch { viewModel.currentUser.collect {} }
            advanceUntilIdle()

            viewModel.deletePhotoFromPlace(url)
            advanceUntilIdle()

            val state = viewModel.uiState.value
            assertEquals(R.string.error_delete_photo, (state.placePhotoError as UiText.StringResource).resId)
            assertEquals(listOf(url), (state.screenState as ScreenState.Content).data.photoUrls)
        }

        @Test
        fun `rejected review photo removal keeps the photo and is reported to the user`() = runTest {
            val url = "https://example.com/mine"
            val user = TestFixtures.user()
            val review = TestFixtures.review(userId = user.id).copy(photoUrls = listOf(url))
            every { authRepository.currentUser } returns MutableStateFlow(user)
            coEvery { placeRepository.getPlace(placeId) } returns OpResult.success(TestFixtures.place(id = placeId))
            coEvery { reviewRepository.updateReview(any()) } returns OpResult.failure(Exception("offline"))
            viewModel = createViewModel()
            backgroundScope.launch { viewModel.currentUser.collect {} }
            advanceUntilIdle()

            viewModel.deletePhotoFromReview(review, url)
            advanceUntilIdle()

            val error = viewModel.uiState.value.deletionError as UiText.StringResource
            assertEquals(R.string.error_delete_photo, error.resId)
            coVerify(exactly = 0) { photoUploader.deletePhoto(any()) }
        }

        @Test
        fun `second attempt to add a review keeps its id`() = runTest {
            val saved = mutableListOf<Review>()
            every { authRepository.currentUser } returns MutableStateFlow(TestFixtures.user(id = "reviewer"))
            coEvery { placeRepository.getPlace(placeId) } returns OpResult.success(TestFixtures.place(id = placeId))
            coEvery { reviewRepository.addReview(capture(saved)) } returns OpResult.failure(Exception("timeout"))
            viewModel = createViewModel()
            advanceUntilIdle()
            viewModel.openAddReviewSheet()

            repeat(2) {
                viewModel.submitReview(rating = 4, comment = "ok")
                advanceUntilIdle()
            }

            assertEquals(2, saved.size)
            assertEquals(saved[0].id, saved[1].id)
        }

        @Test
        fun `review saved without its photo tells the user`() = runTest {
            every { authRepository.currentUser } returns MutableStateFlow(TestFixtures.user(id = "reviewer"))
            coEvery { placeRepository.getPlace(placeId) } returns OpResult.success(TestFixtures.place(id = placeId))
            coEvery { imageCompressor.compressToWebp(any()) } returns byteArrayOf(1)
            every { photoHasher.computeHash(any()) } returns "hash"
            coEvery { photoUploader.uploadReviewPhoto(any(), any(), any()) } throws java.io.IOException("offline")
            coEvery { reviewRepository.addReview(any()) } answers { OpResult.success(firstArg()) }
            viewModel = createViewModel()
            advanceUntilIdle()

            viewModel.submitReview(rating = 4, comment = "ok", photoUris = listOf(mockk()))
            advanceUntilIdle()

            val error = viewModel.uiState.value.placePhotoError as UiText.StringResource
            assertEquals(R.string.error_review_photo_skipped, error.resId)
        }

        @Test
        fun `review saved without a photo over the daily limit explains why`() = runTest {
            every { authRepository.currentUser } returns MutableStateFlow(TestFixtures.user(id = "reviewer"))
            coEvery { placeRepository.getPlace(placeId) } returns OpResult.success(TestFixtures.place(id = placeId))
            coEvery { imageCompressor.compressToWebp(any()) } returns byteArrayOf(1)
            every { photoHasher.computeHash(any()) } returns "hash"
            coEvery { photoUploader.uploadReviewPhoto(any(), any(), any()) } throws
                RepositoryException.DailyLimitReached(R.string.error_daily_limit)
            coEvery { reviewRepository.addReview(any()) } answers { OpResult.success(firstArg()) }
            viewModel = createViewModel()
            advanceUntilIdle()

            viewModel.submitReview(rating = 4, comment = "ok", photoUris = listOf(mockk()))
            advanceUntilIdle()

            val error = viewModel.uiState.value.placePhotoError as UiText.StringResource
            assertEquals(R.string.error_review_photo_limit, error.resId)
        }

        @Test
        fun `thanks for a report only after the server accepted it`() = runTest {
            every { authRepository.currentUser } returns MutableStateFlow(TestFixtures.user(id = "reporter"))
            coEvery { placeRepository.getPlace(placeId) } returns OpResult.success(TestFixtures.place(id = placeId))
            coEvery { placeRepository.reportPlace(any(), any(), any(), any()) } returnsMany listOf(
                OpResult.failure(RepositoryException.DailyLimitReached(R.string.error_daily_limit)),
                OpResult.success(Unit)
            )
            viewModel = createViewModel()
            backgroundScope.launch { viewModel.currentUser.collect {} }
            advanceUntilIdle()

            fun message() = (viewModel.uiState.value.submissionMessage as UiText.StringResource).resId
            viewModel.reportPlace(PlaceReportReason.OTHER)
            advanceUntilIdle()
            assertEquals(R.string.error_daily_limit, message())
            assertEquals(false, viewModel.uiState.value.isPlaceReported)

            viewModel.reportPlace(PlaceReportReason.OTHER)
            advanceUntilIdle()
            assertEquals(R.string.thank_you_report, message())
            viewModel.consumeSubmissionMessage()
            assertEquals(null, viewModel.uiState.value.submissionMessage)
        }

        @Test
        fun `rejected review deletion is reported to the user`() = runTest {
            coEvery { placeRepository.getPlace(placeId) } returns OpResult.success(TestFixtures.place(id = placeId))
            coEvery { reviewRepository.deleteReview("r1") } returns OpResult.failure(Exception("offline"))
            viewModel = createViewModel()
            advanceUntilIdle()

            viewModel.deleteReview("r1")
            advanceUntilIdle()

            val error = viewModel.uiState.value.deletionError as UiText.StringResource
            assertEquals(R.string.error_delete_review, error.resId)
            viewModel.consumeDeletionError()
            assertEquals(null, viewModel.uiState.value.deletionError)
        }

        @Test
        fun `saved photo appears without an error`() = runTest {
            addPhoto(OpResult.success(Unit))
            backgroundScope.launch { viewModel.currentUser.collect {} }
            advanceUntilIdle()

            viewModel.addPhotoToPlace(mockk())
            advanceUntilIdle()

            val state = viewModel.uiState.value
            assertEquals(null, state.placePhotoError)
            assertTrue("https://example.com/new" in (state.screenState as ScreenState.Content).data.photoUrls)
        }
    }

    @Nested
    @DisplayName("Initial state & loading")
    inner class InitialState {

        @Test
        fun `initial state is Loading`() = runTest {
            // Note: VM triggers load in init, so we must mock success to be slow or just check immediately
            coEvery { placeRepository.getPlace(placeId) } coAnswers {
                kotlinx.coroutines.delay(1000)
                OpResult.success(TestFixtures.place(id = placeId))
            }

            viewModel = createViewModel()
            
            assertEquals(ScreenState.Loading, viewModel.uiState.value.screenState)
        }

        @Test
        fun `successful load transitions to Content state`() = runTest {
            val place = TestFixtures.place(id = placeId, name = "Fajny Plac")
            coEvery { placeRepository.getPlace(placeId) } returns OpResult.success(place)

            viewModel = createViewModel()
            advanceUntilIdle()

            val state = viewModel.uiState.value
            assertTrue(state.screenState is ScreenState.Content)
            assertEquals(place, (state.screenState as ScreenState.Content).data)
        }

        @Test
        fun `failed load transitions to Error state`() = runTest {
            coEvery { placeRepository.getPlace(placeId) } returns OpResult.failure(Exception("Błąd sieci"))

            viewModel = createViewModel()
            advanceUntilIdle()

            val state = viewModel.uiState.value
            assertTrue(state.screenState is ScreenState.Error)
            val error = state.screenState as ScreenState.Error
            assertTrue(error.message is UiText.StringResource)
            assertEquals(R.string.error_load_place, (error.message as UiText.StringResource).resId)
        }
    }

    @Nested
    @DisplayName("Retry mechanism")
    inner class Retry {

        @Test
        fun `retry clears error and starts loading again`() = runTest {
            coEvery { placeRepository.getPlace(placeId) } returns OpResult.failure(Exception("Błąd 1"))
            
            viewModel = createViewModel()
            advanceUntilIdle()
            assertTrue(viewModel.uiState.value.screenState is ScreenState.Error)

            coEvery { placeRepository.getPlace(placeId) } returns OpResult.success(TestFixtures.place(id = placeId))
            
            viewModel.retry()
            // Should be Loading immediately after retry call
            assertEquals(ScreenState.Loading, viewModel.uiState.value.screenState)
            
            advanceUntilIdle()
            assertTrue(viewModel.uiState.value.screenState is ScreenState.Content)
        }
    }
}
