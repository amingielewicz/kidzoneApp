package com.kidzone.presentation.maintenance

import androidx.compose.runtime.Composable
import androidx.compose.runtime.saveable.rememberSaveableStateHolder

/**
 * 🎯 Odpowiedzialności:
 * - Zastąpienie całej aplikacji ekranem blokady: zbyt stara wersja lub tryb serwisowy.
 *
 * 📥 Wejście:
 * - [maintenanceMessage] `null` poza trybem serwisowym.
 *
 * ✅ Gwarancje:
 * - [content] znika razem ze swoimi oknami dialogowymi, a po zdjęciu blokady wraca
 *   z zapisanym stanem (np. tym samym ekranem nawigacji).
 */
@Composable
@Suppress("FunctionNaming")
fun AppGate(
    isUpdateRequired: Boolean,
    maintenanceMessage: String?,
    content: @Composable () -> Unit
) {
    val stateHolder = rememberSaveableStateHolder()
    when {
        isUpdateRequired -> UpdateRequiredScreen()
        maintenanceMessage != null -> MaintenanceScreen(message = maintenanceMessage)
        else -> stateHolder.SaveableStateProvider("app", content)
    }
}
