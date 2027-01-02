package com.kidzone.data.repository

import android.net.Uri
import com.google.android.gms.tasks.Tasks
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.storage.FirebaseStorage
import com.google.firebase.storage.StorageMetadata
import com.google.firebase.storage.StorageReference
import com.google.firebase.storage.UploadTask
import com.kidzone.domain.service.ImageCompressorPort
import com.kidzone.utils.OpResult
import com.kidzone.utils.RepositoryException
import io.mockk.coEvery
import io.mockk.every
import io.mockk.mockk
import io.mockk.slot
import io.mockk.verify
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.test.runTest
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Avatar ma trafiać na serwer zmniejszony, a nie jako oryginał z telefonu. */
class FirebaseAuthRepositoryAvatarTest {

    private val original = mockk<Uri>()
    private val compressor = mockk<ImageCompressorPort>()
    private val avatarRef = mockk<StorageReference>()
    private val dailyLimits = mockk<DailyLimits>(relaxed = true)

    private val repository = FirebaseAuthRepository(
        firebaseAuth = mockk { every { currentUser } returns mockk { every { uid } returns "uid" } },
        firestore = mockk(),
        firebaseStorage = mockk<FirebaseStorage> {
            every { reference.child("avatars/uid/avatar.jpg") } returns avatarRef
        },
        database = mockk(),
        authEmailSender = mockk(),
        loginAttemptLimiter = mockk(),
        imageCompressor = compressor,
        dailyLimits = dailyLimits,
        analytics = mockk(relaxed = true),
        appContext = mockk(),
        externalScope = CoroutineScope(Job())
    )

    @Test
    fun `uploads the compressed image as webp`() = runTest {
        val compressed = byteArrayOf(1, 2, 3)
        val metadata = slot<StorageMetadata>()
        val downloadUrl = mockk<Uri> { every { this@mockk.toString() } returns "https://avatar" }
        every { compressor.compressAvatarToWebp(original) } returns compressed
        every { avatarRef.putBytes(compressed, capture(metadata)) } returns mockk<UploadTask> {
            every { isComplete } returns true
            every { isCanceled } returns false
            every { exception } returns null
            every { result } returns mockk()
        }
        every { avatarRef.downloadUrl } returns Tasks.forResult(downloadUrl)

        val result = repository.uploadAvatar(original)

        assertEquals("https://avatar", (result as OpResult.Success).data)
        assertEquals("image/webp", metadata.captured.contentType)
        verify(exactly = 0) { avatarRef.putFile(any()) }
    }

    @Test
    fun `avatar over the daily limit is not uploaded`() = runTest {
        every { compressor.compressAvatarToWebp(original) } returns byteArrayOf(1)
        coEvery { dailyLimits.reserveUpload(DailyLimit.AVATARS, "avatars/uid/avatar.jpg") } throws
            RepositoryException.DailyLimitReached(0)

        val result = repository.uploadAvatar(original)

        assertTrue((result as OpResult.Failure).error is RepositoryException.DailyLimitReached)
        verify(exactly = 0) { avatarRef.putBytes(any(), any()) }
    }

    @Test
    fun `unreadable image is not uploaded`() = runTest {
        every { compressor.compressAvatarToWebp(original) } returns null

        assertTrue(repository.uploadAvatar(original) is OpResult.Failure)
        verify(exactly = 0) { avatarRef.putBytes(any(), any()) }
    }
}
