package com.kidzone.presentation.common

import androidx.compose.material3.MaterialTheme
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.platform.app.InstrumentationRegistry
import com.kidzone.R
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test

class FullscreenPhotoViewerTest {

    @get:Rule
    val composeRule = createComposeRule()

    private val context = InstrumentationRegistry.getInstrumentation().targetContext

    @Test
    fun ownPhoto_isDeletedOnlyAfterConfirmation() {
        val deleted = mutableListOf<String>()
        composeRule.setContent {
            MaterialTheme {
                FullscreenPhotoViewer(
                    photoUrls = listOf("photo"),
                    onDismiss = {},
                    onDeletePhoto = { deleted += it },
                    canDeletePhoto = { true }
                )
            }
        }
        val deleteIcon = composeRule.onNodeWithContentDescription(context.getString(R.string.delete_photo))
        val title = composeRule.onNodeWithText(context.getString(R.string.delete_photo_title))

        deleteIcon.performClick()
        title.assertIsDisplayed()
        composeRule.onNodeWithText(context.getString(R.string.cancel)).performClick()
        title.assertDoesNotExist()
        assertEquals(emptyList<String>(), deleted)

        deleteIcon.performClick()
        composeRule.onNodeWithText(context.getString(R.string.delete)).performClick()
        assertEquals(listOf("photo"), deleted)
    }
}
