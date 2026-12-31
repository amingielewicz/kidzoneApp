package com.kidzone.data.service

import android.content.Context
import android.content.SharedPreferences
import com.google.firebase.analytics.FirebaseAnalytics
import com.google.firebase.perf.FirebasePerformance
import io.mockk.every
import io.mockk.mockk
import io.mockk.verify
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Test

class FirebaseAnalyticsConsentTest {

    private val editor = mockk<SharedPreferences.Editor>(relaxed = true) {
        every { putBoolean(any(), any()) } returns this@mockk
    }
    private val prefs = mockk<SharedPreferences> {
        every { contains("granted") } returns false
        every { edit() } returns editor
    }
    private val context = mockk<Context> {
        every { getSharedPreferences(any(), any()) } returns prefs
    }
    private val analytics = mockk<FirebaseAnalytics>(relaxed = true)
    private val performance = mockk<FirebasePerformance>(relaxed = true)

    private fun consent() = FirebaseAnalyticsConsent(context, analytics, performance)

    @Test
    fun `nothing is enabled before the user answers`() {
        assertNull(consent().granted.value)
        verify(exactly = 0) { analytics.setAnalyticsCollectionEnabled(any()) }
        verify(exactly = 0) { performance.isPerformanceCollectionEnabled = any() }
    }

    @Test
    fun `consent enables both measurements and is remembered`() {
        val consent = consent()
        consent.setGranted(true)

        assertEquals(true, consent.granted.value)
        verify { editor.putBoolean("granted", true) }
        verify { analytics.setAnalyticsCollectionEnabled(true) }
        verify { performance.isPerformanceCollectionEnabled = true }
        verify(exactly = 0) { analytics.resetAnalyticsData() }
    }

    @Test
    fun `withdrawing consent stops both measurements and clears the identifier`() {
        val consent = consent()
        consent.setGranted(false)

        assertEquals(false, consent.granted.value)
        verify { analytics.setAnalyticsCollectionEnabled(false) }
        verify { performance.isPerformanceCollectionEnabled = false }
        verify { analytics.resetAnalyticsData() }
    }

    @Test
    fun `earlier answer is read after restart`() {
        every { prefs.contains("granted") } returns true
        every { prefs.getBoolean("granted", false) } returns true

        assertEquals(true, consent().granted.value)
    }
}
