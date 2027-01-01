package com.kidzone.presentation.onboarding

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.height
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import androidx.test.platform.app.InstrumentationRegistry
import com.kidzone.R
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test

class OnboardingScreenTest {

    @get:Rule
    val composeRule = createComposeRule()

    private val context = InstrumentationRegistry.getInstrumentation().targetContext

    @Test
    fun startButton_isAtTheSameHeightAsNextButton() {
        composeRule.setContent { MaterialTheme { OnboardingScreen(onComplete = {}) } }
        val next = composeRule.onNodeWithText(context.getString(R.string.onboarding_button_next))
        val nextBounds = next.getUnclippedBoundsInRoot()

        repeat(3) {
            next.performClick()
            composeRule.waitForIdle()
        }

        val startBounds = composeRule
            .onNodeWithText(context.getString(R.string.onboarding_button_start))
            .getUnclippedBoundsInRoot()
        assertEquals(nextBounds.top, startBounds.top)
        composeRule.onNodeWithText(context.getString(R.string.onboarding_button_skip)).assertDoesNotExist()
    }

    @Test
    fun descriptionStaysAboveTheButtonsWithLargeFont() {
        composeRule.setContent {
            val density = LocalDensity.current
            CompositionLocalProvider(LocalDensity provides Density(density.density, fontScale = 2f)) {
                MaterialTheme { Box(Modifier.height(480.dp)) { OnboardingScreen(onComplete = {}) } }
            }
        }
        val description = composeRule.onNodeWithText(context.getString(R.string.onboarding_desc_1))

        description.performScrollTo().assertIsDisplayed()
        composeRule.onNodeWithText(context.getString(R.string.onboarding_button_next)).assertIsDisplayed()
    }
}
