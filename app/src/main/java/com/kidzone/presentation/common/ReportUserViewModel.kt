package com.kidzone.presentation.common

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.kidzone.R
import com.kidzone.analytics.AnalyticsHelper
import com.kidzone.analytics.UserReportReason
import com.kidzone.domain.repository.AuthRepository
import com.kidzone.domain.repository.UserReportRepository
import com.kidzone.utils.OpResult
import com.kidzone.utils.UiText
import com.kidzone.utils.toPlacesErrorMessage
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import javax.inject.Inject

/** Użytkownik wybrany do zgłoszenia; [name] służy tylko do wyświetlenia. */
data class ReportedUser(val id: String, val name: String)

/**
 * 🎯 Odpowiedzialności:
 * - Wysyłanie zgłoszenia użytkownika z dowolnego ekranu (opinie, ranking).
 * - Przekazanie wyniku jako jednorazowego komunikatu.
 */
@HiltViewModel
class ReportUserViewModel @Inject constructor(
    authRepository: AuthRepository,
    private val userReportRepository: UserReportRepository,
    private val analyticsHelper: AnalyticsHelper
) : ViewModel() {

    /** Identyfikator zalogowanego użytkownika; `null`, gdy nikt nie jest zalogowany. */
    val currentUserId: StateFlow<String?> = authRepository.currentUser
        .map { it?.id }
        .stateIn(viewModelScope, SharingStarted.Eagerly, null)

    private val _messages = Channel<UiText>(Channel.BUFFERED)

    /** Jednorazowe komunikaty z wynikiem wysłania zgłoszenia. */
    val messages: Flow<UiText> = _messages.receiveAsFlow()

    fun report(reportedUserId: String, reason: UserReportReason, comment: String) {
        val reporterId = currentUserId.value ?: return
        viewModelScope.launch {
            val result = userReportRepository.reportUser(
                reportedUserId = reportedUserId,
                reporterId = reporterId,
                reason = reason.name,
                comment = comment
            )
            val message = when (result) {
                is OpResult.Success -> {
                    analyticsHelper.logReportUser(reason)
                    UiText.StringResource(R.string.thank_you_report_user)
                }
                is OpResult.Failure -> result.error.toPlacesErrorMessage(
                    UiText.StringResource(R.string.error_report_user)
                )
            }
            _messages.send(message)
        }
    }
}
