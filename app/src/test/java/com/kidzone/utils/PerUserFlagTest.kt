package com.kidzone.utils

import android.content.SharedPreferences
import io.mockk.every
import io.mockk.mockk
import io.mockk.verify
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class PerUserFlagTest {

    private val editor = mockk<SharedPreferences.Editor>(relaxed = true) {
        every { putBoolean(any(), any()) } returns this@mockk
        every { remove(any()) } returns this@mockk
    }
    private val prefs = mockk<SharedPreferences> {
        every { edit() } returns editor
        every { getBoolean(any(), false) } returns false
    }

    @Test
    fun `flag is kept separately for each user`() {
        every { prefs.getBoolean("intro_a", false) } returns true

        assertTrue(prefs.isUserFlagSet("intro", "a"))
        assertFalse(prefs.isUserFlagSet("intro", "b"))
    }

    @Test
    fun `first user takes over the flag saved by older version`() {
        every { prefs.getBoolean("intro", false) } returns true

        assertTrue(prefs.isUserFlagSet("intro", "a"))
        verify { editor.putBoolean("intro_a", true) }
        verify { editor.remove("intro") }
    }
}
