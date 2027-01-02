package com.kidzone.logging

import com.google.firebase.FirebaseNetworkException
import com.google.firebase.firestore.FirebaseFirestoreException
import com.google.firebase.firestore.FirebaseFirestoreException.Code
import com.google.firebase.storage.StorageException
import com.kidzone.R
import com.kidzone.utils.AuthException
import com.kidzone.utils.RepositoryException
import io.mockk.every
import io.mockk.mockk
import kotlinx.coroutines.CancellationException
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.MethodSource
import timber.log.Timber
import java.io.IOException
import java.util.concurrent.ExecutionException
import java.util.concurrent.TimeoutException

class OperationFailureTest {

    private val reported = mutableListOf<OperationFailure>()
    private val tree = object : Timber.Tree() {
        override fun log(priority: Int, tag: String?, message: String, t: Throwable?) {
            (t as? OperationFailure)?.let(reported::add)
        }
    }

    @BeforeEach
    fun setUp() = Timber.plant(tree)

    @AfterEach
    fun tearDown() = Timber.uproot(tree)

    @Test
    fun `reports the operation and code without the original text`() {
        logFailure("addReview", firestoreError(Code.PERMISSION_DENIED))

        val failure = reported.single()
        assertEquals("addReview: FIRESTORE_PERMISSION_DENIED", failure.message)
        assertNull(failure.cause)
        assertEquals("com.kidzone.failed.addReview", failure.stackTrace.first().className)
    }

    @Test
    fun `reports an unexpected error hidden under a network message`() {
        logFailure("signInWithEmail", AuthException.Network(IllegalStateException("adam@example.com")))

        assertEquals("signInWithEmail: java.lang.IllegalStateException", reported.single().message)
    }

    @ParameterizedTest
    @MethodSource("expectedErrors")
    fun `does not report everyday situations`(error: Throwable) {
        logFailure("operation", error)

        assertTrue(reported.isEmpty())
    }

    @Test
    fun `passes the error on after logging it`() {
        val error = IllegalStateException()

        assertEquals(error, assertThrows<IllegalStateException> { loggingFailure("upload") { throw error } })
        assertEquals(1, reported.size)
    }

    private companion object {
        fun firestoreError(code: Code) = FirebaseFirestoreException("users/abc adam@example.com", code)

        @JvmStatic
        fun expectedErrors() = listOf(
            CancellationException(),
            AuthException.InvalidCredentials,
            AuthException.Network(mockk<FirebaseNetworkException>(relaxed = true) { every { cause } returns null }),
            RepositoryException.DailyLimitReached(R.string.error_daily_limit),
            RepositoryException.Timeout(R.string.error_timeout),
            IOException(),
            TimeoutException(),
            ExecutionException(IOException()),
            firestoreError(Code.UNAVAILABLE),
            mockk<StorageException>(relaxed = true) {
                every { cause } returns null
                every { errorCode } returns StorageException.ERROR_OBJECT_NOT_FOUND
            }
        )
    }
}
