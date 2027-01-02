package com.kidzone.presentation.main

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.kidzone.domain.model.User
import com.kidzone.domain.repository.AuthRepository
import com.kidzone.domain.service.AnalyticsConsent
import com.kidzone.utils.OpResult
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

/**
 * 🎯 Odpowiedzialności:
 * - Zarządzanie globalnym stanem powłoki aplikacji (MainScreen).
 * - Weryfikacja wymogu akceptacji Regulaminu (TOS) po zalogowaniu.
 * - Jednorazowe pytanie o zgodę na analitykę, zawsze po akceptacji Regulaminu.
 * - Wykrycie końca sesji, także zakończonej przez Firebase, np. po zmianie adresu e-mail.
 */
@OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)
@HiltViewModel
class MainViewModel @Inject constructor(
    private val authRepository: AuthRepository,
    private val analyticsConsent: AnalyticsConsent
) : ViewModel() {

    data class UiState(
        val showTosDialog: Boolean = false,
        val isAcceptingTos: Boolean = false,
        val tosAcceptedAtMillis: Long = 0L,
        val openedAtMillis: Long = 0L,
        val isAnalyticsConsentAnswered: Boolean = true,
        val isSessionEnded: Boolean = false
    ) {
        val showAnalyticsConsentDialog: Boolean
            get() = !isAnalyticsConsentAnswered &&
                tosAcceptedAtMillis > 0L &&
                openedAtMillis - tosAcceptedAtMillis >= ANALYTICS_QUESTION_DELAY_MS
    }

    private val _uiState = MutableStateFlow(UiState())
    val uiState: StateFlow<UiState> = _uiState.asStateFlow()

    init {
        viewModelScope.launch {
            analyticsConsent.granted.collect { granted ->
                _uiState.update { it.copy(isAnalyticsConsentAnswered = granted != null) }
            }
        }
        viewModelScope.launch {
            authRepository.currentUser.first { it == null }
            // Gdy sesję kończy Firebase, nikt nie wyczyścił jeszcze danych konta z telefonu.
            authRepository.signOut()
            _uiState.update { it.copy(isSessionEnded = true) }
        }
        viewModelScope.launch {
            authRepository.currentUser
                .flatMapLatest { user ->
                    if (user != null) {
                        authRepository.observeUser(user.id)
                    } else {
                        flowOf(null)
                    }
                }
                .collect { fullUser ->
                    // Jeśli użytkownik właśnie kliknął "Akceptuję", ignorujemy stan z DB
                    // dopóki nie zostanie on trwale zapisany.
                    if (_uiState.value.isAcceptingTos) return@collect

                    // null oznacza, że profil jeszcze się nie wczytał (np. pusty cache po
                    // zalogowaniu). Dokument powstaje przy logowaniu, więc czekamy na niego,
                    // zamiast mignąć Regulaminem komuś, kto już go zaakceptował.
                    val needsTos = fullUser != null && fullUser.tosAcceptedAtMillis == 0L
                    _uiState.update {
                        it.copy(
                            showTosDialog = needsTos,
                            tosAcceptedAtMillis = fullUser?.tosAcceptedAtMillis ?: 0L
                        )
                    }
                }
        }
    }

    fun acceptTos() {
        viewModelScope.launch {
            _uiState.update { it.copy(isAcceptingTos = true, showTosDialog = false) }
            val result = authRepository.acceptTos()
            if (result is OpResult.Failure) {
                // Przy błędzie przywracamy dialog
                _uiState.update { it.copy(showTosDialog = true, isAcceptingTos = false) }
            } else {
                _uiState.update { it.copy(isAcceptingTos = false) }
            }
        }
    }

    /** Otwarcie aplikacji: o analitykę pytamy najwcześniej dzień po akceptacji Regulaminu. */
    fun onAppOpened(now: Long = System.currentTimeMillis()) {
        _uiState.update { it.copy(openedAtMillis = now) }
    }

    fun answerAnalyticsConsent(granted: Boolean) = analyticsConsent.setGranted(granted)

    private companion object {
        const val ANALYTICS_QUESTION_DELAY_MS = 24 * 60 * 60 * 1000L
    }
}
