package com.kidzone.data.repository

import com.google.firebase.firestore.DocumentReference
import com.google.firebase.firestore.DocumentSnapshot
import com.google.firebase.firestore.FirebaseFirestore
import com.kidzone.testutil.runsTransactions
import com.kidzone.utils.OpResult
import io.mockk.every
import io.mockk.mockk
import io.mockk.slot
import io.mockk.verify
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.test.runTest
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class FirebaseAuthRepositoryBadgesTest {

    private val userDoc = mockk<DocumentReference>()
    private val firestore = mockk<FirebaseFirestore> {
        every { collection("users").document("me") } returns userDoc
    }
    private val repository = FirebaseAuthRepository(
        firebaseAuth = mockk(relaxed = true) { every { currentUser } returns mockk { every { uid } returns "me" } },
        firestore = firestore,
        firebaseStorage = mockk(),
        database = mockk(),
        authEmailSender = mockk(),
        loginAttemptLimiter = mockk(),
        imageCompressor = mockk(),
        dailyLimits = mockk(relaxed = true),
        analytics = mockk(relaxed = true),
        appContext = mockk(),
        externalScope = CoroutineScope(Job())
    )

    @Test
    fun `badge date is stored inside the map and the first date is kept`() = runTest {
        val transaction = firestore.runsTransactions()
        val snapshot = mockk<DocumentSnapshot>()
        every { snapshot.get("badgeEarnedAt") } returns mapOf("PLACE_TOP3" to 1L)
        every { transaction.get(userDoc) } returns snapshot
        val updates = slot<Map<String, Any>>()
        every { transaction.update(userDoc, capture(updates)) } returns transaction

        val result = repository.recordBadgesEarned(listOf("PLACE_TOP3", "LEADER_GOLD"))

        assertTrue(result is OpResult.Success)
        assertEquals(setOf("badgeEarnedAt.LEADER_GOLD"), updates.captured.keys)
        verify(exactly = 0) { transaction.set(any(), any()) }
    }
}
