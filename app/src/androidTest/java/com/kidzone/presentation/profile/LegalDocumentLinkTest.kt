package com.kidzone.presentation.profile

import android.app.Activity
import android.app.Instrumentation
import android.content.Intent
import android.content.IntentFilter
import android.net.Uri
import android.os.PatternMatcher
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.test.platform.app.InstrumentationRegistry
import com.kidzone.R
import com.kidzone.utils.AppConfig
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test

class LegalDocumentLinkTest {

    @get:Rule
    val composeRule = createComposeRule()

    private val instrumentation = InstrumentationRegistry.getInstrumentation()

    @Test
    fun termsDialog_opensPublicTerms() {
        assertFullVersionLinkOpens(AppConfig.TERMS_OF_SERVICE_URL) {
            TermsOfServiceDialog(onDismiss = {})
        }
    }

    @Test
    fun privacyDialog_opensPublicPrivacyPolicy() {
        assertFullVersionLinkOpens(AppConfig.PRIVACY_POLICY_URL) {
            PrivacyPolicyDialog(onDismiss = {})
        }
    }

    /** Dialog tworzy własny LocalUriHandler, więc przechwytujemy intencję zamiast go podmieniać. */
    private fun assertFullVersionLinkOpens(url: String, dialog: @Composable () -> Unit) {
        val uri = Uri.parse(url)
        val filter = IntentFilter(Intent.ACTION_VIEW).apply {
            addDataScheme(uri.scheme)
            addDataAuthority(uri.host, null)
            addDataPath(uri.path, PatternMatcher.PATTERN_LITERAL)
        }
        val monitor = instrumentation.addMonitor(
            filter,
            Instrumentation.ActivityResult(Activity.RESULT_CANCELED, null),
            true
        )
        try {
            composeRule.setContent { MaterialTheme { dialog() } }

            val label = instrumentation.targetContext.getString(R.string.legal_full_version_link)
            composeRule.onNodeWithText(label).performScrollTo().performClick()
            composeRule.waitForIdle()

            assertEquals(1, monitor.hits)
        } finally {
            instrumentation.removeMonitor(monitor)
        }
    }
}
