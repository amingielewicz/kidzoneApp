package com.kidzone.data.remote

import com.google.android.gms.tasks.Tasks
import com.google.firebase.remoteconfig.FirebaseRemoteConfig
import com.kidzone.BuildConfig
import io.mockk.every
import io.mockk.mockk
import io.mockk.mockkStatic
import io.mockk.unmockkStatic
import kotlinx.coroutines.test.runTest
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test

/** Blokada wersji starszych niż `min_version_code`. */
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
