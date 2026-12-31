package com.kidzone.domain.repository

import com.kidzone.utils.OpResult

/**
 * 🎯 Odpowiedzialności:
 * - Zgłaszanie użytkowników do administratora, który decyduje o ewentualnej blokadzie konta.
 *
 * 🛡️ Autoryzacja i Bezpieczeństwo:
 * - Zgłosić może zalogowany, niezablokowany użytkownik i nie może zgłosić samego siebie.
 * - Zgłoszony użytkownik nie widzi zgłoszenia ani zgłaszającego.
 */
interface UserReportRepository {

    /**
     * Wysyła zgłoszenie użytkownika.
     *
     * Dopóki poprzednie zgłoszenie tej samej osoby czeka na rozpatrzenie, kolejne kończy się
     * błędem [com.kidzone.utils.RepositoryException.AlreadyReported].
     */
    suspend fun reportUser(
        reportedUserId: String,
        reporterId: String,
        reason: String,
        comment: String
    ): OpResult<Unit>
}
