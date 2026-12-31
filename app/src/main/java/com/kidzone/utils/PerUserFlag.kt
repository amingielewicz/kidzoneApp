package com.kidzone.utils

import android.content.SharedPreferences

/**
 * Jednorazowa flaga UI (onboarding, intro) zapisana osobno dla każdego konta na urządzeniu.
 *
 * Starsze wersje trzymały jedną flagę wspólną dla urządzenia. Pierwsze zalogowane konto przejmuje ją,
 * dzięki czemu po aktualizacji obecny użytkownik nie ogląda onboardingu od nowa.
 */
fun SharedPreferences.isUserFlagSet(legacyKey: String, userId: String): Boolean {
    val userKey = userFlagKey(legacyKey, userId)
    if (userId.isNotBlank() && getBoolean(legacyKey, false)) {
        edit().putBoolean(userKey, true).remove(legacyKey).apply()
        return true
    }
    return getBoolean(userKey, false)
}

/** Zapisuje flagę dla konta [userId]. */
fun SharedPreferences.setUserFlag(legacyKey: String, userId: String) {
    edit().putBoolean(userFlagKey(legacyKey, userId), true).apply()
}

private fun userFlagKey(legacyKey: String, userId: String) = "${legacyKey}_$userId"
