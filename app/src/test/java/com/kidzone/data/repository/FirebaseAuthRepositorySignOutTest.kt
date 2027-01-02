package com.kidzone.data.repository

import com.google.android.gms.tasks.Task
import com.google.android.gms.tasks.TaskCompletionSource
import com.google.android.gms.tasks.Tasks
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.firestore.DocumentReference
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.messaging.FirebaseMessaging
import io.mockk.every
import io.mockk.mockk
import io.mockk.mockkStatic
import io.mockk.unmockkStatic
import io.mockk.verify
import io.mockk.verifyOrder
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test

/** Token powiadomień trzeba odpiąć przed wylogowaniem, bo potem reguły odrzucają zapis. */
@OptIn(ExperimentalCoroutinesApi::class)
class FirebaseAuthRepositorySignOutTest {

    private val messagingDoc = mockk<DocumentReference>()
    private val firebaseAuth = mockk<FirebaseAuth>(relaxed = true) {
        every { currentUser } returns mockk { every { uid } returns UID }
    }
    private val firestore = mockk<FirebaseFirestore> {
        every {
            collection("users").document(UID).collection("private").document("messaging")
        } returns messagingDoc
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
        analytics = mockk(relaxed = true),
        appContext = mockk(),
        // Anulowany zakres pomija czyszczenie lokalnych danych w tle.
        externalScope = CoroutineScope(Job().apply { cancel() })
    )

    @BeforeEach
    fun setUp() {
        mockkStatic(FirebaseMessaging::class)
        every { FirebaseMessaging.getInstance() } returns mockk {
            every { token } returns Tasks.forResult("token")
        }
    }

    @AfterEach
    fun tearDown() = unmockkStatic(FirebaseMessaging::class)

    private fun tokenRemovalReturns(result: Task<Void>) {
        every { messagingDoc.update("fcmTokens", any()) } returns result
    }

    @Test
    fun `token is removed before signing out`() = runTest {
        tokenRemovalReturns(Tasks.forResult(null))

        repository.signOut()

        verifyOrder {
            messagingDoc.update("fcmTokens", any())
            firebaseAuth.signOut()
        }
    }

    @Test
    fun `waits for the server before signing out`() = runTest {
        val removal = TaskCompletionSource<Void>()
        tokenRemovalReturns(removal.task)

        val signOut = launch { repository.signOut() }
        runCurrent()
        verify(exactly = 0) { firebaseAuth.signOut() }

        removal.setResult(null)
        signOut.join()
        verify(exactly = 1) { firebaseAuth.signOut() }
    }

    @Test
    fun `signs out when the server does not respond`() = runTest {
        tokenRemovalReturns(TaskCompletionSource<Void>().task)

        repository.signOut()

        verify(exactly = 1) { firebaseAuth.signOut() }
    }

    @Test
    fun `signs out when token removal fails`() = runTest {
        tokenRemovalReturns(Tasks.forException(IllegalStateException("denied")))

        repository.signOut()

        verify(exactly = 1) { firebaseAuth.signOut() }
    }

    private companion object {
        const val UID = "user-1"
    }
}
