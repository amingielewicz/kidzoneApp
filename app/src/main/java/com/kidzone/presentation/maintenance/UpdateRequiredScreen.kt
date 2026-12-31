package com.kidzone.presentation.maintenance

import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.Button
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.kidzone.R
import com.kidzone.utils.AppConfig
import timber.log.Timber

/**
 * 🎯 Odpowiedzialności:
 * - Zastąpienie aplikacji, gdy jej wersja jest starsza niż `min_version_code` z Remote Config.
 *
 * 📤 Wyjście:
 * - Otwarcie strony aplikacji w Sklepie Play.
 */
@Composable
@Suppress("FunctionNaming")
fun UpdateRequiredScreen() {
    val uriHandler = LocalUriHandler.current
    BlockingMessage(
        icon = Icons.Default.Refresh,
        title = stringResource(R.string.update_required_title),
        message = stringResource(R.string.update_required_message)
    ) {
        Spacer(modifier = Modifier.height(24.dp))
        Button(
            onClick = {
                runCatching { uriHandler.openUri(AppConfig.PLAY_STORE_URL) }
                    .onFailure { Timber.w(it, "Cannot open Play Store page") }
            }
        ) {
            Text(stringResource(R.string.update_required_button))
        }
    }
}
