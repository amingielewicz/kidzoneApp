package com.kidzone.data.remote

import com.google.android.gms.tasks.OnSuccessListener
import com.google.android.gms.tasks.Task
import com.google.android.gms.tasks.Tasks
import com.google.firebase.remoteconfig.ConfigUpdate
import com.google.firebase.remoteconfig.ConfigUpdateListener
import com.google.firebase.remoteconfig.FirebaseRemoteConfig
import com.kidzone.BuildConfig
import io.mockk.every
import io.mockk.mockk
import io.mockk.mockkStatic
import io.mockk.slot
import io.mockk.unmockkStatic
import kotlinx.coroutines.test.runTest
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test

/** Blokada wersji starszych niż `min_version_code` i tryb serwisowy. */
class RemoteConfigServiceTest {

    private val remoteConfig = mockk<FirebaseRemoteConfig>(relaxed = true) {
        every { ensureInitialized() } returns Tasks.forResult(mockk())
        every { fetchAndActivate() } returns Tasks.forResult(true)
    }

    @BeforeEach
    fun setUp() {
        mockkStatic(FirebaseRemoteConfig::class)
        every { FirebaseRemoteConfig.getInstance() } returns remoteConfig
    }

    @AfterEach
    fun tearDown() = unmockkStatic(FirebaseRemoteConfig::class)

    /** Kolejne odczyty: wartość zapamiętana, potem pobrana. */
    private fun minVersion(vararg values: Long) {
        every { remoteConfig.getLong(RemoteConfigService.KEY_MIN_VERSION_CODE) } returnsMany values.toList()
    }

    private suspend fun isUpdateRequiredAfterFetch(): Boolean {
        val service = RemoteConfigService(mockk(relaxed = true))
        service.fetchAndActivate()
        return service.isUpdateRequired.value
    }

    private fun maintenance(enabled: Boolean, message: String = "") {
        every { remoteConfig.getBoolean(RemoteConfigService.KEY_MAINTENANCE_MODE) } returns enabled
        every { remoteConfig.getString(RemoteConfigService.KEY_MAINTENANCE_MESSAGE) } returns message
    }

    private suspend fun maintenanceMessageAfterFetch(): String? {
        val service = RemoteConfigService(mockk(relaxed = true))
        service.fetchAndActivate()
        return service.maintenanceMessage.value
    }

    @Test
    fun `message without maintenance mode does not block`() = runTest {
        maintenance(enabled = false, message = "Wracamy o 15:00")
        assertNull(maintenanceMessageAfterFetch())
    }

    @Test
    fun `maintenance without own message blocks with empty text`() = runTest {
        maintenance(enabled = true)
        assertEquals("", maintenanceMessageAfterFetch())
    }

    @Test
    fun `remembered maintenance blocks when fetch fails`() = runTest {
        maintenance(enabled = true, message = "Wracamy o 15:00")
        every { remoteConfig.fetchAndActivate() } returns Tasks.forException(IllegalStateException("offline"))
        assertEquals("Wracamy o 15:00", maintenanceMessageAfterFetch())
    }

    @Test
    fun `live change turns maintenance on and off in a running app`() {
        val listener = slot<ConfigUpdateListener>()
        every { remoteConfig.addOnConfigUpdateListener(capture(listener)) } returns mockk()
        // Prawdziwy Task woła słuchacza na wątku głównym, którego w teście JVM nie ma.
        val activation = mockk<Task<Boolean>>()
        every { activation.addOnSuccessListener(any<OnSuccessListener<Boolean>>()) } answers {
            firstArg<OnSuccessListener<Boolean>>().onSuccess(true)
            activation
        }
        every { remoteConfig.activate() } returns activation
        val service = RemoteConfigService(mockk(relaxed = true))
        service.observeChanges()

        maintenance(enabled = true, message = "Wracamy o 15:00")
        listener.captured.onUpdate(ConfigUpdate.create(setOf(RemoteConfigService.KEY_MAINTENANCE_MODE)))
        assertEquals("Wracamy o 15:00", service.maintenanceMessage.value)

        maintenance(enabled = false)
        listener.captured.onUpdate(ConfigUpdate.create(setOf(RemoteConfigService.KEY_MAINTENANCE_MODE)))
        assertNull(service.maintenanceMessage.value)
    }

    @Test
    fun `default value blocks nobody`() = runTest {
        minVersion(0L)
        assertFalse(isUpdateRequiredAfterFetch())
    }

    @Test
    fun `minimal supported version is not blocked`() = runTest {
        minVersion(BuildConfig.VERSION_CODE.toLong())
        assertFalse(isUpdateRequiredAfterFetch())
    }

    @Test
    fun `older version is blocked after fetch`() = runTest {
        minVersion(0L, BuildConfig.VERSION_CODE + 1L)
        assertTrue(isUpdateRequiredAfterFetch())
    }

    @Test
    fun `lowering the minimal version removes the block`() = runTest {
        minVersion(BuildConfig.VERSION_CODE + 1L, 0L)
        assertFalse(isUpdateRequiredAfterFetch())
    }

    @Test
    fun `remembered value blocks when fetch fails`() = runTest {
        minVersion(BuildConfig.VERSION_CODE + 1L)
        every { remoteConfig.fetchAndActivate() } returns Tasks.forException(IllegalStateException("offline"))
        assertTrue(isUpdateRequiredAfterFetch())
    }
}
