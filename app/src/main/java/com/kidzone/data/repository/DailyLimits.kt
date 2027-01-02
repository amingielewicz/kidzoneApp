package com.kidzone.data.repository

import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.firestore.DocumentReference
import com.google.firebase.firestore.DocumentSnapshot
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.Transaction
import com.kidzone.R
import com.kidzone.data.remote.FirestoreCollections
import com.kidzone.utils.AppConfig
import com.kidzone.utils.RepositoryException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withTimeoutOrNull
import timber.log.Timber
import javax.inject.Inject
import javax.inject.Singleton

/** Ile nowych rzeczy konto może dodać w ciągu doby. Te same liczby są w `firestore.rules` i tam są pilnowane. */
@Suppress("MagicNumber")
enum class DailyLimit(val kind: String, val max: Int) {
    PLACES("places", 10),
    REVIEWS("reviews", 30),
    REPORTS("reports", 20),
    CHANGES("changes", 20),
    PHOTOS("photos", 60),
    AVATARS("avatars", 10)
}

/**
 * 🎯 Odpowiedzialności:
 * - Dzienne liczniki konta w `daily_limits`. Reguły przyjmują nowy dokument tylko razem z podbitym licznikiem,
 *   a nowe zdjęcie tylko pod ścieżką wpisaną w liczniku, dlatego limitu nie da się ominąć poza aplikacją.
 *
 * ✅ Gwarancje:
 * - Administratorzy nie mają limitów (decyduje claim `admin`, tak jak w regułach).
 * - Wyczerpany limit to [RepositoryException.DailyLimitReached], a nie brak uprawnień.
 */
@Singleton
class DailyLimits @Inject constructor(
    private val firebaseAuth: FirebaseAuth,
    private val firestore: FirebaseFirestore
) {

    /** Licznik do użycia w transakcji, która dodaje dokument. */
    internal suspend fun counter(limit: DailyLimit): DailyCounter =
        DailyCounter(limit, reference(limit).takeUnless { isAdmin() })

    /** Wpisuje ścieżkę zdjęcia do licznika; bez tego Storage odrzuci plik. Wywołaj tuż przed wysłaniem. */
    suspend fun reserveUpload(limit: DailyLimit, storagePath: String) {
        if (isAdmin()) return
        val reference = reference(limit)
        firestore.writeOnServer(reference) { transaction, current ->
            DailyCounter(limit, reference).count(transaction, storagePath, current)
        }
    }

    private fun reference(limit: DailyLimit): DocumentReference {
        val uid = firebaseAuth.currentUser?.uid ?: error("No signed-in user")
        return firestore.collection(FirestoreCollections.DAILY_LIMITS).document("${uid}_${limit.kind}")
    }

    /** Gdy nie da się tego ustalić, liczymy jak zwykłemu użytkownikowi; brak sieci zgłosi i tak sam zapis. */
    @Suppress("TooGenericExceptionCaught")
    private suspend fun isAdmin(): Boolean = try {
        withTimeoutOrNull(AppConfig.WRITE_TIMEOUT_MS) {
            firebaseAuth.currentUser?.getIdToken(false)?.await()?.claims?.get("admin") == true
        } ?: false
    } catch (e: CancellationException) {
        throw e
    } catch (e: Exception) {
        Timber.d(e, "Could not read the admin claim")
        false
    }
}

/** @property reference licznik konta albo `null`, gdy limit nie obowiązuje. */
internal class DailyCounter(private val limit: DailyLimit, private val reference: DocumentReference?) {

    /**
     * Dolicza nowy dokument lub plik. Licznik trzeba wywołać przed innymi zapisami transakcji, bo ją odczytuje.
     *
     * @param path `kolekcja/id` nowego dokumentu albo ścieżka pliku w Storage.
     */
    fun count(
        transaction: Transaction,
        path: String,
        current: DocumentSnapshot? = null,
        now: Long = System.currentTimeMillis()
    ) {
        if (reference == null) return
        val counter = current ?: transaction.get(reference)
        val windowStart = counter.takeIf { it.exists() }
            ?.getTimestamp("windowStartAt")
            ?.takeIf { now - it.toDate().time < DAY_MS }
        val used = if (windowStart == null) 0L else counter.getLong("count") ?: 0L
        if (used >= limit.max) throw RepositoryException.DailyLimitReached(R.string.error_daily_limit)
        transaction.set(
            reference,
            mapOf(
                "kind" to limit.kind,
                "count" to used + 1,
                "windowStartAt" to (windowStart ?: FieldValue.serverTimestamp()),
                "lastAt" to FieldValue.serverTimestamp(),
                "lastPath" to path
            )
        )
    }

    private companion object {
        const val DAY_MS = 24 * 60 * 60 * 1000L
    }
}
