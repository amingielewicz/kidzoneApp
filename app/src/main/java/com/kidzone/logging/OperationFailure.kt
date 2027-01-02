package com.kidzone.logging

import com.google.firebase.FirebaseNetworkException
import com.google.firebase.FirebaseTooManyRequestsException
import com.google.firebase.auth.FirebaseAuthException
import com.google.firebase.firestore.FirebaseFirestoreException
import com.google.firebase.functions.FirebaseFunctionsException
import com.google.firebase.storage.StorageException
import com.kidzone.utils.AuthException
import com.kidzone.utils.RepositoryException
import kotlinx.coroutines.CancellationException
import timber.log.Timber
import java.io.IOException
import java.util.concurrent.TimeoutException

/**
 * Błąd operacji w postaci, którą wolno wysłać do Crashlytics: nazwa operacji, kod i miejsce w kodzie.
 *
 * Nie ma komunikatu ani przyczyny oryginału, bo bywają w nich e-maile, ścieżki dokumentów i adresy zdjęć.
 */
class OperationFailure internal constructor(operation: String, code: String, original: Throwable) :
    Exception("$operation: $code") {

    init {
        // Crashlytics grupuje po stosie, a ten z Firebase bywa taki sam dla różnych operacji.
        val label = StackTraceElement("com.kidzone.failed.$operation", code, null, -1)
        stackTrace = arrayOf(label) + original.stackTrace
    }
}

/**
 * Odnotowuje nieudaną operację. Nieoczekiwany błąd trafia w release do Crashlytics jako non-fatal
 * (przez [CrashlyticsTree]), a zwykłe sytuacje, np. brak sieci, złe hasło lub wyczerpany limit, tylko do Logcata.
 *
 * @param operation stała nazwa operacji, bez danych użytkownika.
 */
fun logFailure(operation: String, error: Throwable) {
    val cause = (error as? AuthException.Network)?.networkCause ?: error
    when {
        cause is CancellationException -> Unit
        cause.isExpected() -> Timber.i("%s: %s", operation, cause.code())
        else -> Timber.e(OperationFailure(operation, cause.code(), cause), "Operation failed")
    }
}

/** Jak [logFailure], ale dla kodu, który przekazuje błąd dalej. */
@Suppress("TooGenericExceptionCaught")
internal inline fun <T> loggingFailure(operation: String, block: () -> T): T = try {
    block()
} catch (e: Exception) {
    logFailure(operation, e)
    throw e
}

private fun Throwable.isExpected(): Boolean = generateSequence(this) { it.cause }.any { error ->
    when (error) {
        is AuthException, is RepositoryException,
        is FirebaseNetworkException, is FirebaseTooManyRequestsException,
        is IOException, is TimeoutException -> true
        is FirebaseFirestoreException -> error.code in TEMPORARY_FIRESTORE_CODES
        is FirebaseFunctionsException -> error.code in TEMPORARY_FUNCTIONS_CODES
        is StorageException -> error.errorCode in EXPECTED_STORAGE_CODES
        else -> false
    }
}

private fun Throwable.code(): String = when (this) {
    is FirebaseFirestoreException -> "FIRESTORE_${code.name}"
    is FirebaseFunctionsException -> "FUNCTIONS_${code.name}"
    is StorageException -> "STORAGE_$errorCode"
    is FirebaseAuthException -> errorCode
    else -> javaClass.name
}

private val TEMPORARY_FIRESTORE_CODES = setOf(
    FirebaseFirestoreException.Code.UNAVAILABLE,
    FirebaseFirestoreException.Code.DEADLINE_EXCEEDED,
    FirebaseFirestoreException.Code.ABORTED,
    FirebaseFirestoreException.Code.CANCELLED
)

private val TEMPORARY_FUNCTIONS_CODES = setOf(
    FirebaseFunctionsException.Code.UNAVAILABLE,
    FirebaseFunctionsException.Code.DEADLINE_EXCEEDED,
    FirebaseFunctionsException.Code.CANCELLED
)

/** Brak pliku to skutek wcześniejszego usunięcia, a nie awaria. */
private val EXPECTED_STORAGE_CODES = setOf(
    StorageException.ERROR_CANCELED,
    StorageException.ERROR_RETRY_LIMIT_EXCEEDED,
    StorageException.ERROR_OBJECT_NOT_FOUND
)
