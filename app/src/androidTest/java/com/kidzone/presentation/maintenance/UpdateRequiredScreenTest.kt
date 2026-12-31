package com.kidzone.presentation.maintenance

import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.platform.UriHandler
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.platform.app.InstrumentationRegistry
import com.kidzone.R
import com.kidzone.utils.AppConfig
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test

class UpdateRequiredScreenTest {

    @get:Rule
    val composeRule = createComposeRule()

    private val context = InstrumentationRegistry.getInstrumentation().targetContext

    @Test
    fun button_opensPlayStorePage() {
        val opened = mutableListOf<String>()
        val uriHandler = object : UriHandler {
            override fun openUri(uri: String) {
                opened += uri
            }
        }
        composeRule.setContent {
            CompositionLocalProvider(LocalUriHandler provides uriHandler) {
                MaterialTheme { UpdateRequiredScreen() }
            }
        }

        composeRule.onNodeWithText(context.getString(R.string.update_required_title)).assertIsDisplayed()
        composeRule.onNodeWithText(context.getString(R.string.update_required_button)).performClick()

        assertEquals(listOf(AppConfig.PLAY_STORE_URL), opened)
    }
}
