package com.kidzone.data.repository

import com.google.firebase.firestore.DocumentReference
import com.google.firebase.firestore.DocumentSnapshot
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.Transaction
import com.kidzone.R
import com.kidzone.utils.AppConfig
import com.kidzone.utils.RepositoryException
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withTimeoutOrNull
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Zapis potwierdzony przez serwer, bez kolejki offline.
 *
 * Zwykłe `set()`, `add()` i `delete()` Firestore odkłada bez sieci i wykonuje po jej powrocie, także wtedy,
 * gdy użytkownik dostał już komunikat o błędzie. Transakcja bez odczytu też czeka na sieć. Dlatego najpierw
 * czytamy [readFirst] z serwera, a po przekroczeniu czasu porzucamy zapis, zanim zostanie wysłany.
 *
 * @param readFirst dokument, który użytkownik może czytać według reguł; zwykle ten sam, który zapisujemy.
 * @throws RepositoryException.Timeout gdy serwer nie odpowie w [AppConfig.WRITE_TIMEOUT_MS]. Jeśli sieć zniknie
 * w trakcie wysyłania, zapis mógł mimo to dotrzeć, więc nowy dokument przy ponownej próbie musi mieć to samo id.
 */
internal suspend fun FirebaseFirestore.writeOnServer(
    readFirst: DocumentReference,
    write: (Transaction, DocumentSnapshot) -> Unit
) {
    val abandoned = AtomicBoolean(false)
    val saved = try {
        withTimeoutOrNull(AppConfig.WRITE_TIMEOUT_MS) {
            runTransaction { transaction ->
                val current = transaction.get(readFirst)
                if (abandoned.get()) throw RepositoryException.Timeout(R.string.error_timeout)
                write(transaction, current)
                true
            }.await()
        }
    } finally {
        // Po sukcesie bez znaczenia; po przekroczeniu czasu lub wyjściu z ekranu blokuje spóźniony zapis.
        abandoned.set(true)
    }
    if (saved == null) throw RepositoryException.Timeout(R.string.error_timeout)
}
