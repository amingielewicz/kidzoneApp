package com.kidzone.data.repository

import android.content.Context
import android.content.SharedPreferences
import com.google.android.gms.tasks.Tasks
import com.google.firebase.FirebaseTooManyRequestsException
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.FirebaseAuthInvalidCredentialsException
import com.kidzone.data.local.LoginAttemptLimiter
import com.kidzone.data.remote.AuthEmailSender
import com.kidzone.utils.AuthException
import com.kidzone.utils.OpResult
import io.mockk.coEvery
import io.mockk.every
import io.mockk.mockk
import io.mockk.verify
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.test.runTest
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertDoesNotThrow
import org.junit.jupiter.api.assertThrows

/** Najwyżej 5 błędnych haseł w ciągu 15 minut dla jednego adresu. */
class FirebaseAuthRepositoryLoginLimitTest {

    private val stored = mutableMapOf<String, String>()
    private val editor = mockk<SharedPreferences.Editor>(relaxed = true)
    private val prefs = mockk<SharedPreferences> {
        every { getString(any(), any()) } answers { stored[firstArg()] }
        every { edit() } returns editor
    }
    private val limiter = LoginAttemptLimiter(
        mockk<Context> { every { getSharedPreferences(any(), any()) } returns prefs }
    )
    private val firebaseAuth = mockk<FirebaseAuth>()
    private val emailSender = mockk<AuthEmailSender>()
    private val repository = FirebaseAuthRepository(
        firebaseAuth = firebaseAuth,
        firestore = mockk(),
        firebaseStorage = mockk(),
        database = mockk(),
        authEmailSender = emailSender,
        loginAttemptLimiter = limiter,
        imageCompressor = mockk(),
        dailyLimits = mockk(relaxed = true),
        analytics = mockk(relaxed = true),
        appContext = mockk(),
        externalScope = CoroutineScope(Job())
    )

    init {
        every { editor.putString(any(), any()) } answers {
            stored[firstArg()] = secondArg()
            editor
        }
        every { editor.remove(any()) } answers {
            stored.remove(firstArg<String>())
            editor
        }
    }

    private fun loginFailsWith(error: Exception) {
        every { firebaseAuth.signInWithEmailAndPassword(any(), any()) } returns Tasks.forException(error)
    }

    private fun wrongPassword() = mockk<FirebaseAuthInvalidCredentialsException>(relaxed = true) {
        every { message } returns "wrong password"
    }

    private suspend fun signInError(email: String = EMAIL) =
        (repository.signInWithEmail(email, "x") as OpResult.Failure).error

    @Test
    fun `sixth attempt is refused without asking Firebase`() = runTest {
        loginFailsWith(wrongPassword())

        repeat(5) { assertEquals(AuthException.InvalidCredentials, signInError()) }

        assertEquals(AuthException.TooManyLoginAttempts, signInError(" A@B.pl"))
        verify(exactly = 5) { firebaseAuth.signInWithEmailAndPassword(any(), any()) }
        assertEquals(AuthException.InvalidCredentials, signInError("other@b.pl"))
    }

    @Test
    fun `connection errors do not count`() = runTest {
        loginFailsWith(IllegalStateException("offline"))

        repeat(6) { signInError() }

        assertDoesNotThrow { limiter.check(EMAIL) }
    }

    @Test
    fun `password reset unlocks signing in`() = runTest {
        coEvery { emailSender.sendPasswordReset(EMAIL) } returns Unit
        repeat(5) { limiter.recordFailure(EMAIL) }

        repository.sendPasswordResetEmail(EMAIL)

        assertDoesNotThrow { limiter.check(EMAIL) }
    }

    @Test
    fun `lock ends after 15 minutes`() {
        repeat(5) { limiter.recordFailure(EMAIL, now = 1_000L) }

        assertThrows<AuthException.TooManyLoginAttempts> { limiter.check(EMAIL, now = 1_000L + 899_999L) }
        assertDoesNotThrow { limiter.check(EMAIL, now = 1_000L + 900_000L) }
    }

    @Test
    fun `Firebase lock is not reported as a connection error`() = runTest {
        loginFailsWith(mockk<FirebaseTooManyRequestsException>(relaxed = true))

        assertEquals(AuthException.TooManyLoginAttempts, signInError())
    }

    private companion object {
        const val EMAIL = "a@b.pl"
    }
}
