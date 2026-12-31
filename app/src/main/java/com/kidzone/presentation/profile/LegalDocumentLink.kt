package com.kidzone.presentation.profile

import androidx.compose.runtime.Composable
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.res.stringResource
import com.kidzone.R
import com.kidzone.presentation.common.ModalTextButton
import timber.log.Timber

/** Otwiera w przeglądarce publiczną wersję dokumentu, którego skrót pokazuje dialog. */
@Suppress("FunctionNaming")
@Composable
internal fun LegalDocumentLink(url: String) {
    val uriHandler = LocalUriHandler.current

    ModalTextButton(
        text = stringResource(R.string.legal_full_version_link),
        onClick = {
            // openUri rzuca wyjątek, gdy na urządzeniu nie ma przeglądarki.
            runCatching { uriHandler.openUri(url) }
                .onFailure { Timber.w(it, "Cannot open legal document") }
        },
    )
}
