package com.kidzone.presentation.common

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertHeightIsAtLeast
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsNotSelected
import androidx.compose.ui.test.assertIsOff
import androidx.compose.ui.test.assertIsOn
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.assertWidthIsAtLeast
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.unit.dp
import androidx.test.platform.app.InstrumentationRegistry
import com.kidzone.R
import com.kidzone.domain.model.Amenity
import com.kidzone.presentation.place.details.AddReviewSheet
import com.kidzone.presentation.place.details.StarRatingInput
import com.kidzone.ui.theme.KidZoneTheme
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test

/** Czytnik ekranu musi wiedzieć, co jest zaznaczone; sam kolor mu tego nie powie. */
class SelectionSemanticsTest {

    @get:Rule
    val composeRule = createComposeRule()

    private val context = InstrumentationRegistry.getInstrumentation().targetContext

    @Test
    fun amenityReportsWhetherItIsChecked() {
        val amenity = Amenity.entries.first()
        var selected by mutableStateOf(false)
        composeRule.setContent {
            KidZoneTheme { AmenityChip(amenity = amenity, selected = selected, onClick = { selected = !selected }) }
        }
        val chip = composeRule.onNodeWithText(context.getString(amenity.labelRes))

        chip.assertIsOff().performClick()
        chip.assertIsOn()
    }

    @Test
    fun starsReportTheChosenRatingAndAreEasyToTap() {
        var rating by mutableIntStateOf(0)
        composeRule.setContent { KidZoneTheme { StarRatingInput(rating = rating, onChange = { rating = it }) } }
        val fourth = composeRule.onNodeWithContentDescription(context.getString(R.string.rate_star_label, 4))

        fourth.assertWidthIsAtLeast(48.dp).assertHeightIsAtLeast(48.dp).assertIsNotSelected().performClick()

        fourth.assertIsSelected()
        composeRule.onNodeWithContentDescription(context.getString(R.string.rate_star_label, 3)).assertIsNotSelected()
    }

    @Test
    fun reviewFormScrollsToTheSubmitButton() {
        composeRule.setContent {
            KidZoneTheme {
                AddReviewSheet(
                    placeName = "Plac",
                    isSubmitting = false,
                    errorMessage = null,
                    onDismiss = {},
                    onSubmit = { _, _, _, _ -> }
                )
            }
        }

        composeRule.onNodeWithText(context.getString(R.string.publish_review)).performScrollTo().assertIsDisplayed()
    }

    @Test
    fun reportReasonIsSelectedByTappingItsText() {
        var sent = ""
        composeRule.setContent {
            KidZoneTheme {
                KidZoneReportDialog(
                    title = "T",
                    reasons = listOf("a" to "Powód A", "b" to "Powód B"),
                    onDismiss = {},
                    onSubmit = { reason, _ -> sent = reason },
                    isOffline = false
                )
            }
        }

        composeRule.onNodeWithText("Powód A").assertIsSelected()
        composeRule.onNodeWithText("Powód B").performClick().assertIsSelected()
        composeRule.onNodeWithText(context.getString(R.string.report_submit)).performClick()

        assertEquals("b", sent)
    }
}
