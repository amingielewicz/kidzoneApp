package com.kidzone.presentation.auth

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.platform.UriHandler
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.platform.app.InstrumentationRegistry
import com.kidzone.R
import com.kidzone.ui.theme.KidZoneTheme
import com.kidzone.utils.AppConfig
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test

class BanDetailsTest {

    @get:Rule
    val composeRule = createComposeRule()

    private val contact = InstrumentationRegistry.getInstrumentation().targetContext.getString(R.string.ban_contact)
    private var missing = 0

    private fun show(openUri: (String) -> Unit) {
        val handler = object : UriHandler {
            override fun openUri(uri: String) = openUri(uri)
        }
        composeRule.setContent {
            CompositionLocalProvider(LocalUriHandler provides handler) {
                KidZoneTheme { BanDetails(reason = "Spam w opiniach", onMailAppMissing = { missing++ }) }
            }
        }
    }

    @Test
    fun contactButton_opensMailApp() {
        val opened = mutableListOf<String>()
        show { opened += it }

        composeRule.onNodeWithText("Spam w opiniach").assertIsDisplayed()
        composeRule.onNodeWithText(contact).performClick()

        assertEquals(listOf("mailto:${AppConfig.PRIVACY_CONTACT_EMAIL}"), opened)
        assertEquals(0, missing)
    }

    @Test
    fun contactButton_reportsMissingMailApp() {
        show { throw IllegalArgumentException("no mail app") }

        composeRule.onNodeWithText(contact).performClick()

        assertEquals(1, missing)
    }
}
