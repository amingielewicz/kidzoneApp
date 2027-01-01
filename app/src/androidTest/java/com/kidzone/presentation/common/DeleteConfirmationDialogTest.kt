package com.kidzone.presentation.common

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.test.platform.app.InstrumentationRegistry
import com.kidzone.R
import com.kidzone.ui.theme.KidZoneTheme
import org.junit.Rule
import org.junit.Test

class DeleteConfirmationDialogTest {

    @get:Rule
    val composeRule = createComposeRule()

    private val context = InstrumentationRegistry.getInstrumentation().targetContext

    @Test
    fun deletingIsBlockedWithoutInternet() {
        var offline by mutableStateOf(true)
        composeRule.setContent {
            KidZoneTheme {
                DeleteConfirmationDialog(title = "T", message = "M", onConfirm = {}, onDismiss = {}, isOffline = offline)
            }
        }
        val delete = composeRule.onNodeWithText(context.getString(R.string.delete))
        val hint = composeRule.onNodeWithText(context.getString(R.string.delete_offline_hint))

        delete.assertIsNotEnabled()
        hint.assertIsDisplayed()

        offline = false
        delete.assertIsEnabled()
        hint.assertDoesNotExist()
    }
}
