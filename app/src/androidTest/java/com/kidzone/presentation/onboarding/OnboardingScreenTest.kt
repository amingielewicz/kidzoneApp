package com.kidzone.presentation.onboarding

import androidx.compose.material3.MaterialTheme
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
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
}
