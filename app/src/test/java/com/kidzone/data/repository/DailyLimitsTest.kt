package com.kidzone.data.repository

import com.google.android.gms.tasks.Tasks
import com.google.firebase.Timestamp
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.firestore.DocumentReference
import com.google.firebase.firestore.DocumentSnapshot
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.Transaction
import com.kidzone.R
import com.kidzone.utils.RepositoryException
import io.mockk.every
import io.mockk.mockk
import io.mockk.slot
import io.mockk.verify
import kotlinx.coroutines.test.runTest
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNotEquals
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import java.io.File
import java.util.Date

/** Licznik musi pasować do reguł, bo inaczej serwer odrzuci każdy nowy dokument. */
class DailyLimitsTest {

    private val reference = mockk<DocumentReference>()
    private val saved = slot<Map<String, Any>>()
    private val transaction = mockk<Transaction> {
        every { set(reference, capture(saved)) } returns this@mockk
    }

    private fun counterDocument(count: Long?, startedAtMillis: Long = NOW) {
        every { transaction.get(reference) } returns mockk<DocumentSnapshot> {
            every { exists() } returns (count != null)
            every { getLong("count") } returns count
            every { getTimestamp("windowStartAt") } returns Timestamp(Date(startedAtMillis))
        }
    }

    private fun count() = DailyCounter(DailyLimit.PLACES, reference).count(transaction, "places/p1", now = NOW)

    @Test
    fun `first document of the day starts the counter`() {
        counterDocument(count = null)

        count()

        assertEquals(setOf("kind", "count", "windowStartAt", "lastAt", "lastPath"), saved.captured.keys)
        assertEquals(1L, saved.captured["count"])
        assertEquals("places", saved.captured["kind"])
        assertEquals("places/p1", saved.captured["lastPath"])
    }

    @Test
    fun `last allowed document keeps the start of the day`() {
        counterDocument(count = 9, startedAtMillis = NOW - DAY_MS + 1)

        count()

        assertEquals(10L, saved.captured["count"])
        assertEquals(Timestamp(Date(NOW - DAY_MS + 1)), saved.captured["windowStartAt"])
    }

    @Test
    fun `document over the limit is refused with a clear message`() {
        counterDocument(count = 10)

        val error = assertThrows<RepositoryException.DailyLimitReached> { count() }

        assertEquals(R.string.error_daily_limit, error.messageRes)
        verify(exactly = 0) { transaction.set(any(), any<Map<String, Any>>()) }
    }

    @Test
    fun `counter starts again after 24 hours`() {
        counterDocument(count = 10, startedAtMillis = NOW - DAY_MS)

        count()

        assertEquals(1L, saved.captured["count"])
        assertNotEquals(Timestamp(Date(NOW - DAY_MS)), saved.captured["windowStartAt"])
    }

    @Test
    fun `administrator is not counted`() = runTest {
        val auth = mockk<FirebaseAuth> {
            every { currentUser } returns mockk {
                every { uid } returns "admin"
                every { getIdToken(false) } returns Tasks.forResult(
                    mockk { every { claims } returns mapOf("admin" to true) }
                )
            }
        }
        val firestore = mockk<FirebaseFirestore> {
            every { collection("daily_limits").document("admin_places") } returns reference
        }

        DailyLimits(auth, firestore).counter(DailyLimit.PLACES).count(transaction, "places/p1")

        verify(exactly = 0) { transaction.get(any()) }
    }

    @Test
    fun `limits are the same as in the rules`() {
        val rules = generateSequence(File("").absoluteFile) { it.parentFile }
            .map { File(it, "firestore.rules") }.first { it.exists() }.readText()

        val expected = DailyLimit.entries.joinToString(", ", "{", "}") { "'${it.kind}': ${it.max}" }

        assertEquals(true, expected in rules, expected)
    }

    private companion object {
        const val NOW = 1_800_000_000_000L
        const val DAY_MS = 24 * 60 * 60 * 1000L
    }
}
