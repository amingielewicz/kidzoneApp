package com.kidzone.data.service

import android.content.Context
import com.google.firebase.analytics.FirebaseAnalytics
import com.google.firebase.perf.FirebasePerformance
import com.kidzone.domain.service.AnalyticsConsent
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import javax.inject.Inject
import javax.inject.Singleton

/**
 * 🎯 Odpowiedzialności:
 * - Pamiętanie decyzji o analityce i przekazywanie jej do Firebase Analytics i Performance.
 *
 * ✅ Gwarancje:
 * - Bez zapisanej zgody nie włącza zbierania danych.
 * - Cofnięcie zgody usuwa też identyfikator Analytics z urządzenia.
 */
@Singleton
class FirebaseAnalyticsConsent @Inject constructor(
    @ApplicationContext context: Context,
    private val analytics: FirebaseAnalytics,
    private val performance: FirebasePerformance
) : AnalyticsConsent {

    private val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    private val _granted = MutableStateFlow(
        if (prefs.contains(KEY_GRANTED)) prefs.getBoolean(KEY_GRANTED, false) else null
    )
    override val granted: StateFlow<Boolean?> = _granted.asStateFlow()

    override fun setGranted(granted: Boolean) {
        prefs.edit().putBoolean(KEY_GRANTED, granted).apply()
        // Firebase samo pamięta te ustawienia między uruchomieniami aplikacji.
        analytics.setAnalyticsCollectionEnabled(granted)
        performance.isPerformanceCollectionEnabled = granted
        if (!granted) analytics.resetAnalyticsData()
        _granted.value = granted
    }

    private companion object {
        const val PREFS_NAME = "analytics_consent"
        const val KEY_GRANTED = "granted"
    }
}
