package com.kidzone.utils

import android.net.Uri
import com.google.firebase.perf.metrics.Trace
import com.google.firebase.storage.FirebaseStorage
import com.google.firebase.storage.StorageMetadata
import com.google.firebase.storage.StorageReference
import com.google.firebase.storage.UploadTask
import com.kidzone.analytics.PerformanceTraces
import com.kidzone.data.repository.DailyLimit
import com.kidzone.data.repository.DailyLimits
import com.kidzone.logging.logFailure
import com.kidzone.logging.loggingFailure
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.TimeoutCancellationException
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withTimeout
import java.util.UUID
import javax.inject.Inject
import javax.inject.Singleton

/**
 * 🎯 Odpowiedzialności:
 * - Wysyłanie (upload) skompresowanych bajtów zdjęć do Firebase Storage.
 * - Zarządzanie hierarchią folderów w Storage (places, reviews, avatars).
 * - Monitorowanie wydajności uploadu poprzez [PerformanceTraces].
 *
 * 🛡️ Bezpieczeństwo i Prywatność:
 * - Nie loguje treści zdjęć.
 * - Ścieżki zapisu są izolowane per użytkownik (ownerUserId).
 *
 * ⚡ Wydajność i Zasoby:
 * - Zwraca download URL natychmiast po udanym zapisie.
 * - Wykorzystuje asynchroniczne wywołania Task API Firebase.
 *
 * ✅ Gwarancje:
 * - Unikalność nazw plików dzięki zastosowaniu UUID.
 * - Operacje usuwania działają w trybie "best-effort" (nie blokują UI przy błędach).
 */
@Singleton
class PhotoUploader @Inject constructor(
    private val storage: FirebaseStorage,
    private val performanceTraces: PerformanceTraces,
    private val dailyLimits: DailyLimits
) {

    private val webpMetadata = StorageMetadata.Builder()
        .setContentType("image/webp")
        .build()

    suspend fun uploadPlacePhoto(
        ownerUserId: String,
        placeId: String,
        imageBytes: ByteArray
    ): String {
        require(ownerUserId.isNotBlank()) {
            "ownerUserId must not be blank"
        }
        require(placeId.isNotBlank()) {
            "placeId must not be blank"
        }

        val fileName = "${UUID.randomUUID()}.webp"
        val path = "places/$ownerUserId/$placeId/photos/$fileName"
        val ref = storage.reference.child(path)
        loggingFailure("uploadPlacePhoto") { dailyLimits.reserveUpload(DailyLimit.PHOTOS, path) }

        val trace = performanceTraces.startTrace(
            PerformanceTraces.PHOTO_UPLOAD
        )

        trace.putAttribute("type", "place")
        trace.putMetric("size_bytes", imageBytes.size.toLong())

        val uploadTask = ref.putBytes(
            imageBytes,
            webpMetadata
        )

        return try {
            withTimeout(PHOTO_UPLOAD_TIMEOUT_MS) {
                uploadTask.await()
            }

            val url = withTimeout(PHOTO_DOWNLOAD_URL_TIMEOUT_MS) {
                ref.downloadUrl.await().toString()
            }

            trace.putAttribute("status", "success")
            url
        } catch (e: TimeoutCancellationException) {
            cancelUploadAndRethrow(
                uploadTask = uploadTask,
                trace = trace,
                status = "timeout",
                error = e
            )
        } catch (e: CancellationException) {
            cancelUploadAndRethrow(
                uploadTask = uploadTask,
                trace = trace,
                status = "cancelled",
                error = e
            )
        } catch (e: Exception) {
            logFailure("uploadPlacePhoto", e)
            cancelUploadAndRethrow(
                uploadTask = uploadTask,
                trace = trace,
                status = "error",
                error = e
            )
        } finally {
            performanceTraces.stopTrace(trace)
        }
    }

    suspend fun uploadReviewPhoto(
        ownerUserId: String,
        reviewId: String,
        imageBytes: ByteArray
    ): String {
        require(ownerUserId.isNotBlank()) {
            "ownerUserId must not be blank"
        }
        require(reviewId.isNotBlank()) {
            "reviewId must not be blank"
        }

        val fileName = "${UUID.randomUUID()}.webp"
        val path = "reviews/$ownerUserId/$reviewId/photos/$fileName"
        val ref = storage.reference.child(path)
        loggingFailure("uploadReviewPhoto") { dailyLimits.reserveUpload(DailyLimit.PHOTOS, path) }

        val trace = performanceTraces.startTrace(
            PerformanceTraces.PHOTO_UPLOAD
        )

        trace.putAttribute("type", "review")
        trace.putMetric("size_bytes", imageBytes.size.toLong())

        val uploadTask = ref.putBytes(
            imageBytes,
            webpMetadata
        )

        return try {
            withTimeout(PHOTO_UPLOAD_TIMEOUT_MS) {
                uploadTask.await()
            }

            val url = withTimeout(PHOTO_DOWNLOAD_URL_TIMEOUT_MS) {
                ref.downloadUrl.await().toString()
            }

            trace.putAttribute("status", "success")
            url
        } catch (e: TimeoutCancellationException) {
            cancelUploadAndRethrow(
                uploadTask = uploadTask,
                trace = trace,
                status = "timeout",
                error = e
            )
        } catch (e: CancellationException) {
            cancelUploadAndRethrow(
                uploadTask = uploadTask,
                trace = trace,
                status = "cancelled",
                error = e
            )
        } catch (e: Exception) {
            logFailure("uploadReviewPhoto", e)
            cancelUploadAndRethrow(
                uploadTask = uploadTask,
                trace = trace,
                status = "error",
                error = e
            )
        } finally {
            performanceTraces.stopTrace(trace)
        }
    }

    suspend fun deletePhoto(
        downloadUrl: String
    ) {
        loggingFailure("deletePhoto") { getStorageReference(downloadUrl).delete().await() }
    }

    suspend fun downloadPhotoBytes(
        downloadUrl: String
    ): ByteArray {
        val ref = getStorageReference(downloadUrl)

        return ref.getBytes(MAX_PHOTO_DOWNLOAD_BYTES)
            .await()
    }

    private fun getStorageReference(
        downloadUrl: String
    ): StorageReference {
        return runCatching {
            storage.getReferenceFromUrl(downloadUrl)
        }.getOrElse {
            val uri = Uri.parse(downloadUrl)

            val encodedObjectPath = uri.encodedPath
                ?.substringAfter(
                    delimiter = "/o/",
                    missingDelimiterValue = ""
                )
                .orEmpty()

            require(encodedObjectPath.isNotBlank()) {
                "Nie można odczytać ścieżki pliku Storage z URL-a"
            }

            storage.reference.child(
                Uri.decode(encodedObjectPath)
            )
        }
    }

    private fun cancelUploadAndRethrow(
        uploadTask: UploadTask,
        trace: Trace,
        status: String,
        error: Exception
    ): Nothing {
        uploadTask.cancel()
        trace.putAttribute("status", status)
        throw error
    }

    private companion object {
        const val MAX_PHOTO_DOWNLOAD_BYTES =
            10L * 1024 * 1024

        const val PHOTO_UPLOAD_TIMEOUT_MS =
            30_000L

        const val PHOTO_DOWNLOAD_URL_TIMEOUT_MS =
            10_000L
    }
}
