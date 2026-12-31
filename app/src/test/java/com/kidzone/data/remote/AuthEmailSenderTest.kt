package com.kidzone.data.remote

import com.google.android.gms.tasks.Task
import com.google.android.gms.tasks.TaskCompletionSource
import com.google.android.gms.tasks.Tasks
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.FirebaseUser
import com.google.firebase.functions.FirebaseFunctions
import com.google.firebase.functions.FirebaseFunctionsException
import com.google.firebase.functions.HttpsCallableResult
import com.kidzone.utils.AuthException
import io.mockk.every
import io.mockk.mockk
import io.mockk.slot
import io.mockk.verify
import kotlinx.coroutines.test.runTest
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows

/** E-mail musi wyjść także wtedy, gdy funkcja `sendAuthEmail` nie działa. */
class AuthEmailSenderTest {

    private val payload = slot<Map<String, String?>>()
    private val functions = mockk<FirebaseFunctions>()
    private val firebaseAuth = mockk<FirebaseAuth> {
        every { sendPasswordResetEmail(any()) } returns Tasks.forResult(null)
    }
    private val user = mockk<FirebaseUser> {
        every { sendEmailVerification() } returns Tasks.forResult(null)
        every { verifyBeforeUpdateEmail(any()) } returns Tasks.forResult(null)
    }
    private val sender = AuthEmailSender(firebaseAuth, functions)

    private fun functionReturns(result: Task<HttpsCallableResult>) {
        every { functions.getHttpsCallable("sendAuthEmail").call(capture(payload)) } returns result
    }

    @Test
    fun `standard email is not sent when the function succeeds`() = runTest {
        functionReturns(Tasks.forResult(mockk()))

        sender.sendVerification(user)
        sender.sendPasswordReset("a@b.pl")
        sender.sendEmailChange(user, "new@b.pl")

        verify(exactly = 0) {
            user.sendEmailVerification()
            firebaseAuth.sendPasswordResetEmail(any())
            user.verifyBeforeUpdateEmail(any())
        }
        assertEquals("change", payload.captured["type"])
        assertEquals("new@b.pl", payload.captured["email"])
    }

    @Test
    fun `standard email is sent when the function fails`() = runTest {
        functionReturns(Tasks.forException(IllegalStateException("not found")))

        sender.sendVerification(user)
        sender.sendPasswordReset("a@b.pl")
        sender.sendEmailChange(user, "new@b.pl")

        verify(exactly = 1) {
            user.sendEmailVerification()
            firebaseAuth.sendPasswordResetEmail("a@b.pl")
            user.verifyBeforeUpdateEmail("new@b.pl")
        }
    }

    @Test
    fun `standard email does not bypass an exhausted limit`() = runTest {
        functionReturns(
            Tasks.forException(
                mockk<FirebaseFunctionsException>(relaxed = true) {
                    every { code } returns FirebaseFunctionsException.Code.RESOURCE_EXHAUSTED
                }
            )
        )

        assertThrows<AuthException.TooManyAttempts> { sender.sendPasswordReset("a@b.pl") }

        verify(exactly = 0) { firebaseAuth.sendPasswordResetEmail(any()) }
    }

    @Test
    fun `standard email is sent when the function does not answer`() = runTest {
        functionReturns(TaskCompletionSource<HttpsCallableResult>().task)

        sender.sendVerification(user)

        verify(exactly = 1) { user.sendEmailVerification() }
    }
}
