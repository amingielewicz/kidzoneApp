package com.kidzone.presentation.auth

import com.kidzone.R
import com.kidzone.domain.repository.AuthRepository
import com.kidzone.testutil.MainDispatcherRule
import com.kidzone.testutil.TestFixtures
import com.kidzone.utils.OpResult
import com.kidzone.utils.UiText
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.mockk
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runTest
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.DisplayName
import org.junit.jupiter.api.Nested
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.extension.RegisterExtension

/**
 * 🧪 Cel testu:
 * - Weryfikacja procesu rejestracji nowego użytkownika przez [RegisterViewModel].
 * - Sprawdzenie lokalnej walidacji formularza i obsługi błędów z backendu.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class RegisterViewModelTest {

    private val testDispatcher = UnconfinedTestDispatcher()

    @RegisterExtension
    val mainDispatcherRule = MainDispatcherRule(testDispatcher)

    private lateinit var authRepository: AuthRepository
    private lateinit var viewModel: RegisterViewModel

    @BeforeEach
    fun setUp() {
        authRepository = mockk(relaxed = true)
        viewModel = RegisterViewModel(authRepository)
    }

    @Nested
    @DisplayName("Form validation")
    inner class FormValidation {

        @Test
        fun `initial state has empty fields and form is invalid`() {
            val state = viewModel.uiState.value
            assertEquals("", state.name)
            assertEquals("", state.email)
            assertEquals("", state.password)
            assertFalse(state.isFormValid)
        }

        @Test
        fun `isEmailValid returns true for valid email`() {
            viewModel.onEmailChange("user@example.com")
            assertTrue(viewModel.uiState.value.isEmailValid)
        }

        @Test
        fun `isPasswordValid returns true for strong password`() {
            viewModel.onPasswordChange("StrongP@ss123!")
            assertTrue(viewModel.uiState.value.isPasswordValid)
        }

        @Test
        fun `name is cut to the length accepted by the server`() {
            viewModel.onNameChange("x".repeat(51))

            assertEquals(50, viewModel.uiState.value.name.length)
        }

        @Test
        fun `isFormValid becomes true when all requirements are met`() {
            viewModel.onNameChange("Jan Kowalski")
            viewModel.onEmailChange("jan@example.com")
            viewModel.onPasswordChange("StrongP@ss123!")
            
            val state = viewModel.uiState.value
            assertTrue(state.isNameValid, "Name should be valid")
            assertTrue(state.isEmailValid, "Email should be valid")
            assertTrue(state.isPasswordValid, "Password should be valid")
            assertTrue(state.isFormValid, "Whole form should be valid")
        }

        @Test
        fun `changing name clears error message`() {
            viewModel.onEmailChange("jan@example.com")
            viewModel.onPasswordChange("StrongP@ss123!")
            
            // Trigger error by submitting blank name
            viewModel.onNameChange("")
            viewModel.register()
            assertNotNull(viewModel.uiState.value.errorMessage)

            viewModel.onNameChange("Jan")
            assertNull(viewModel.uiState.value.errorMessage)
        }
    }

    @Nested
    @DisplayName("Registration process")
    inner class Register {

        @Test
        fun `successful registration signs out to force verification`() = runTest {
            val user = TestFixtures.user()
            coEvery { authRepository.registerWithEmail(any(), any(), any()) } returns
                OpResult.success(user)

            viewModel.onNameChange("Jan Kowalski")
            viewModel.onEmailChange("jan@example.com")
            viewModel.onPasswordChange("StrongP@ss123!")
            
            viewModel.register()
            advanceUntilIdle()

            assertTrue(viewModel.uiState.value.isRegistered)
            coVerify { authRepository.signOut() }
        }

        @Test
        fun `trims inputs before repository call`() = runTest {
            coEvery { authRepository.registerWithEmail(any(), any(), any()) } returns
                OpResult.success(TestFixtures.user())

            viewModel.onNameChange("  Jan  ")
            viewModel.onEmailChange("  jan@example.com  ")
            viewModel.onPasswordChange("StrongP@ss123!")
            
            viewModel.register()
            advanceUntilIdle()

            coVerify { authRepository.registerWithEmail("Jan", "jan@example.com", "StrongP@ss123!") }
        }
    }
}
