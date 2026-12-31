package com.kidzone.data.local

import android.content.Context
import com.kidzone.utils.AuthException
import dagger.hilt.android.qualifiers.ApplicationContext
import java.security.MessageDigest
import java.util.Locale
import javax.inject.Inject

/**
 * 🎯 Odpowiedzialności:
 * - Pilnuje na tym urządzeniu limitu 5 błędnych haseł w ciągu 15 minut dla jednego adresu e-mail.
 *
 * 🚫 Poza zakresem:
 * - Ochrona przed atakiem z pominięciem aplikacji. Za nią odpowiada blokada prób w Firebase Auth.
 *   Licznik na serwerze pozwalałby każdemu zablokować logowanie na cudze konto.
 *
 * ✅ Gwarancje:
 * - Adres jest zapisywany wyłącznie jako skrót.
 */
class LoginAttemptLimiter @Inject constructor(@ApplicationContext context: Context) {

    private val prefs by lazy { context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE) }

    /** Rzuca [AuthException.TooManyLoginAttempts], gdy limit dla [email] jest wyczerpany. */
    fun check(email: String, now: Long = System.currentTimeMillis()) {
        if (recentFailures(email, now).size >= MAX_FAILURES) throw AuthException.TooManyLoginAttempts
    }

    fun recordFailure(email: String, now: Long = System.currentTimeMillis()) {
        val failures = recentFailures(email, now) + now
        prefs.edit().putString(key(email), failures.joinToString(",")).apply()
    }

    /** Zeruje licznik po udanym logowaniu lub wysłaniu resetu hasła. */
    fun clear(email: String) {
        prefs.edit().remove(key(email)).apply()
    }

    private fun recentFailures(email: String, now: Long): List<Long> =
        prefs.getString(key(email), null).orEmpty()
            .split(",")
            .mapNotNull { it.toLongOrNull() }
            .filter { now - it in 0 until WINDOW_MS }

    private fun key(email: String): String =
        MessageDigest.getInstance("SHA-256")
            .digest(email.trim().lowercase(Locale.ROOT).toByteArray())
            .joinToString("") { "%02x".format(Locale.ROOT, it) }

    private companion object {
        const val PREFS_NAME = "login_attempts"
        const val MAX_FAILURES = 5
        const val WINDOW_MS = 15 * 60 * 1000L
    }
}
