package com.kidzone.data.remote

import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.FirebaseUser
import com.google.firebase.functions.FirebaseFunctions
import com.google.firebase.functions.FirebaseFunctionsException
import com.kidzone.logging.logFailure
import com.kidzone.utils.AuthException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withTimeoutOrNull
import timber.log.Timber
import java.util.Locale
import javax.inject.Inject

/**
 * 🎯 Odpowiedzialności:
 * - Wysyłka e-maili logowania w szacie kidZone przez funkcję `sendAuthEmail`.
 *
 * ✅ Gwarancje:
 * - Gdy funkcja zawiedzie lub nie odpowie na czas, wychodzi standardowy e-mail Firebase.
 *   To jego wyjątki trafiają do wywołującego, więc mapowanie błędów się nie zmienia.
 * - Wyczerpany limit kończy się [AuthException.TooManyAttempts], bo standardowy e-mail by go omijał.
 */
class AuthEmailSender @Inject constructor(
    private val firebaseAuth: FirebaseAuth,
    private val functions: FirebaseFunctions
) {
    suspend fun sendVerification(user: FirebaseUser) {
        if (!sendBranded("verify")) user.sendEmailVerification().await()
    }

    suspend fun sendPasswordReset(email: String) {
        if (!sendBranded("reset", email)) firebaseAuth.sendPasswordResetEmail(email).await()
    }

    suspend fun sendEmailChange(user: FirebaseUser, newEmail: String) {
        if (!sendBranded("change", newEmail)) user.verifyBeforeUpdateEmail(newEmail).await()
    }

    @Suppress("TooGenericExceptionCaught")
    private suspend fun sendBranded(type: String, email: String? = null): Boolean = try {
        val data = mapOf(
            "type" to type,
            "language" to if (Locale.getDefault().language == "pl") "pl" else "en",
            "email" to email
        )
        val sent = withTimeoutOrNull(TIMEOUT_MS) {
            functions.getHttpsCallable(FUNCTION_NAME).call(data).await()
            true
        } ?: false
        if (!sent) Timber.w("Branded auth email timed out: %s", type)
        sent
    } catch (e: CancellationException) {
        throw e
    } catch (e: Exception) {
        if ((e as? FirebaseFunctionsException)?.code == FirebaseFunctionsException.Code.RESOURCE_EXHAUSTED) {
            throw AuthException.TooManyAttempts
        }
        logFailure("sendAuthEmail", e)
        false
    }

    private companion object {
        const val FUNCTION_NAME = "sendAuthEmail"
        const val TIMEOUT_MS = 15_000L
    }
}
