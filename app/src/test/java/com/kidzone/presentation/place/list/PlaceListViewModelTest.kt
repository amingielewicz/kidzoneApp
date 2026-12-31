package com.kidzone.presentation.place.list

import com.kidzone.domain.model.Amenity
import com.kidzone.domain.model.PagedResult
import com.kidzone.domain.model.PlaceCategory
import com.kidzone.domain.repository.AuthRepository
import com.kidzone.domain.repository.PlaceRepository
import com.kidzone.domain.service.LocationProvider
import com.kidzone.presentation.common.ScreenState
import com.kidzone.testutil.MainDispatcherRule
import com.kidzone.testutil.TestFixtures
import com.kidzone.utils.OpResult
import io.mockk.clearMocks
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runTest
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.DisplayName
import org.junit.jupiter.api.Nested
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.extension.RegisterExtension

/**
 * 🧪 Cel testu:
 * - Weryfikacja wyszukiwania, filtrowania i paginacji listy miejsc w [PlaceListViewModel].
 * - Sprawdzenie poprawności przejść między stanami [ScreenState] (Loading, Content, Error, Empty).
 * - Sprawdzenie poprawności obliczania dystansów i sortowania wyników.
 *
 * 🛠️ Środowisko:
 * - Mockowanie dostawcy lokalizacji ([LocationProvider]) i repozytoriów.
 * - [MainDispatcherRule] dla testów asynchronicznych strumieni Flow.
 *
 * 🔍 Scenariusze:
 * - Stan początkowy to Loading, a po sukcesie Content.
 * - Błąd repozytorium skutkuje stanem Error z odpowiednim komunikatem.
 * - Brak pasujących wyników po filtrach skutkuje stanem Empty.
 * - Wyszukiwanie po nazwie i kategorii (w tym normalizacja tekstu).
 * - Działanie filtrów udogodnień (Amenities).
 * - Proces paginacji (ładowanie kolejnych stron wyników).
 */
@OptIn(ExperimentalCoroutinesApi::class)
class PlaceListViewModelTest {

    companion object {
        @JvmField
        @RegisterExtension
        val mainDispatcherRule = MainDispatcherRule(UnconfinedTestDispatcher())
    }

    private lateinit var placeRepository: PlaceRepository
    private lateinit var authRepository: AuthRepository
    private lateinit var locationProvider: LocationProvider
    private lateinit var viewModel: PlaceListViewModel

    private val currentUserFlow = MutableStateFlow(TestFixtures.user(id = "user-1"))

    private val samplePlaces = listOf(
        TestFixtures.place(id = "p1", name = "Plac Zabaw A", category = PlaceCategory.PLAYGROUND,
            ownerUserId = "user-1",
            averageRating = 4.5, reviewsCount = 10, createdAtMillis = 1000L,
            latitude = 52.23, longitude = 21.01, amenities = setOf(Amenity.PARKING)),
        TestFixtures.place(id = "p2", name = "Restauracja B", category = PlaceCategory.RESTAURANT,
            ownerUserId = "user-2",
            averageRating = 3.0, reviewsCount = 5, createdAtMillis = 2000L,
            latitude = 52.24, longitude = 21.02, amenities = setOf(Amenity.TOILET)),
        TestFixtures.place(id = "p3", name = "Park C", category = PlaceCategory.PARK,
            ownerUserId = "user-1",
            averageRating = 5.0, reviewsCount = 20, createdAtMillis = 3000L,
            latitude = 52.25, longitude = 21.03, amenities = setOf(Amenity.PARKING, Amenity.TOILET)),
        TestFixtures.place(id = "p4", name = "Nowe bez ocen", category = PlaceCategory.PARK,
            ownerUserId = "user-3",
            averageRating = 0.0, reviewsCount = 0, createdAtMillis = 4000L,
            latitude = 52.26, longitude = 21.04),
    )

    @BeforeEach
    fun setUp() {
        placeRepository = mockk(relaxed = true)
        authRepository = mockk(relaxed = true)
        locationProvider = mockk(relaxed = true)

        every { authRepository.currentUser } returns currentUserFlow
        every { locationProvider.hasPermission() } returns false
        every { locationProvider.isServiceEnabled() } returns false
        every { locationProvider.getLastKnownLocation() } returns null
        every { locationProvider.getLastKnownLocationAgeMinutes() } returns null
        coEvery {
            placeRepository.getPlacesPage(any(), any(), any(), any())
        } returns OpResult.success(PagedResult(samplePlaces, null))
        coEvery { locationProvider.getCurrentLocation() } returns null
    }

    private fun kotlinx.coroutines.test.TestScope.createAndObserve(): PlaceListViewModel {
        val vm = PlaceListViewModel(placeRepository, authRepository, locationProvider)
        backgroundScope.launch { vm.uiState.collect {} }
        return vm
    }

    @Nested
    @DisplayName("Initial state & loading")
    inner class InitialState {

        @Test
        fun `loads all places after initialization`() = runTest {
            viewModel = createAndObserve()
            advanceUntilIdle()

            val state = viewModel.uiState.value
            assertTrue(state.screenState is ScreenState.Content)
            assertEquals(4, (state.screenState as ScreenState.Content).data.size)
        }

        @Test
        fun `default sort is NEAREST`() = runTest {
            viewModel = createAndObserve()
            advanceUntilIdle()

            assertEquals(PlaceListViewModel.SortOrder.NEAREST, viewModel.uiState.value.sortOrder)
        }

        @Test
        fun `uiState combines all inputs without array index crash`() = runTest {
            val twelvePlaces = (0 until 12).map { index ->
                TestFixtures.place(id = "p-$index", name = "Place $index")
            }
            coEvery {
                placeRepository.getPlacesPage(any(), any(), any(), any())
            } returns OpResult.success(PagedResult(twelvePlaces, null))
            every { locationProvider.hasPermission() } returns true
            every { locationProvider.isServiceEnabled() } returns true
            coEvery { locationProvider.getCurrentLocation() } returns (52.23 to 21.01)

            viewModel = createAndObserve()
            advanceUntilIdle()

            val state = viewModel.uiState.value
            assertEquals(12, (state.screenState as ScreenState.Content).data.size)
            assertTrue(state.hasLocationPermission)
            assertTrue(state.isLocationServiceEnabled)
            assertEquals(52.23 to 21.01, state.userLocation)
        }

        @Test
        fun `repository failure transitions state to Error`() = runTest {
            coEvery {
                placeRepository.getPlacesPage(any(), any(), any(), any())
            } returns OpResult.failure(RuntimeException("Network error"))

            viewModel = createAndObserve()
            advanceUntilIdle()

            assertTrue(viewModel.uiState.value.screenState is ScreenState.Error)
        }

        @Test
        fun `refreshing clears previous error and returns to Loading`() = runTest {
            coEvery {
                placeRepository.getPlacesPage(any(), any(), any(), any())
            } returns OpResult.failure(RuntimeException("Fail"))

            viewModel = createAndObserve()
            advanceUntilIdle()
            assertTrue(viewModel.uiState.value.screenState is ScreenState.Error)

            coEvery {
                placeRepository.getPlacesPage(any(), any(), any(), any())
            } coAnswers {
                kotlinx.coroutines.delay(100)
                OpResult.success(PagedResult(samplePlaces, null))
            }

            viewModel.refresh()
            // After refresh() call, it should be Loading again because error is cleared and paged is still null
            assertTrue(viewModel.uiState.value.screenState is ScreenState.Loading)
            
            advanceUntilIdle()
            assertTrue(viewModel.uiState.value.screenState is ScreenState.Content)
        }
    }

    @Nested
    @DisplayName("Sorting")
    inner class Sorting {

        @Test
        fun `RECENTLY_ADDED sorts by createdAtMillis desc`() = runTest {
            viewModel = createAndObserve()
            advanceUntilIdle()

            viewModel.onSortOrderChange(PlaceListViewModel.SortOrder.RECENTLY_ADDED)
            advanceUntilIdle()

            val places = (viewModel.uiState.value.screenState as ScreenState.Content).data
            assertEquals("p4", places[0].id)
            assertEquals("p3", places[1].id)
            assertEquals("p2", places[2].id)
            assertEquals("p1", places[3].id)
        }

        @Test
        fun `ADDED_BY_ME asks for own places instead of paging through all of them`() = runTest {
            val old = TestFixtures.place(id = "old", ownerUserId = "user-1", createdAtMillis = 1L)
            coEvery { placeRepository.syncPlacesByOwner("user-1") } returns OpResult.success(listOf(old))
            coEvery {
                placeRepository.getPlacesPage(any(), any(), any(), any())
            } returns OpResult.success(PagedResult(samplePlaces, "cursor-1"))
            viewModel = createAndObserve()
            advanceUntilIdle()

            viewModel.onSortOrderChange(PlaceListViewModel.SortOrder.ADDED_BY_ME)
            advanceUntilIdle()

            val state = viewModel.uiState.value
            assertEquals(listOf("old"), (state.screenState as ScreenState.Content).data.map { it.id })
            assertFalse(state.hasMore)
            coVerify(exactly = 1) { placeRepository.getPlacesPage(any(), any(), any(), any()) }
        }

        @Test
        fun `ADDED_BY_ME without own places is empty and stops loading`() = runTest {
            coEvery { placeRepository.syncPlacesByOwner("user-1") } returns OpResult.success(emptyList())
            viewModel = createAndObserve()
            advanceUntilIdle()

            viewModel.onSortOrderChange(PlaceListViewModel.SortOrder.ADDED_BY_ME)
            advanceUntilIdle()

            assertEquals(ScreenState.Empty, viewModel.uiState.value.screenState)
            assertFalse(viewModel.uiState.value.isRefreshing)
        }

        @Test
        fun `leaving ADDED_BY_ME loads everyone's places again`() = runTest {
            coEvery { placeRepository.syncPlacesByOwner("user-1") } returns OpResult.success(emptyList())
            viewModel = createAndObserve()
            viewModel.onSortOrderChange(PlaceListViewModel.SortOrder.ADDED_BY_ME)
            advanceUntilIdle()

            viewModel.onSortOrderChange(PlaceListViewModel.SortOrder.RECENTLY_ADDED)
            advanceUntilIdle()

            assertEquals(4, (viewModel.uiState.value.screenState as ScreenState.Content).data.size)
        }

        @Test
        fun `WORST_RATED puts places without reviews last`() = runTest {
            viewModel = createAndObserve()
            advanceUntilIdle()

            viewModel.onSortOrderChange(PlaceListViewModel.SortOrder.WORST_RATED)
            advanceUntilIdle()

            val places = (viewModel.uiState.value.screenState as ScreenState.Content).data
            assertEquals(listOf("p2", "p1", "p3", "p4"), places.map { it.id })
        }
    }

    @Nested
    @DisplayName("Filtering")
    inner class Filtering {

        @Test
        fun `onCategorySelect triggers refresh from repository`() = runTest {
            viewModel = createAndObserve()
            advanceUntilIdle()
            clearMocks(placeRepository, answers = false)

            viewModel.onCategorySelect(PlaceCategory.PLAYGROUND)
            advanceUntilIdle()

            coVerify {
                placeRepository.getPlacesPage(any(), null, PlaceCategory.PLAYGROUND, any())
            }
        }

        @Test
        fun `onSearchQueryChange filters locally without repository refresh`() = runTest {
            viewModel = createAndObserve()
            advanceUntilIdle()
            clearMocks(placeRepository, answers = false)

            viewModel.onSearchQueryChange("restauracja")
            advanceUntilIdle()

            val places = (viewModel.uiState.value.screenState as ScreenState.Content).data
            assertEquals(listOf("p2"), places.map { it.id })
            coVerify(exactly = 0) { placeRepository.getPlacesPage(any(), any(), any(), any()) }
        }

        @Test
        fun `onSearchQueryChange ignores case`() = runTest {
            viewModel = createAndObserve()
            advanceUntilIdle()

            viewModel.onSearchQueryChange("RESTAURACJA")
            advanceUntilIdle()

            val places = (viewModel.uiState.value.screenState as ScreenState.Content).data
            assertEquals(listOf("p2"), places.map { it.id })
        }

        @Test
        fun `onSearchQueryChange ignores polish diacritics`() = runTest {
            val polishPlace = TestFixtures.place(id = "pl1", name = "Łęki")
            coEvery {
                placeRepository.getPlacesPage(any(), any(), any(), any())
            } returns OpResult.success(PagedResult(listOf(polishPlace), null))

            viewModel = createAndObserve()
            advanceUntilIdle()

            viewModel.onSearchQueryChange("Leki")
            advanceUntilIdle()

            val places = (viewModel.uiState.value.screenState as ScreenState.Content).data
            assertEquals(listOf("pl1"), places.map { it.id })
        }

        @Test
        fun `onSearchQueryChange sorts stronger matches first`() = runTest {
            val weakMatch = TestFixtures.place(
                id = "weak",
                name = "Długość Całego Jak Cm Cc Co ich Czeka już Zł ja do jak"
            )
            val strongMatch = TestFixtures.place(id = "strong", name = "Łęki")
            coEvery {
                placeRepository.getPlacesPage(any(), any(), any(), any())
            } returns OpResult.success(PagedResult(listOf(weakMatch, strongMatch), null))

            viewModel = createAndObserve()
            advanceUntilIdle()

            viewModel.onSearchQueryChange("le")
            advanceUntilIdle()

            val places = (viewModel.uiState.value.screenState as ScreenState.Content).data
            assertEquals(listOf("strong", "weak"), places.map { it.id })
        }

        @Test
        fun `onSearchQueryChange disables pagination while searching`() = runTest {
            coEvery {
                placeRepository.getPlacesPage(any(), null, any(), any())
            } returns OpResult.success(PagedResult(samplePlaces, "cursor-1"))

            viewModel = createAndObserve()
            advanceUntilIdle()

            viewModel.onSearchQueryChange("plac")
            advanceUntilIdle()

            assertFalse(viewModel.uiState.value.hasMore)

            clearMocks(placeRepository, answers = false)
            viewModel.loadMore()
            advanceUntilIdle()

            coVerify(exactly = 0) {
                placeRepository.getPlacesPage(any(), "cursor-1", any(), any())
            }
        }
    }

    @Nested
    @DisplayName("Pagination")
    inner class Pagination {

        @Test
        fun `loadMore appends items from next page`() = runTest {
            val firstPage = samplePlaces
            val secondPage = listOf(TestFixtures.place(id = "p5"))

            coEvery {
                placeRepository.getPlacesPage(any(), null, any(), any())
            } returns OpResult.success(PagedResult(firstPage, "cursor-1"))

            coEvery {
                placeRepository.getPlacesPage(any(), "cursor-1", any(), any())
            } returns OpResult.success(PagedResult(secondPage, null))

            viewModel = createAndObserve()
            advanceUntilIdle()

            val initialPlaces = (viewModel.uiState.value.screenState as ScreenState.Content).data
            assertEquals(4, initialPlaces.size)
            assertTrue(viewModel.uiState.value.hasMore)

            viewModel.loadMore()
            advanceUntilIdle()

            val finalPlaces = (viewModel.uiState.value.screenState as ScreenState.Content).data
            assertEquals(5, finalPlaces.size)
            assertFalse(viewModel.uiState.value.hasMore)
        }

        @Test
        fun `loadMore skips duplicated place ids from next page`() = runTest {
            val duplicate = samplePlaces.first()
            val newPlace = TestFixtures.place(id = "p5")

            coEvery {
                placeRepository.getPlacesPage(any(), null, any(), any())
            } returns OpResult.success(PagedResult(samplePlaces, "cursor-1"))

            coEvery {
                placeRepository.getPlacesPage(any(), "cursor-1", any(), any())
            } returns OpResult.success(PagedResult(listOf(duplicate, newPlace), null))

            viewModel = createAndObserve()
            advanceUntilIdle()

            viewModel.loadMore()
            advanceUntilIdle()

            val places = (viewModel.uiState.value.screenState as ScreenState.Content).data
            val ids = places.map { it.id }
            assertEquals(ids.distinct(), ids)
            assertEquals(setOf("p1", "p2", "p3", "p4", "p5"), ids.toSet())
        }

        @Test
        fun `filter searches further pages before showing an empty list`() = runTest {
            val match = TestFixtures.place(id = "match", amenities = setOf(Amenity.CHANGING_TABLE))
            coEvery {
                placeRepository.getPlacesPage(any(), null, any(), any())
            } returns OpResult.success(PagedResult(samplePlaces, "cursor-1"))
            coEvery {
                placeRepository.getPlacesPage(any(), "cursor-1", any(), any())
            } returns OpResult.success(PagedResult(listOf(match), null))
            viewModel = createAndObserve()
            advanceUntilIdle()

            viewModel.onAmenityToggled(Amenity.CHANGING_TABLE)
            advanceUntilIdle()

            val places = (viewModel.uiState.value.screenState as ScreenState.Content).data
            assertEquals(listOf("match"), places.map { it.id })
        }

        @Test
        fun `loading icon disappears when the server does not answer`() = runTest {
            coEvery {
                placeRepository.getPlacesPage(any(), any(), any(), any())
            } coAnswers { kotlinx.coroutines.awaitCancellation() }

            viewModel = createAndObserve()
            advanceUntilIdle()

            assertFalse(viewModel.uiState.value.isRefreshing)
            assertTrue(viewModel.uiState.value.screenState is ScreenState.Error)
        }

        @Test
        fun `loadMore gives up when the next page does not answer`() = runTest {
            coEvery {
                placeRepository.getPlacesPage(any(), null, any(), any())
            } returns OpResult.success(PagedResult(samplePlaces, "cursor-1"))
            coEvery {
                placeRepository.getPlacesPage(any(), "cursor-1", any(), any())
            } coAnswers { kotlinx.coroutines.awaitCancellation() }
            viewModel = createAndObserve()
            advanceUntilIdle()

            viewModel.loadMore()
            advanceUntilIdle()

            assertFalse(viewModel.uiState.value.isLoadingMore)
            assertFalse(viewModel.uiState.value.hasMore)
        }

        @Test
        fun `loadMore stops pagination after next page failure`() = runTest {
            coEvery {
                placeRepository.getPlacesPage(any(), null, any(), any())
            } returns OpResult.success(PagedResult(samplePlaces, "cursor-1"))

            coEvery {
                placeRepository.getPlacesPage(any(), "cursor-1", any(), any())
            } returns OpResult.failure(IllegalStateException("network"))

            viewModel = createAndObserve()
            advanceUntilIdle()

            viewModel.loadMore()
            advanceUntilIdle()

            assertFalse(viewModel.uiState.value.hasMore)
            assertFalse(viewModel.uiState.value.isLoadingMore)
        }
    }
}
