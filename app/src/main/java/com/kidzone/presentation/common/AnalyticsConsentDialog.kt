package com.kidzone.presentation.common

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Insights
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.DialogProperties
import com.kidzone.R

/**
 * Jednorazowe pytanie o zgodę na analitykę. Obie odpowiedzi wyglądają tak samo,
 * żeby odmowa była równie łatwa jak zgoda.
 */
@Suppress("FunctionNaming")
@Composable
fun AnalyticsConsentDialog(onAnswer: (granted: Boolean) -> Unit) {
    AlertDialog(
        onDismissRequest = { /* Czekamy na wybór jednej z odpowiedzi */ },
        properties = DialogProperties(dismissOnBackPress = false, dismissOnClickOutside = false),
        icon = {
            Icon(
                imageVector = Icons.Filled.Insights,
                contentDescription = null,
                tint = MaterialTheme.colorScheme.primary
            )
        },
        title = {
            Text(
                text = stringResource(R.string.analytics_consent_title),
                textAlign = TextAlign.Center,
                modifier = Modifier.fillMaxWidth()
            )
        },
        text = {
            Text(
                text = stringResource(R.string.analytics_consent_message),
                style = MaterialTheme.typography.bodyMedium,
                modifier = Modifier.verticalScroll(rememberScrollState())
            )
        },
        confirmButton = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(onClick = { onAnswer(true) }, modifier = Modifier.fillMaxWidth()) {
                    Text(stringResource(R.string.analytics_consent_accept))
                }
                OutlinedButton(onClick = { onAnswer(false) }, modifier = Modifier.fillMaxWidth()) {
                    Text(stringResource(R.string.analytics_consent_decline))
                }
            }
        }
    )
}
