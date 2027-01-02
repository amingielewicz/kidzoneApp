package com.kidzone.data.remote

import com.google.firebase.remoteconfig.ConfigUpdate
import com.google.firebase.remoteconfig.ConfigUpdateListener
import com.google.firebase.remoteconfig.FirebaseRemoteConfig
import com.google.firebase.remoteconfig.FirebaseRemoteConfigException
import com.google.firebase.remoteconfig.remoteConfigSettings
import com.kidzone.BuildConfig
import com.kidzone.analytics.PerformanceTraces
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.tasks.await
import timber.log.Timber
import javax.inject.Inject
import javax.inject.Singleton

/**
 * 🎯 Odpowiedzialności:
 * - Centralny dostęp do konfiguracji zdalnej Firebase Remote Config.
 * - Zarządzanie flagami funkcji (Feature Flags).
 * - Tryb serwisowy ([maintenanceMessage]), także w już otwartej aplikacji ([observeChanges]).
 * - Blokada zbyt starych wersji aplikacji ([isUpdateRequired]).
 * - Dostarczanie parametrów wydajnościowych (PerformanceConfig) dla ekranów UI.
 *
 * 🛡️ Bezpieczeństwo i Prywatność:
 * - Nie pobiera ani nie wysyła danych PII.
 * - Używa anonimowych parametrów do segmentacji konfiguracji.
 *
 * ⚡ Wydajność i Zasoby:
 * - Inteligentne interwały odświeżania (0s w Debug, 1h w Release).
 * - Śledzenie wydajności pobierania poprzez [PerformanceTraces].
 *
 * ✅ Gwarancje:
 * - Bezpieczne wartości domyślne (fallback) przy braku połączenia sieciowego.
 * - Walidacja zakresów wartości dla parametrów technicznych.
 */
@Singleton
class RemoteConfigService @Inject constructor(
    private val performanceTraces: PerformanceTraces
) : PerformanceConfigProvider {

    private val remoteConfig: FirebaseRemoteConfig = FirebaseRemoteConfig.getInstance()

    private val _isUpdateRequired = MutableStateFlow(false)

    /** True, gdy `min_version_code` jest wyższe niż wersja tej aplikacji. */
    val isUpdateRequired: StateFlow<Boolean> = _isUpdateRequired.asStateFlow()

    private val _maintenanceMessage = MutableStateFlow<String?>(null)

    /** `null` poza trybem serwisowym; pusty tekst oznacza domyślny komunikat aplikacji. */
    val maintenanceMessage: StateFlow<String?> = _maintenanceMessage.asStateFlow()

    init {
        val configSettings = remoteConfigSettings {
            minimumFetchIntervalInSeconds = if (BuildConfig.DEBUG) 0 else 3600
        }
        remoteConfig.setConfigSettingsAsync(configSettings)
        remoteConfig.setDefaultsAsync(
            mapOf(
                KEY_MAINTENANCE_MODE to false,
                KEY_MAINTENANCE_MESSAGE to "",
                "max_photos_per_place" to 10L,
                "max_review_length" to 500L,
                "enable_subscriptions" to false,
                KEY_MIN_VERSION_CODE to 0L,
                PerformanceConfig.KEY_HOME_NEARBY_LIMIT to
                    PerformanceConfig.HOME_NEARBY_LIMIT_DEFAULT.toLong(),
                PerformanceConfig.KEY_HOME_TOP_PLACES_LIMIT to
                    PerformanceConfig.HOME_TOP_PLACES_LIMIT_DEFAULT.toLong(),
                PerformanceConfig.KEY_HOME_RECENTLY_ADDED_LIMIT to
                    PerformanceConfig.HOME_RECENTLY_ADDED_LIMIT_DEFAULT.toLong(),
                PerformanceConfig.KEY_HOME_TOP_PLACES_RADIUS_KM to
                    PerformanceConfig.HOME_TOP_PLACES_RADIUS_KM_DEFAULT,
                PerformanceConfig.KEY_HOME_FETCH_RADIUS_KM to
                    PerformanceConfig.HOME_FETCH_RADIUS_KM_DEFAULT,
                PerformanceConfig.KEY_MAP_MARKERS_LIMIT to
                    PerformanceConfig.MAP_MARKERS_LIMIT_DEFAULT.toLong(),
                PerformanceConfig.KEY_RANKING_TOP_LIMIT to
                    PerformanceConfig.RANKING_TOP_LIMIT_DEFAULT.toLong(),
                PerformanceConfig.KEY_RANKING_FETCH_POOL to
                    PerformanceConfig.RANKING_FETCH_POOL_DEFAULT.toLong(),
                // A/B Testing experiment defaults
                "exp_home_layout" to "control",
                "exp_review_photos_limit" to "3",
                "exp_add_place_cta" to "control"
            )
        )
    }

    suspend fun fetchAndActivate() {
        val trace = performanceTraces.startTrace(PerformanceTraces.REMOTE_CONFIG_FETCH)
        try {
            // Najpierw wartości zapamiętane z poprzedniego startu: blokady działają od razu i bez sieci.
            remoteConfig.ensureInitialized().await()
            refreshBlocks()
            remoteConfig.fetchAndActivate().await()
            refreshBlocks()
            trace.putAttribute("status", "success")
            Timber.d("Remote Config fetched and activated")
        } catch (e: Exception) {
            trace.putAttribute("status", "failed")
            Timber.w(e, "Remote Config fetch failed, using cached/default values")
        } finally {
            performanceTraces.stopTrace(trace)
        }
    }

    /**
     * Stosuje zmiany z konsoli od razu, gdy aplikacja jest otwarta, bez czekania na
     * godzinny interwał pobierania. Wywołaj raz, przy starcie procesu.
     */
    fun observeChanges() {
        remoteConfig.addOnConfigUpdateListener(object : ConfigUpdateListener {
            override fun onUpdate(configUpdate: ConfigUpdate) {
                remoteConfig.activate().addOnSuccessListener { refreshBlocks() }
            }

            override fun onError(error: FirebaseRemoteConfigException) {
                Timber.w(error, "Remote Config live updates unavailable")
            }
        })
    }

    val maxPhotosPerPlace: Int
        get() = remoteConfig.getLong("max_photos_per_place").toInt()

    val maxReviewLength: Int
        get() = remoteConfig.getLong("max_review_length").toInt()

    val enableSubscriptions: Boolean
        get() = remoteConfig.getBoolean("enable_subscriptions")

    override val performanceConfig: PerformanceConfig
        get() = PerformanceConfig(
            homeNearbyLimit = getInt(
                key = PerformanceConfig.KEY_HOME_NEARBY_LIMIT,
                default = PerformanceConfig.HOME_NEARBY_LIMIT_DEFAULT,
                range = 5..40
            ),
            homeTopPlacesLimit = getInt(
                key = PerformanceConfig.KEY_HOME_TOP_PLACES_LIMIT,
                default = PerformanceConfig.HOME_TOP_PLACES_LIMIT_DEFAULT,
                range = 5..40
            ),
            homeRecentlyAddedLimit = getInt(
                key = PerformanceConfig.KEY_HOME_RECENTLY_ADDED_LIMIT,
                default = PerformanceConfig.HOME_RECENTLY_ADDED_LIMIT_DEFAULT,
                range = 3..30
            ),
            homeTopPlacesRadiusKm = getDouble(
                key = PerformanceConfig.KEY_HOME_TOP_PLACES_RADIUS_KM,
                default = PerformanceConfig.HOME_TOP_PLACES_RADIUS_KM_DEFAULT,
                min = 1.0,
                max = 50.0
            ),
            homeFetchRadiusKm = getDouble(
                key = PerformanceConfig.KEY_HOME_FETCH_RADIUS_KM,
                default = PerformanceConfig.HOME_FETCH_RADIUS_KM_DEFAULT,
                min = 5.0,
                max = 100.0
            ),
            mapMarkersLimit = getInt(
                key = PerformanceConfig.KEY_MAP_MARKERS_LIMIT,
                default = PerformanceConfig.MAP_MARKERS_LIMIT_DEFAULT,
                range = 100..2_000
            ),
            rankingTopLimit = getInt(
                key = PerformanceConfig.KEY_RANKING_TOP_LIMIT,
                default = PerformanceConfig.RANKING_TOP_LIMIT_DEFAULT,
                range = 10..200
            ),
            rankingFetchPool = getInt(
                key = PerformanceConfig.KEY_RANKING_FETCH_POOL,
                default = PerformanceConfig.RANKING_FETCH_POOL_DEFAULT,
                range = 20..500
            )
        ).let { config ->
            if (config.rankingFetchPool >= config.rankingTopLimit) {
                config
            } else {
                config.copy(rankingFetchPool = config.rankingTopLimit)
            }
        }

    private fun refreshBlocks() {
        _isUpdateRequired.value = remoteConfig.getLong(KEY_MIN_VERSION_CODE) > BuildConfig.VERSION_CODE
        _maintenanceMessage.value = remoteConfig.getString(KEY_MAINTENANCE_MESSAGE)
            .takeIf { remoteConfig.getBoolean(KEY_MAINTENANCE_MODE) }
    }

    private fun getInt(key: String, default: Int, range: IntRange): Int =
        remoteConfig.getLong(key)
            .takeIf { it in range.first.toLong()..range.last.toLong() }
            ?.toInt()
            ?: default

    private fun getDouble(key: String, default: Double, min: Double, max: Double): Double =
        remoteConfig.getDouble(key)
            .takeIf { it in min..max }
            ?: default

    companion object {
        /** Najniższy obsługiwany `versionCode`; 0 wyłącza blokadę. */
        const val KEY_MIN_VERSION_CODE = "min_version_code"

        /** Włącza ekran „Przerwa techniczna” zamiast całej aplikacji. */
        const val KEY_MAINTENANCE_MODE = "maintenance_mode"

        /** Własny tekst przerwy; pusty oznacza tekst z zasobów aplikacji. */
        const val KEY_MAINTENANCE_MESSAGE = "maintenance_message"
    }
}
