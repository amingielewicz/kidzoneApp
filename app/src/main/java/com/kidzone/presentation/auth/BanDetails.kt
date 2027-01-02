package com.kidzone.presentation.auth

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.kidzone.R
import com.kidzone.utils.AppConfig

/**
 * Powód blokady i kontakt z administratorem. Zablokowana osoba jest wylogowana,
 * więc nie dotrze do formularza w Profilu.
 */
@Suppress("FunctionNaming")
@Composable
internal fun BanDetails(reason: String?, onMailAppMissing: () -> Unit) {
    val uriHandler = LocalUriHandler.current
    Column(modifier = Modifier.fillMaxWidth()) {
        if (reason != null) {
            Spacer(Modifier.height(8.dp))
            Text(
                text = reason,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.error,
                modifier = Modifier.padding(horizontal = 4.dp)
            )
        }
        Spacer(Modifier.height(8.dp))
        OutlinedButton(
            onClick = {
                // openUri rzuca wyjątek, gdy na urządzeniu nie ma aplikacji pocztowej.
                runCatching { uriHandler.openUri("mailto:${AppConfig.PRIVACY_CONTACT_EMAIL}") }
                    .onFailure { onMailAppMissing() }
            },
            modifier = Modifier.fillMaxWidth()
        ) {
            Text(stringResource(R.string.ban_contact))
        }
    }
}
