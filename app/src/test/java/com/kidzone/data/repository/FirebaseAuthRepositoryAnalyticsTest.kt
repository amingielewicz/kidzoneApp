package com.kidzone.data.repository

import com.google.android.gms.tasks.Tasks
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.FirebaseUser
import com.google.firebase.auth.GoogleAuthProvider
import com.google.firebase.firestore.FirebaseFirestore
import com.kidzone.analytics.AnalyticsHelper
import com.kidzone.utils.OpResult
import io.mockk.confirmVerified
import io.mockk.every
import io.mockk.mockk
import io.mockk.mockkStatic
import io.mockk.unmockkStatic
import io.mockk.verify
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.test.runTest
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test

/** Pierwsze logowanie przez Google to rejestracja, każde następne to logowanie. */
class FirebaseAuthRepositoryAnalyticsTest {

    private val analytics = mockk<AnalyticsHelper>(relaxed = true)
    private val firebaseAuth = mockk<FirebaseAuth>()
    private val firestore = mockk<FirebaseFirestore>(relaxed = true) {
        every { collection("users").document("me").get() } returns Tasks.forResult(
            mockk(relaxed = true) { every { exists() } returns false }
        )
    }
    private val repository = FirebaseAuthRepository(
        firebaseAuth = firebaseAuth,
        firestore = firestore,
        firebaseStorage = mockk(),
        database = mockk(),
        authEmailSender = mockk(),
        loginAttemptLimiter = mockk(),
        imageCompressor = mockk(),
        dailyLimits = mockk(relaxed = true),
        analytics = analytics,
        appContext = mockk(),
        externalScope = CoroutineScope(Job())
    )

    @BeforeEach
    fun setUp() {
        mockkStatic(GoogleAuthProvider::class)
        every { GoogleAuthProvider.getCredential(any(), any()) } returns mockk()
        // Brak potwierdzenia zapisu nowego profilu nie blokuje logowania.
        every { firestore.batch().commit() } returns Tasks.forResult(null)
    }

    @AfterEach
    fun tearDown() = unmockkStatic(GoogleAuthProvider::class)

    @Test
    fun `first Google sign-in counts as a sign-up`() = runTest {
        signInWithGoogle(isNew = true)

        verify(exactly = 1) { analytics.logSignUp("google") }
        confirmVerified(analytics)
    }

    @Test
    fun `next Google sign-in counts as a login`() = runTest {
        signInWithGoogle(isNew = false)

        verify(exactly = 1) { analytics.logLogin("google") }
        confirmVerified(analytics)
    }

    private suspend fun signInWithGoogle(isNew: Boolean) {
        val firebaseUser = mockk<FirebaseUser>(relaxed = true) {
            every { uid } returns "me"
            every { photoUrl } returns null
        }
        every { firebaseAuth.signInWithCredential(any()) } returns Tasks.forResult(
            mockk {
                every { user } returns firebaseUser
                every { additionalUserInfo } returns mockk { every { isNewUser } returns isNew }
            }
        )
        assertTrue(repository.signInWithGoogle("token") is OpResult.Success)
    }
}
