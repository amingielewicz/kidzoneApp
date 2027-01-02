package com.kidzone.utils

import com.kidzone.BuildConfig

/**
 * Stałe konfiguracyjne aplikacji – placeholder-y, które właściciel projektu
 * powinien zaktualizować przed publikacją w Google Play.
 *
 * Trzymamy je w jednym pliku zamiast w `strings.xml`, bo:
 *  - są używane głównie z Kotlina (PrivacyPolicyDialog, ewentualne mailto: intent),
 *  - nie wymagają tłumaczenia (e-mail i nazwa administratora są takie same w
 *    każdym lokale),
 *  - łatwiej je odróżnić od stringów lokalizowanych przy zmianach,
 *  - kompilator znajdzie literówkę w referencji od razu (vs runtime miss
 *    w R.string).
 *
 * Gdyby kiedyś trafiły do Remote Config / BuildConfig – ten plik staje się
 * fallbackiem; wystarczy zmienić wartości na `BuildConfig.PRIVACY_CONTACT_EMAIL`
 * i podpiąć Gradle.
 */
object AppConfig {

    // ========== Networking & Timeouts ==========

    /**
     * Maksymalny czas oczekiwania na zapis do Firestore (w ms).
     *
     * Bez timeoutu Firebase retryuje w nieskończoność przy problemach
     * z Google Play Services. Po tym czasie zwracamy TimeoutException,
     * żeby UI mogło pokazać sensowny komunikat zamiast wieczystego spinnera.
     */
    const val WRITE_TIMEOUT_MS: Long = 30_000L

    /**
     * Domyślny komunikat po przekroczeniu timeout Firestore.
     */
    const val TIMEOUT_MESSAGE: String =
        "Zapis trwa zbyt długo. Sprawdź połączenie z internetem."

    // ========== Profile limits ==========

    /** Najdłuższa nazwa użytkownika, imię i nazwisko; tej samej długości pilnują `firestore.rules`. */
    const val USER_NAME_MAX_LENGTH: Int = 50

    // ========== Review limits ==========

    /**
     * Maksymalna długość komentarza w opinii.
     *
     * Egzekwowana w UI (AddReviewSheet counter) i warstwie data
     * (FirestoreReviewRepository). Zsynchronizowana z Remote Config
     * default `max_review_length`.
     */
    const val REVIEW_COMMENT_MAX_LENGTH: Int = 500

    // ========== Admin & Privacy ==========

    /**
     * Pełna nazwa administratora danych osobowych w rozumieniu RODO.
     * Ładowana z local.properties via BuildConfig.
     */
    val ADMINISTRATOR_NAME: String = "${BuildConfig.ADMIN_NAME} (kidZone)"

    /**
     * E-mail kontaktowy do spraw RODO i wsparcia użytkownika.
     *
     * Powinien być czytany regularnie – Google Play wymaga, by user mógł
     * tym kanałem zażądać usunięcia konta nawet gdyby in-app delete
     * przestał działać.
     */
    const val PRIVACY_CONTACT_EMAIL: String = "bonoboczemunie@gmail.com"

    /** Publiczna polityka prywatności; ten sam adres jest podany w Google Play Console. */
    const val PRIVACY_POLICY_URL: String = "https://playground-705e7162.web.app/privacy-policy"

    /** Strona aplikacji w Sklepie Play. */
    const val PLAY_STORE_URL: String = "https://play.google.com/store/apps/details?id=com.kidzone"

    /** Publiczny regulamin. */
    const val TERMS_OF_SERVICE_URL: String = "https://playground-705e7162.web.app/terms-of-service"

    /**
     * Data wejścia w życie aktualnej wersji polityki prywatności.
     *
     * Format `dd.MM.yyyy` (czytelny dla polskiego usera). Ręcznie aktualizuj
     * przy każdej istotnej zmianie tekstu w [com.kidzone.presentation.profile.PrivacyPolicyDialog].
     */
    const val PRIVACY_POLICY_EFFECTIVE_DATE: String = "01.01.2027"

    /**
     * Domyślny czas oczekiwania dla subskrypcji Flow (StateFlow).
     * Zapobiega restartom strumienia przy szybkich zmianach konfiguracji (np. obrót ekranu).
     */
    const val FLOW_SUBSCRIPTION_TIMEOUT_MS: Long = 5_000L
}

/**
 * Pomocnik eliminujący powtarzalny kod (boilerplate) obsługi timeoutów i opakowywania błędów
 * dla operacji zapisu w Firestore.
 *
 * Użycie:
 * ```kotlin
 * withFirestoreTimeout {
 *     placesCollection().document(id).set(dto).await()
 * }
 * ```
 *
 * Zwraca [OpResult.Success] z [Unit], jeśli [block] zakończy się w czasie
 * [AppConfig.WRITE_TIMEOUT_MS], lub [OpResult.Failure] z
 * [java.util.concurrent.TimeoutException] w przeciwnym razie.
 */
suspend fun withFirestoreTimeout(
    timeoutMs: Long = AppConfig.WRITE_TIMEOUT_MS,
    block: suspend () -> Unit
): OpResult<Unit> {
    val completed = kotlinx.coroutines.withTimeoutOrNull(timeoutMs) {
        block()
        true
    }
    return if (completed == null) {
        OpResult.failure(
            java.util.concurrent.TimeoutException(AppConfig.TIMEOUT_MESSAGE)
        )
    } else {
        OpResult.success(Unit)
    }
}
