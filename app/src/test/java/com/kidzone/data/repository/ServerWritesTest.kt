package com.kidzone.data.repository

import com.google.android.gms.tasks.TaskCompletionSource
import com.google.firebase.firestore.DocumentReference
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.Transaction
import com.kidzone.utils.RepositoryException
import io.mockk.every
import io.mockk.mockk
import io.mockk.slot
import io.mockk.verify
import kotlinx.coroutines.test.runTest
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class ServerWritesTest {

    @Test
    fun `write that waited for the network is abandoned after the timeout`() = runTest {
        val firestore = mockk<FirebaseFirestore>()
        val reference = mockk<DocumentReference>()
        val transaction = mockk<Transaction>(relaxed = true)
        val body = slot<Transaction.Function<Any>>()
        every { firestore.runTransaction(capture(body)) } returns TaskCompletionSource<Any>().task

        val error = runCatching {
            firestore.writeOnServer(reference) { tx, _ -> tx.delete(reference) }
        }.exceptionOrNull()
        val lateError = runCatching { body.captured.apply(transaction) }.exceptionOrNull()

        assertTrue(error is RepositoryException.Timeout)
        assertTrue(lateError is RepositoryException.Timeout)
        verify(exactly = 0) { transaction.delete(any()) }
    }
}
