package com.kidzone.presentation.main

import com.kidzone.domain.model.User
import com.kidzone.domain.repository.AuthRepository
import com.kidzone.domain.service.AnalyticsConsent
import com.kidzone.testutil.MainDispatcherRule
import com.kidzone.testutil.TestFixtures
import com.kidzone.utils.OpResult
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runTest
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.extension.RegisterExtension

/** Regulamin pokazujemy dopiero, gdy profil jest wczytany i nie ma w nim zgody. */
@OptIn(ExperimentalCoroutinesApi::class)
class MainViewModelTest {

    companion object {
        @JvmField
        @RegisterExtension
        val mainDispatcherRule = MainDispatcherRule()

        const val DAY_MS = 24 * 60 * 60 * 1000L
    }

    private val session = MutableStateFlow<User?>(TestFixtures.user())
    private val profile = MutableStateFlow<User?>(null)
    private val authRepository = mockk<AuthRepository>(relaxed = true) {
        every { currentUser } returns session
        every { observeUser(any()) } returns profile
    }
    private val consent = object : AnalyticsConsent {
        override val granted = MutableStateFlow<Boolean?>(null)
        override fun setGranted(granted: Boolean) {
            this.granted.value = granted
        }
    }

    @Test
    fun `session ended by Firebase clears local data and leads to login`() = runTest {
        val viewModel = MainViewModel(authRepository, consent)
        advanceUntilIdle()
        assertFalse(viewModel.uiState.value.isSessionEnded)
        coVerify(exactly = 0) { authRepository.signOut() }

        session.value = null
        advanceUntilIdle()
        assertTrue(viewModel.uiState.value.isSessionEnded)
        coVerify(exactly = 1) { authRepository.signOut() }
    }

    @Test
    fun `terms dialog stays hidden until profile is loaded`() = runTest {
        val viewModel = MainViewModel(authRepository, consent)
        advanceUntilIdle()
        assertFalse(viewModel.uiState.value.showTosDialog)

        profile.value = TestFixtures.user().copy(tosAcceptedAtMillis = 0L)
        advanceUntilIdle()
        assertTrue(viewModel.uiState.value.showTosDialog)
    }

    @Test
    fun `terms dialog is not shown to user who accepted`() = runTest {
        profile.value = TestFixtures.user().copy(tosAcceptedAtMillis = 1L)
        val viewModel = MainViewModel(authRepository, consent)
        advanceUntilIdle()
        assertFalse(viewModel.uiState.value.showTosDialog)
    }

    @Test
    fun `analytics question does not follow the terms on the first day`() = runTest {
        profile.value = TestFixtures.user().copy(tosAcceptedAtMillis = 0L)
        coEvery { authRepository.acceptTos() } returns OpResult.success(Unit)
        val viewModel = MainViewModel(authRepository, consent)
        viewModel.onAppOpened(now = DAY_MS * 10)
        advanceUntilIdle()
        assertFalse(viewModel.uiState.value.showAnalyticsConsentDialog)

        viewModel.acceptTos()
        profile.value = TestFixtures.user().copy(tosAcceptedAtMillis = DAY_MS * 10)
        advanceUntilIdle()
        assertFalse(viewModel.uiState.value.showAnalyticsConsentDialog)
    }

    @Test
    fun `analytics question appears when the app is opened a day after accepting the terms`() = runTest {
        profile.value = TestFixtures.user().copy(tosAcceptedAtMillis = 1L)
        val viewModel = MainViewModel(authRepository, consent)
        viewModel.onAppOpened(now = DAY_MS)
        advanceUntilIdle()
        assertFalse(viewModel.uiState.value.showAnalyticsConsentDialog)

        viewModel.onAppOpened(now = DAY_MS + 1L)
        assertTrue(viewModel.uiState.value.showAnalyticsConsentDialog)
    }

    @Test
    fun `analytics question disappears after any answer`() = runTest {
        profile.value = TestFixtures.user().copy(tosAcceptedAtMillis = 1L)
        val viewModel = MainViewModel(authRepository, consent)
        viewModel.onAppOpened(now = DAY_MS * 2)
        advanceUntilIdle()
        assertTrue(viewModel.uiState.value.showAnalyticsConsentDialog)

        viewModel.answerAnalyticsConsent(false)
        advanceUntilIdle()
        assertFalse(viewModel.uiState.value.showAnalyticsConsentDialog)
    }
}
