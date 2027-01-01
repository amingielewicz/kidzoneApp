@file:Suppress("CyclomaticComplexMethod", "FunctionNaming", "LongMethod", "LongParameterList")

package com.kidzone.presentation.place.details

import android.Manifest
import android.content.pm.PackageManager
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AddAPhoto
import androidx.compose.material.icons.filled.CameraAlt
import androidx.compose.material.icons.filled.Star
import androidx.compose.material.icons.filled.StarBorder
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import com.kidzone.R
import com.kidzone.presentation.common.OfflineAwareSubmitButton
import com.kidzone.presentation.common.computePhotoContentHash
import com.kidzone.presentation.common.computeRemotePhotoContentHash
import com.kidzone.presentation.common.createCameraImageUri
import com.kidzone.presentation.common.requestCameraPermissionOrOpenSettings
import com.kidzone.presentation.common.selectUniquePhotoUris
import com.kidzone.utils.AppConfig
import kotlinx.coroutines.launch

/** Maksymalna liczba zdjęć na opinię. */
private const val MAX_REVIEW_PHOTOS = 3

/** Najmniejsze wygodne pole dotyku według wytycznych Androida. */
private val STAR_TOUCH_TARGET = 48.dp

/**
 * Nowa treść komentarza po zmianie w polu, z limitem [AppConfig.REVIEW_COMMENT_MAX_LENGTH].
 *
 * Starsze opinie mogą być dłuższe niż limit. Taki tekst można tylko skracać:
 * nie ucinamy go przy pierwszej zmianie, żeby autor nie stracił końcówki.
 */
internal fun limitReviewComment(current: String, new: String): String {
    val limit = AppConfig.REVIEW_COMMENT_MAX_LENGTH
    return when {
        new.length <= limit || new.length < current.length -> new
        current.length > limit -> current
        else -> new.take(limit)
    }
}

/**
 * Bottom sheet z formularzem dodawania LUB edycji opinii o miejscu.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AddReviewSheet(
    placeName: String,
    isSubmitting: Boolean,
    errorMessage: String?,
    onDismiss: () -> Unit,
    onSubmit: (rating: Int, comment: String, photoUris: List<Uri>, retainedPhotoUrls: List<String>) -> Unit,
    isOffline: Boolean = false,
    initialRating: Int = 0,
    initialComment: String = "",
    initialPhotoUrls: List<String> = emptyList(),
    initialPhotoHashes: Map<String, String> = emptyMap(),
    isEditing: Boolean = false
) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val snackbarHostState = remember { SnackbarHostState() }

    var rating by rememberSaveable(initialRating) { mutableIntStateOf(initialRating) }
    var comment by rememberSaveable(initialComment) { mutableStateOf(initialComment) }
    var photoUris by rememberSaveable { mutableStateOf(listOf<Uri>()) }
    var existingPhotoUrls by rememberSaveable(initialPhotoUrls) {
        mutableStateOf(initialPhotoUrls)
    }
    var photoHashList by rememberSaveable { 
        mutableStateOf(initialPhotoHashes.values.toList()) 
    }
    var hashesReady by remember { mutableStateOf(initialPhotoUrls.isEmpty() || initialPhotoHashes.isNotEmpty()) }

    androidx.compose.runtime.LaunchedEffect(initialPhotoUrls, initialPhotoHashes) {
        if (initialPhotoUrls.isNotEmpty() && photoHashList.isEmpty()) {
            val hashes = mutableListOf<String>()
            for (url in initialPhotoUrls) {
                // Fallback: jeśli nie mamy hashy w modelu, musimy je dociągnąć (stare dane)
                val hash = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
                    computeRemotePhotoContentHash(url)
                }
                if (hash != null) hashes.add(hash)
            }
            if (hashes.isNotEmpty()) {
                photoHashList = photoHashList + hashes
            }
        }
        hashesReady = true
    }

    val totalPhotoCount = existingPhotoUrls.size + photoUris.size

    fun isDuplicate(uri: Uri): Boolean {
        val hash = computePhotoContentHash(context, uri) ?: return false
        return hash in photoHashList
    }

    fun addHashForUri(uri: Uri) {
        val hash = computePhotoContentHash(context, uri)
        if (hash != null && hash !in photoHashList) {
            photoHashList = photoHashList + hash
        }
    }

    val availableReviewPhotoSlots = (
        MAX_REVIEW_PHOTOS - (existingPhotoUrls.size + photoUris.size)
    ).coerceAtLeast(0)

    val duplicatePhotoError = stringResource(R.string.duplicate_photo_error)
    fun addPickedReviewPhotos(uris: List<Uri>) {
        if (uris.isNotEmpty()) {
            val available = MAX_REVIEW_PHOTOS - (existingPhotoUrls.size + photoUris.size)
            if (available <= 0) return

            val selection = selectUniquePhotoUris(
                context = context,
                uris = uris,
                availableSlots = available,
                knownHashes = photoHashList.toSet()
            )
            if (selection.acceptedUris.isNotEmpty()) {
                photoHashList = photoHashList + selection.acceptedHashes
                photoUris = photoUris + selection.acceptedUris
            }
            if (selection.duplicatesFound > 0) {
                scope.launch {
                    snackbarHostState.showSnackbar(duplicatePhotoError)
                }
            }
        }
    }
    val photoPickerLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.PickMultipleVisualMedia(
            availableReviewPhotoSlots.coerceAtLeast(2)
        )
    ) { uris ->
        addPickedReviewPhotos(uris)
    }
    val singlePhotoPickerLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.PickVisualMedia()
    ) { uri ->
        if (uri != null) addPickedReviewPhotos(listOf(uri))
    }

    var cameraUriString by rememberSaveable { mutableStateOf<String?>(null) }
    val cameraLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.TakePicture()
    ) { success ->
        val uri = cameraUriString?.let(Uri::parse)
        if (success && uri != null) {
            val currentTotal = existingPhotoUrls.size + photoUris.size
            if (currentTotal < MAX_REVIEW_PHOTOS) {
                if (!isDuplicate(uri)) {
                    addHashForUri(uri)
                    photoUris = photoUris + uri
                } else {
                    scope.launch {
                        snackbarHostState.showSnackbar(duplicatePhotoError)
                    }
                }
            }
        }
        cameraUriString = null
    }

    val cameraUnavailable = stringResource(R.string.camera_unavailable)
    fun launchCamera() {
        val uri = createCameraImageUri(context, "review_camera_")
        if (uri == null) {
            scope.launch {
                snackbarHostState.showSnackbar(cameraUnavailable)
            }
            return
        }
        cameraUriString = uri.toString()
        runCatching {
            cameraLauncher.launch(uri)
        }.onFailure {
            cameraUriString = null
            scope.launch {
                snackbarHostState.showSnackbar(cameraUnavailable)
            }
        }
    }

    val cameraAccessDenied = stringResource(R.string.camera_access_denied)

    val cameraPermissionLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.RequestPermission()
    ) { granted ->
        if (granted) {
            launchCamera()
        } else {
            scope.launch {
                snackbarHostState.showSnackbar(cameraAccessDenied)
            }
        }
    }

    val sheetTitle = when {
        isEditing -> stringResource(R.string.edit_your_review)
        placeName.isNotBlank() -> stringResource(R.string.rate_place_title, placeName)
        else -> stringResource(R.string.add_review)
    }
    val submitLabel = if (isEditing) stringResource(R.string.save_changes) else stringResource(R.string.publish_review)

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        contentWindowInsets = { WindowInsets(0) }
    ) {
        Box(modifier = Modifier.fillMaxWidth()) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .imePadding()
                    .navigationBarsPadding()
                    .verticalScroll(rememberScrollState())
                    .padding(horizontal = 20.dp, vertical = 12.dp)
            ) {
            Text(
                text = sheetTitle,
                style = MaterialTheme.typography.titleLarge
            )
            Spacer(Modifier.height(16.dp))

            Text(
                text = stringResource(R.string.your_review),
                style = MaterialTheme.typography.titleSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
            Spacer(Modifier.height(8.dp))
            StarRatingInput(
                rating = rating,
                onChange = { rating = it },
                enabled = !isSubmitting
            )

            Spacer(Modifier.height(20.dp))

            OutlinedTextField(
                value = comment,
                onValueChange = { newValue ->
                    comment = limitReviewComment(current = comment, new = newValue)
                },
                label = { Text(stringResource(R.string.report_comment_label)) },
                placeholder = { Text(stringResource(R.string.review_placeholder)) },
                minLines = 3,
                maxLines = 6,
                enabled = !isSubmitting,
                supportingText = {
                    Text(
                        text = stringResource(
                            R.string.character_counter_format,
                            comment.length,
                            AppConfig.REVIEW_COMMENT_MAX_LENGTH
                        ),
                        style = MaterialTheme.typography.labelSmall,
                        color = if (comment.length >= AppConfig.REVIEW_COMMENT_MAX_LENGTH) {
                            MaterialTheme.colorScheme.error
                        } else {
                            MaterialTheme.colorScheme.onSurfaceVariant
                        }
                    )
                },
                modifier = Modifier.fillMaxWidth()
            )

            if (errorMessage != null) {
                Spacer(Modifier.height(8.dp))
                Text(
                    text = errorMessage,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.error
                )
            }

            Spacer(Modifier.height(12.dp))
            if (existingPhotoUrls.isNotEmpty() || photoUris.isNotEmpty()) {
                LazyRow(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    itemsIndexed(existingPhotoUrls) { index, url ->
                        com.kidzone.presentation.common.KidZonePhotoThumbnail(
                            model = url,
                            onRemove = {
                                val removedUrl = existingPhotoUrls[index]
                                existingPhotoUrls = existingPhotoUrls.toMutableList().apply { removeAt(index) }
                                scope.launch {
                                    val hash = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
                                        computeRemotePhotoContentHash(removedUrl)
                                    }
                                    if (hash != null) {
                                        photoHashList = photoHashList.filter { it != hash }
                                    }
                                }
                            }
                        )
                    }
                    itemsIndexed(photoUris) { index, uri ->
                        com.kidzone.presentation.common.KidZonePhotoThumbnail(
                            model = uri,
                            onRemove = {
                                val removedUri = photoUris[index]
                                val hash = computePhotoContentHash(context, removedUri)
                                photoUris = photoUris.toMutableList().apply { removeAt(index) }
                                if (hash != null) {
                                    photoHashList = photoHashList.filter { it != hash }
                                }
                            }
                        )
                    }
                }
                Spacer(Modifier.height(8.dp))
            }

            if (totalPhotoCount < MAX_REVIEW_PHOTOS) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    OutlinedButton(
                        onClick = {
                            val request = PickVisualMediaRequest(
                                ActivityResultContracts.PickVisualMedia.ImageOnly
                            )
                            when {
                                availableReviewPhotoSlots <= 0 -> Unit
                                availableReviewPhotoSlots == 1 -> singlePhotoPickerLauncher.launch(request)
                                else -> photoPickerLauncher.launch(request)
                            }
                        },
                        enabled = !isSubmitting && hashesReady,
                        modifier = Modifier.weight(1f)
                    ) {
                        Icon(
                            Icons.Filled.AddAPhoto,
                            contentDescription = null,
                            modifier = Modifier.size(16.dp)
                        )
                        Spacer(Modifier.width(6.dp))
                        Text(
                            stringResource(
                                R.string.gallery_limit,
                                totalPhotoCount,
                                MAX_REVIEW_PHOTOS
                            )
                        )
                    }
                    OutlinedButton(
                        onClick = {
                            val hasPerm = ContextCompat.checkSelfPermission(
                                context,
                                Manifest.permission.CAMERA
                            ) == PackageManager.PERMISSION_GRANTED

                            if (hasPerm) {
                                launchCamera()
                            } else {
                                requestCameraPermissionOrOpenSettings(
                                    context = context,
                                    requestPermission = {
                                        cameraPermissionLauncher.launch(
                                            Manifest.permission.CAMERA
                                        )
                                    }
                                )
                            }
                        },
                        enabled = !isSubmitting && hashesReady,
                        modifier = Modifier.weight(1f)
                    ) {
                        Icon(
                            Icons.Filled.CameraAlt,
                            contentDescription = null,
                            modifier = Modifier.size(16.dp)
                        )
                        Spacer(Modifier.width(6.dp))
                        Text(stringResource(R.string.camera))
                    }
                }
            }

            Spacer(Modifier.height(20.dp))

            OfflineAwareSubmitButton(
                label = submitLabel,
                onClick = { onSubmit(rating, comment, photoUris, existingPhotoUrls) },
                isOffline = isOffline,
                enabled = rating in 1..5 &&
                    comment.length <= AppConfig.REVIEW_COMMENT_MAX_LENGTH &&
                    !isSubmitting,
                isLoading = isSubmitting,
                modifier = Modifier
                    .fillMaxWidth()
            )
            Spacer(Modifier.height(8.dp))
            }
            SnackbarHost(
                hostState = snackbarHostState,
                modifier = Modifier.align(Alignment.BottomCenter)
            )
        }
    }
}


@Composable
internal fun StarRatingInput(
    rating: Int,
    onChange: (Int) -> Unit,
    enabled: Boolean = true,
    starSize: Dp = 40.dp
) {
    Row(
        modifier = Modifier.selectableGroup(),
        verticalAlignment = Alignment.CenterVertically
    ) {
        (1..5).forEach { star ->
            val isFilled = star <= rating
            Box(
                modifier = Modifier
                    .size(STAR_TOUCH_TARGET)
                    .selectable(
                        selected = star == rating,
                        enabled = enabled,
                        role = Role.RadioButton,
                        onClick = { onChange(star) }
                    ),
                contentAlignment = Alignment.Center
            ) {
                Icon(
                    imageVector = if (isFilled) Icons.Filled.Star else Icons.Filled.StarBorder,
                    contentDescription = stringResource(R.string.rate_star_label, star),
                    tint = if (isFilled) {
                        MaterialTheme.colorScheme.tertiary
                    } else {
                        MaterialTheme.colorScheme.onSurfaceVariant
                    },
                    modifier = Modifier.size(starSize)
                )
            }
        }
        Spacer(Modifier.width(8.dp))
        if (rating > 0) {
            Text(
                text = "$rating/5",
                style = MaterialTheme.typography.titleMedium
            )
        }
    }
}
