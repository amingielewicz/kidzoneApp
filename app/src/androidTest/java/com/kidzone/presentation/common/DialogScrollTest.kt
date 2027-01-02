package com.kidzone.presentation.common

import androidx.compose.runtime.Composable
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performScrollTo
import androidx.test.platform.app.InstrumentationRegistry
import com.kidzone.R
import com.kidzone.presentation.profile.ChangeEmailDialog
import com.kidzone.presentation.profile.ChangePasswordDialog
import com.kidzone.presentation.profile.DeleteAccountDialog
import com.kidzone.ui.theme.KidZoneTheme
import org.junit.Rule
import org.junit.Test

/**
 * Przy dużej czcionce treść okna musi się przewijać (`performScrollTo` bez tego rzuca wyjątek),
 * a przycisk wysłania pozostaje widoczny.
 */
class DialogScrollTest {

    @get:Rule
    val composeRule = createComposeRule()

    private val context = InstrumentationRegistry.getInstrumentation().targetContext

    private fun assertScrolls(lastContent: String, button: String, dialog: @Composable () -> Unit) {
        composeRule.setContent { KidZoneTheme { dialog() } }

        composeRule.onNodeWithText(lastContent, substring = true).performScrollTo().assertIsDisplayed()
        composeRule.onNode(hasText(button) and hasClickAction()).assertIsDisplayed()
    }

    @Test
    fun reportDialog() = assertScrolls(
        lastContent = context.getString(R.string.report_comment_label),
        button = context.getString(R.string.report_submit)
    ) {
        KidZoneReportDialog(
            title = "Zgłoś",
            reasons = List(8) { "reason$it" to "Powód $it" },
            onDismiss = {},
            onSubmit = { _, _ -> },
            isOffline = false
        )
    }

    @Test
    fun deleteAccountDialog() = assertScrolls(
        lastContent = context.getString(R.string.current_password),
        button = context.getString(R.string.delete_account)
    ) {
        DeleteAccountDialog(
            placesCount = 1,
            reviewsCount = 1,
            isInProgress = false,
            isOffline = false,
            errorMessage = null,
            onDismiss = {}
        )
    }

    @Test
    fun changePasswordDialog() = assertScrolls(
        lastContent = context.getString(R.string.repeat_new_password),
        button = context.getString(R.string.change_password_action)
    ) {
        ChangePasswordDialog(isInProgress = false, errorMessage = null, onDismiss = {}, onConfirm = { _, _ -> })
    }

    @Test
    fun changeEmailDialog() = assertScrolls(
        lastContent = context.getString(R.string.current_password),
        button = context.getString(R.string.change_email)
    ) {
        ChangeEmailDialog(
            currentEmail = "test@example.com",
            isInProgress = false,
            errorMessage = null,
            onDismiss = {},
            onConfirm = { _, _ -> }
        )
    }
}
