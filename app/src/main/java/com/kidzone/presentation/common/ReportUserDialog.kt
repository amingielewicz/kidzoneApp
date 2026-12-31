@file:Suppress("FunctionNaming")

package com.kidzone.presentation.common

import android.widget.Toast
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.hilt.navigation.compose.hiltViewModel
import com.kidzone.R
import com.kidzone.analytics.UserReportReason

/**
 * 🎯 Odpowiedzialności:
 * - Dialog zgłoszenia użytkownika i komunikat z wynikiem.
 *
 * Powinien być stale w kompozycji ekranu: wynik przychodzi już po zamknięciu dialogu,
 * gdy [user] jest `null`.
 */
@Composable
fun ReportUserDialog(
    user: ReportedUser?,
    onDismiss: () -> Unit,
    viewModel: ReportUserViewModel = hiltViewModel()
) {
    val context = LocalContext.current
    LaunchedEffect(viewModel, context) {
        viewModel.messages.collect { message ->
            Toast.makeText(context, message.asString(context), Toast.LENGTH_LONG).show()
        }
    }

    if (user == null) return

    val networkStatus by rememberNetworkStatus()
    KidZoneReportDialog(
        title = stringResource(R.string.report_user),
        reasons = listOf(
            UserReportReason.HARASSMENT.name to stringResource(R.string.report_reason_harassment),
            UserReportReason.SPAM.name to stringResource(R.string.report_reason_spam),
            UserReportReason.IMPERSONATION.name to stringResource(R.string.report_reason_impersonation),
            UserReportReason.INAPPROPRIATE_PROFILE.name to
                stringResource(R.string.report_reason_inappropriate_profile),
            UserReportReason.OTHER.name to stringResource(R.string.report_reason_other)
        ),
        onDismiss = onDismiss,
        onSubmit = { reason, comment ->
            viewModel.report(user.id, UserReportReason.valueOf(reason), comment)
            onDismiss()
        },
        isOffline = networkStatus == NetworkStatus.UNAVAILABLE,
        description = stringResource(
            R.string.report_user_context,
            user.name.ifBlank { stringResource(R.string.anonymous) }
        )
    )
}
