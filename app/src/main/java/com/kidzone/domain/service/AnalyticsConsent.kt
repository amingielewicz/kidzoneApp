package com.kidzone.domain.service

import kotlinx.coroutines.flow.StateFlow

/**
 * Zgoda na analitykę użycia i pomiar wydajności, wspólna dla wszystkich kont na urządzeniu.
 *
 * Bez zgody nic nie jest zbierane: oba pomiary są domyślnie wyłączone w manifeście.
 * Raporty o awariach nie zależą od tej zgody.
 */
interface AnalyticsConsent {

    /** `true` – zgoda, `false` – odmowa, `null` – użytkownik jeszcze nie odpowiedział. */
    val granted: StateFlow<Boolean?>

    /** Zapisuje decyzję i od razu włącza albo wyłącza zbieranie danych. */
    fun setGranted(granted: Boolean)
}
