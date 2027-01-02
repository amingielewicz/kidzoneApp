package com.kidzone.data.repository

import com.google.android.gms.tasks.Tasks
import com.google.firebase.firestore.CollectionReference
import com.google.firebase.firestore.DocumentReference
import com.google.firebase.firestore.DocumentSnapshot
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.Query
import com.google.firebase.firestore.QuerySnapshot
import com.google.firebase.firestore.Transaction
import com.kidzone.data.remote.FirestoreCollections
import com.kidzone.testutil.runsTransactions
import com.kidzone.utils.OpResult
import com.kidzone.utils.RepositoryException
import io.mockk.every
import io.mockk.mockk
import io.mockk.slot
import io.mockk.verify
import kotlinx.coroutines.test.runTest
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test

class FirestoreUserReportRepositoryTest {

    private val firestore = mockk<FirebaseFirestore>()
    private val reports = mockk<CollectionReference>()
    private val previousReports = mockk<QuerySnapshot>()
    private val saved = slot<Map<String, Any>>()
    private lateinit var transaction: Transaction
    private lateinit var repository: FirestoreUserReportRepository

    @BeforeEach
    fun setUp() {
        val query = mockk<Query>()
        every { firestore.collection(FirestoreCollections.USER_REPORTS) } returns reports
        every { reports.whereEqualTo("reporterId", "me") } returns query
        every { query.whereEqualTo("reportedUserId", "other") } returns query
        every { query.get() } returns Tasks.forResult(previousReports)
        every { firestore.collection(FirestoreCollections.USERS) } returns mockk(relaxed = true)
        every { reports.document() } returns mockk<DocumentReference> { every { path } returns "user_reports/r1" }
        transaction = firestore.runsTransactions()
        every { transaction.set(any(), capture(saved)) } returns transaction
        repository = FirestoreUserReportRepository(firestore, mockk(relaxed = true))
    }

    private fun previousReportWithStatus(status: String) {
        val document = mockk<DocumentSnapshot>()
        every { document.getString("status") } returns status
        every { previousReports.documents } returns listOf(document)
    }

    @Test
    fun `saves a pending report with the fields allowed by the rules`() = runTest {
        every { previousReports.documents } returns emptyList()

        val result = repository.reportUser("other", "me", "SPAM", "komentarz")

        assertTrue(result is OpResult.Success)
        assertEquals(
            setOf("reportedUserId", "reporterId", "reason", "comment", "createdAtMillis", "status"),
            saved.captured.keys
        )
        assertEquals("other", saved.captured["reportedUserId"])
        assertEquals("pending", saved.captured["status"])
    }

    @Test
    fun `rejects a second report while the first one is pending`() = runTest {
        previousReportWithStatus("pending")

        val result = repository.reportUser("other", "me", "SPAM", "")

        assertTrue((result as OpResult.Failure).error is RepositoryException.AlreadyReported)
        verify(exactly = 0) { transaction.set(any(), any<Map<String, Any>>()) }
    }

    @Test
    fun `allows a new report after the previous one was handled`() = runTest {
        previousReportWithStatus("resolved")

        assertTrue(repository.reportUser("other", "me", "SPAM", "") is OpResult.Success)
    }

    @Test
    fun `rejects reporting yourself`() = runTest {
        assertTrue(repository.reportUser("me", "me", "SPAM", "") is OpResult.Failure)
        verify(exactly = 0) { transaction.set(any(), any<Map<String, Any>>()) }
    }
}
