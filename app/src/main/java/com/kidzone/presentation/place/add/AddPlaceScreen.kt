@file:Suppress(
    "CyclomaticComplexMethod",
    "FunctionNaming",
    "LongMethod",
    "LongParameterList",
    "NestedBlockDepth"
)

package com.kidzone.presentation.place.add

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.AddAPhoto
import androidx.compose.material.icons.filled.CameraAlt
import androidx.compose.material.icons.filled.MyLocation
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExposedDropdownMenuBox
import androidx.compose.material3.ExposedDropdownMenuDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.MenuAnchorType
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.error
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.hilt.navigation.compose.hiltViewModel
import com.kidzone.R
import com.kidzone.domain.model.Amenity
import com.kidzone.domain.model.PlaceCategory
import com.kidzone.presentation.common.LocationActionIcon
import com.kidzone.presentation.common.NetworkStatus
import com.kidzone.presentation.common.OfflineAwareSubmitButton
import com.kidzone.presentation.common.computePhotoContentHash
import com.kidzone.presentation.common.computeRemotePhotoContentHash
import com.kidzone.presentation.common.createCameraImageUri
import com.kidzone.presentation.common.rememberHapticFeedback
import com.kidzone.presentation.common.rememberNetworkStatus
import com.kidzone.presentation.common.requestCameraPermissionOrOpenSettings
import com.kidzone.presentation.common.requestLocationPermissionOrOpenSettings
import com.kidzone.presentation.common.selectUniquePhotoUris
import com.kidzone.presentation.common.style
import com.kidzone.ui.theme.readableOnSurface
import com.kidzone.utils.GeoUtils
import com.kidzone.utils.UiText
import kotlinx.coroutines.launch

private val FORM_SECTION_GAP = 14.dp
private val FORM_VERTICAL_SPACING = 10.dp
private val SECTION_PADDING = 12.dp
private val PHOTO_THUMBNAIL_SIZE = 76.dp
private val COUNTER_ROW_HEIGHT = 20.dp
private const val LOCATION_FETCH_TIMEOUT_MS = 12_000L
private const val GEOCODE_TIMEOUT_MS = 4_000L
private const val PLACE_NAME_UI_MAX_LENGTH = 50
private const val PLACE_NAME_WARNING_LENGTH = 40
private const val PLACE_DESCRIPTION_UI_MAX_LENGTH = 500
private const val PLACE_DESCRIPTION_COUNTER_THRESHOLD = 400
private const val PLACE_DESCRIPTION_WARNING_LENGTH = 480
private const val NEARBY_VISIBLE_LIMIT = 5

/**
 * 🎯 Odpowiedzialności:
 * - Formularz dodawania nowego miejsca lub edycji istniejącego.
 * - Obsługa uploadu zdjęć oraz automatyczne wykrywanie duplikatów w okolicy.
 * - Walidacja pól oraz wybór lokalizacji na mapie.
 *
 * 📥 Wejście:
 * - [onSaved] callback po udanej operacji (z opcjonalnymi współrzędnymi dla focusu).
 * - [onBack] powrót bez zapisu.
 * - [onOpenExistingPlace] przejście do wykrytego duplikatu.
 *
 * 📤 Wyjście:
 * - Przesłanie danych miejsca do Firestore oraz powrót do poprzedniego ekranu.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AddPlaceScreen(
    onSaved: (newPlaceLat: Double?, newPlaceLng: Double?) -> Unit,
    onBack: () -> Unit,
    onOpenExistingPlace: (String) -> Unit,
    viewModel: AddPlaceViewModel = hiltViewModel()
) {
    val state by viewModel.uiState.collectAsState()
    val networkStatus by rememberNetworkStatus()
    val isOffline = networkStatus != NetworkStatus.AVAILABLE
    val context = LocalContext.current
    val coroutineScope = rememberCoroutineScope()
    val snackbarHostState = remember { SnackbarHostState() }
    val offlineSaveAction = stringResource(R.string.add_place_offline_save_action)
    val offlineHintShort = stringResource(R.string.add_place_offline_hint_short)
    val haptic = rememberHapticFeedback()

    var locationPermissionGranted by remember { mutableStateOf(hasLocationPermission(context)) }
    var locationServiceEnabled by remember { mutableStateOf(isLocationServiceEnabled(context)) }

    LaunchedEffect(state.isSaved) {
        if (state.isSaved) {
            haptic.success()
            if (state.shouldRequestReview) {
                val activity = context as? android.app.Activity
                if (activity != null) {
                    com.kidzone.review.InAppReviewManager(context).launchReviewFlow(activity)
                }
                viewModel.consumeReviewRequest()
            }
            onSaved(state.savedNewLatitude, state.savedNewLongitude)
        }
    }

    LaunchedEffect(state.photoDuplicateMessage) {
        val msg = state.photoDuplicateMessage
        if (msg != null) {
            snackbarHostState.showSnackbar(msg.asString(context))
            viewModel.consumePhotoDuplicateMessage()
        }
    }

    val locationSettingsLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.StartActivityForResult()
    ) {
        locationPermissionGranted = hasLocationPermission(context)
        locationServiceEnabled = isLocationServiceEnabled(context)
        if (locationPermissionGranted && locationServiceEnabled) {
            coroutineScope.launch { fetchAndSetLocation(context, viewModel) }
        }
    }

    val locationPermissionLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.RequestPermission()
    ) { granted ->
        locationPermissionGranted = granted || hasLocationPermission(context)
        locationServiceEnabled = isLocationServiceEnabled(context)
        when {
            !locationPermissionGranted -> viewModel.onLocationError(
                UiText.StringResource(R.string.location_permission_denied)
            )

            !locationServiceEnabled -> locationSettingsLauncher.launch(
                Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS)
            )

            else -> coroutineScope.launch { fetchAndSetLocation(context, viewModel) }
        }
    }

    var photoHashSet by remember { mutableStateOf(setOf<String>()) }
    var placeHashesReady by remember { mutableStateOf(!state.isEditMode) }

    LaunchedEffect(state.existingPhotoUrls) {
        if (state.existingPhotoUrls.isNotEmpty() && photoHashSet.isEmpty()) {
            val hashes = mutableSetOf<String>()
            for (url in state.existingPhotoUrls) {
                val hash = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
                    computeRemotePhotoContentHash(url)
                }
                if (hash != null) hashes.add(hash)
            }
            if (hashes.isNotEmpty()) photoHashSet = photoHashSet + hashes
        }
        placeHashesReady = true
    }

    val duplicatePhotoError = stringResource(R.string.duplicate_photo_error)
    val availablePlacePhotoSlots = (
            MAX_PLACE_PHOTOS - (state.existingPhotoUrls.size + state.photoUris.size)
            ).coerceAtLeast(0)

    fun addPickedPlacePhotos(uris: List<Uri>) {
        if (uris.isNotEmpty()) {
            val available = MAX_PLACE_PHOTOS - (state.existingPhotoUrls.size + state.photoUris.size)
            if (available <= 0) return

            val selection = selectUniquePhotoUris(
                context = context,
                uris = uris,
                availableSlots = available,
                knownHashes = photoHashSet
            )
            photoHashSet = photoHashSet + selection.acceptedHashes
            if (selection.acceptedUris.isNotEmpty()) viewModel.addPhotos(selection.acceptedUris)
            if (selection.duplicatesFound > 0) {
                coroutineScope.launch { snackbarHostState.showSnackbar(duplicatePhotoError) }
            }
        }
    }

    val photoPickerLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.PickMultipleVisualMedia(
            availablePlacePhotoSlots.coerceAtLeast(2)
        )
    ) { uris ->
        addPickedPlacePhotos(uris)
    }
    val singlePhotoPickerLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.PickVisualMedia()
    ) { uri ->
        if (uri != null) addPickedPlacePhotos(listOf(uri))
    }

    var placeCameraUriString by rememberSaveable { mutableStateOf<String?>(null) }
    val placeCameraLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.TakePicture()
    ) { success ->
        val uri = placeCameraUriString?.let(Uri::parse)
        if (success && uri != null) {
            val hash = computePhotoContentHash(context, uri)
            if (hash == null || hash !in photoHashSet) {
                if (hash != null) photoHashSet = photoHashSet + hash
                viewModel.addPhotos(listOf(uri))
            } else {
                coroutineScope.launch { snackbarHostState.showSnackbar(duplicatePhotoError) }
            }
        }
        placeCameraUriString = null
    }

    val cameraUnavailable = stringResource(R.string.camera_unavailable)
    fun launchPlaceCamera() {
        val uri = createCameraImageUri(context, "place_camera_")
        if (uri == null) {
            coroutineScope.launch { snackbarHostState.showSnackbar(cameraUnavailable) }
            return
        }
        placeCameraUriString = uri.toString()
        runCatching { placeCameraLauncher.launch(uri) }.onFailure {
            placeCameraUriString = null
            coroutineScope.launch { snackbarHostState.showSnackbar(cameraUnavailable) }
        }
    }

    val cameraAccessDenied = stringResource(R.string.camera_access_denied)

    val placeCameraPermissionLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.RequestPermission()
    ) { granted ->
        if (granted) {
            launchPlaceCamera()
        } else {
            coroutineScope.launch {
                snackbarHostState.showSnackbar(cameraAccessDenied)
            }
        }
    }

    fun handleLocationClick() {
        locationPermissionGranted = hasLocationPermission(context)
        locationServiceEnabled = isLocationServiceEnabled(context)

        when {
            !locationPermissionGranted -> {
                requestLocationPermissionOrOpenSettings(
                    context = context,
                    requestPermission = {
                        locationPermissionLauncher.launch(
                            Manifest.permission.ACCESS_FINE_LOCATION
                        )
                    }
                )
            }

            !locationServiceEnabled -> {
                locationSettingsLauncher.launch(
                    Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS)
                )
            }

            else -> {
                coroutineScope.launch {
                    fetchAndSetLocation(context, viewModel)
                }
            }
        }
    }

    fun handleSaveClick() {
        if (isOffline) return

        viewModel.save(isOffline = false)
    }

    val saveHintRes = when {
        isOffline -> null
        state.isSaving || state.isLoadingPlace -> null
        !state.isFormValid && state.name.isBlank() &&
                (state.latitude == null || state.longitude == null) ->
            R.string.add_place_save_hint_name_and_location

        !state.isFormValid && state.name.isBlank() -> R.string.add_place_save_hint_name
        !state.isFormValid && (state.latitude == null || state.longitude == null) ->
            R.string.add_place_save_hint_location

        else -> null
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = {
                    Text(
                        text = if (state.isEditMode) stringResource(R.string.edit_place_title)
                        else stringResource(R.string.add_place)
                    )
                },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(
                            Icons.AutoMirrored.Filled.ArrowBack,
                            contentDescription = stringResource(R.string.back)
                        )
                    }
                }
            )
        },
        bottomBar = {
            Surface(
                modifier = Modifier
                    .fillMaxWidth()
                    .navigationBarsPadding(),
                tonalElevation = 3.dp,
                color = MaterialTheme.colorScheme.surface
            ) {
                Column(
                    modifier = Modifier.padding(horizontal = 16.dp, vertical = 10.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                    horizontalAlignment = Alignment.CenterHorizontally
                ) {
                    OfflineAwareSubmitButton(
                        label = if (state.isEditMode) {
                            stringResource(R.string.update_place_action)
                        } else {
                            stringResource(R.string.save_place_action)
                        },
                        onClick = ::handleSaveClick,
                        isOffline = isOffline,
                        enabled = !state.isLoadingPlace && state.isFormValid,
                        isLoading = state.isSaving,
                        offlineLabel = offlineSaveAction,
                        offlineHint = offlineHintShort,
                        modifier = Modifier.fillMaxWidth()
                    )

                    saveHintRes?.let { hintRes ->
                        Text(
                            text = stringResource(hintRes),
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
            }
        },
        snackbarHost = { SnackbarHost(snackbarHostState) }
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .padding(horizontal = 16.dp, vertical = 12.dp)
                .verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(FORM_SECTION_GAP)
        ) {
            val nameHasError = state.hasTriedToSave && state.name.isBlank()
            val nameLength = state.name.length
            val showNameCounter = nameLength > 0
            val nameWarning = nameLength >= PLACE_NAME_WARNING_LENGTH
            val nameLimitReached = nameLength >= PLACE_NAME_UI_MAX_LENGTH
            val descriptionLength = state.description.length
            val showDescriptionCounter = descriptionLength >= PLACE_DESCRIPTION_COUNTER_THRESHOLD
            val descriptionWarning = descriptionLength >= PLACE_DESCRIPTION_WARNING_LENGTH
            val descriptionLimitReached = descriptionLength >= PLACE_DESCRIPTION_UI_MAX_LENGTH
            val hasCoordinates = state.latitude != null && state.longitude != null
            val addressHelper = when {
                !locationPermissionGranted -> stringResource(R.string.add_place_location_permission_helper)
                !locationServiceEnabled -> stringResource(R.string.add_place_location_gps_helper)
                !hasCoordinates -> stringResource(R.string.add_place_location_ready_helper)
                else -> null
            }

            FormSection(title = stringResource(R.string.add_place_basics_section_title)) {
                OutlinedTextField(
                    value = state.name,
                    onValueChange = { viewModel.onNameChange(it.take(PLACE_NAME_UI_MAX_LENGTH)) },
                    label = { RequiredFieldLabel(stringResource(R.string.place_name_label)) },
                    singleLine = true,
                    supportingText = if (nameHasError || showNameCounter) {
                        {
                            CharacterCounterRow(
                                count = nameLength,
                                max = PLACE_NAME_UI_MAX_LENGTH,
                                limitReached = nameLimitReached,
                                showLimitMessage = nameLimitReached,
                                requiredMessage = stringResource(R.string.field_required).takeIf { nameHasError }
                            )
                        }
                    } else null,
                    isError = nameHasError || nameWarning,
                    enabled = !state.isSaving,
                    keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Words),
                    modifier = Modifier
                        .fillMaxWidth()
                        .semantics {
                            if (nameHasError) error(context.getString(R.string.field_required))
                        }
                )

                OutlinedTextField(
                    value = state.description,
                    onValueChange = {
                        viewModel.onDescriptionChange(
                            it.take(
                                PLACE_DESCRIPTION_UI_MAX_LENGTH
                            )
                        )
                    },
                    label = { Text(stringResource(R.string.place_description_label)) },
                    minLines = 2,
                    maxLines = 5,
                    supportingText = if (showDescriptionCounter) {
                        {
                            CharacterCounterRow(
                                count = descriptionLength,
                                max = PLACE_DESCRIPTION_UI_MAX_LENGTH,
                                limitReached = descriptionLimitReached,
                                showLimitMessage = descriptionLimitReached
                            )
                        }
                    } else null,
                    isError = descriptionWarning,
                    enabled = !state.isSaving,
                    keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
                    modifier = Modifier.fillMaxWidth()
                )

                CategoryDropdown(
                    selected = state.category,
                    onSelected = viewModel::onCategoryChange,
                    enabled = !state.isSaving
                )
            }

            FormSection(title = stringResource(R.string.add_place_location_section_title)) {
                LocationSection(
                    latitude = state.latitude,
                    longitude = state.longitude,
                    isFetching = state.isFetchingLocation,
                    hasLocationPermission = locationPermissionGranted,
                    isLocationEnabled = locationServiceEnabled,
                    onClickFetch = ::handleLocationClick,
                    enabled = !state.isSaving
                )

                if (state.nearbyPlaces.isNotEmpty()) {
                    NearbyPlacesList(
                        places = state.nearbyPlaces,
                        onOpenPlace = onOpenExistingPlace
                    )
                }

                AddressReadOnlyCard(address = state.address, helperText = addressHelper)
            }

            FormSection(title = stringResource(R.string.add_place_details_section_title)) {
                Text(
                    text = stringResource(R.string.add_place_amenities_count, state.amenities.size),
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.SemiBold
                )
                com.kidzone.presentation.common.AmenitiesFlowGrid(
                    amenities = remember(state.category) { Amenity.forCategory(state.category) },
                    selectedAmenities = state.amenities,
                    onToggle = viewModel::toggleAmenity,
                    enabled = !state.isSaving
                )

                state.errorMessage?.let { msg ->
                    Text(
                        text = msg.asString(),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }
                    )
                }

                PhotosSection(
                    existingPhotoUrls = state.existingPhotoUrls,
                    photoUris = state.photoUris,
                    canAddMorePhotos = state.canAddMorePhotos,
                    isSaving = state.isSaving,
                    placeHashesReady = placeHashesReady,
                    onPickFromGallery = {
                        val request = PickVisualMediaRequest(
                            ActivityResultContracts.PickVisualMedia.ImageOnly
                        )
                        when {
                            availablePlacePhotoSlots <= 0 -> Unit
                            availablePlacePhotoSlots == 1 -> singlePhotoPickerLauncher.launch(
                                request
                            )

                            else -> photoPickerLauncher.launch(request)
                        }
                    },
                    onTakePhoto = {
                        val hasPerm = ContextCompat.checkSelfPermission(
                            context,
                            Manifest.permission.CAMERA
                        ) == PackageManager.PERMISSION_GRANTED

                        if (hasPerm) {
                            launchPlaceCamera()
                        } else {
                            requestCameraPermissionOrOpenSettings(
                                context = context,
                                requestPermission = {
                                    placeCameraPermissionLauncher.launch(
                                        Manifest.permission.CAMERA
                                    )
                                }
                            )
                        }
                    },
                    onRemoveExisting = { index ->
                        val removedUrl = state.existingPhotoUrls[index]
                        viewModel.removeExistingPhoto(index)
                        coroutineScope.launch {
                            val hash =
                                kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
                                    computeRemotePhotoContentHash(removedUrl)
                                }
                            if (hash != null) photoHashSet = photoHashSet - hash
                        }
                    },
                    onRemoveNew = { index ->
                        val removedUri = state.photoUris[index]
                        val hash = computePhotoContentHash(context, removedUri)
                        viewModel.removeNewPhoto(index)
                        if (hash != null) photoHashSet = photoHashSet - hash
                    }
                )

                if (state.isUploadingPhotos) {
                    LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
                    Text(
                        text = stringResource(R.string.uploading_photos),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }
        }
    }

    val duplicateCandidate = state.duplicateCandidate
    if (state.showDuplicateWarning && duplicateCandidate != null) {
        DuplicateWarningDialog(
            candidate = duplicateCandidate,
            onConfirm = viewModel::confirmSaveDespiteDuplicate,
            onDismiss = viewModel::dismissDuplicateWarning
        )
    }
}

@Composable
private fun CharacterCounterRow(
    count: Int,
    max: Int,
    limitReached: Boolean,
    showLimitMessage: Boolean,
    requiredMessage: String? = null
) {
    val color = when {
        requiredMessage != null || limitReached -> MaterialTheme.colorScheme.error
        else -> MaterialTheme.colorScheme.onSurfaceVariant
    }

    Box(
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = COUNTER_ROW_HEIGHT),
        contentAlignment = Alignment.CenterStart
    ) {
        when {
            requiredMessage != null -> {
                Text(
                    text = requiredMessage,
                    style = MaterialTheme.typography.labelSmall,
                    color = color,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis
                )
            }

            else -> {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = "$count/$max",
                        style = MaterialTheme.typography.labelSmall,
                        color = color,
                        maxLines = 1
                    )
                    if (showLimitMessage) {
                        Text(
                            text = " | ",
                            style = MaterialTheme.typography.labelSmall,
                            color = color,
                            maxLines = 1
                        )
                        Text(
                            text = stringResource(R.string.add_place_limit_reached_hint),
                            style = MaterialTheme.typography.labelSmall,
                            color = color,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun FormSection(
    title: String,
    content: @Composable () -> Unit
) {
    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(18.dp),
        color = MaterialTheme.colorScheme.surface,
        tonalElevation = 1.dp
    ) {
        Column(
            modifier = Modifier
                .padding(SECTION_PADDING)
                .animateContentSize(),
            verticalArrangement = Arrangement.spacedBy(FORM_VERTICAL_SPACING),
            content = {
                Text(
                    text = title,
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold
                )
                content()
            }
        )
    }
}

private suspend fun fetchAndSetLocation(
    context: android.content.Context,
    viewModel: AddPlaceViewModel
) {
    viewModel.onFetchingLocationStart()

    if (!isLocationServiceEnabled(context)) {
        viewModel.onLocationError(UiText.StringResource(R.string.error_location_service_disabled))
        return
    }

    try {
        val coords = kotlinx.coroutines.withTimeoutOrNull(LOCATION_FETCH_TIMEOUT_MS) {
            fetchCurrentLocation(context)
        }

        if (coords == null) {
            viewModel.onLocationError(UiText.StringResource(R.string.error_location_timeout))
            return
        }

        val address = kotlinx.coroutines.withTimeoutOrNull(GEOCODE_TIMEOUT_MS) {
            runCatching {
                reverseGeocode(context, coords.first, coords.second)
            }.getOrNull()
        }

        viewModel.onLocationFetched(coords.first, coords.second, address)
    } catch (e: Exception) {
        viewModel.onLocationError(UiText.StringResource(R.string.error_location_timeout))
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun CategoryDropdown(
    selected: PlaceCategory,
    onSelected: (PlaceCategory) -> Unit,
    enabled: Boolean
) {
    var expanded by remember { mutableStateOf(false) }
    val selectedStyle = selected.style

    ExposedDropdownMenuBox(
        expanded = expanded,
        onExpandedChange = { if (enabled) expanded = !expanded }
    ) {
        OutlinedTextField(
            value = stringResource(selected.labelRes),
            onValueChange = {},
            readOnly = true,
            label = { Text(stringResource(R.string.category_label)) },
            leadingIcon = {
                Icon(
                    imageVector = selectedStyle.icon,
                    contentDescription = null,
                    tint = selectedStyle.color.readableOnSurface()
                )
            },
            trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(expanded = expanded) },
            enabled = enabled,
            modifier = Modifier
                .fillMaxWidth()
                .menuAnchor(MenuAnchorType.PrimaryNotEditable)
        )
        ExposedDropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
            PlaceCategory.entries.forEach { category ->
                val style = category.style
                DropdownMenuItem(
                    text = { Text(stringResource(category.labelRes)) },
                    leadingIcon = {
                        Icon(
                            imageVector = style.icon,
                            contentDescription = null,
                            tint = style.color.readableOnSurface()
                        )
                    },
                    onClick = {
                        onSelected(category)
                        expanded = false
                    }
                )
            }
        }
    }
}

@Composable
private fun LocationSection(
    latitude: Double?,
    longitude: Double?,
    isFetching: Boolean,
    hasLocationPermission: Boolean,
    isLocationEnabled: Boolean,
    onClickFetch: () -> Unit,
    enabled: Boolean
) {
    val isReady = hasLocationPermission && isLocationEnabled
    Column(modifier = Modifier.fillMaxWidth()) {
        OutlinedButton(
            onClick = onClickFetch,
            enabled = enabled && !isFetching,
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = 44.dp)
        ) {
            if (isFetching) {
                CircularProgressIndicator(modifier = Modifier.size(18.dp), strokeWidth = 2.dp)
                Spacer(Modifier.size(8.dp))
                Text(stringResource(R.string.add_place_fetching_location))
            } else {
                LocationActionIcon(isReady = isReady)
                Spacer(Modifier.size(8.dp))
                Text(
                    text = when {
                        !hasLocationPermission -> stringResource(R.string.add_place_allow_location)
                        !isLocationEnabled -> stringResource(R.string.gps_disabled_title)
                        latitude != null && longitude != null -> stringResource(R.string.update_location_action)
                        else -> stringResource(R.string.fetch_location_action)
                    }
                )
            }
        }
        if (latitude != null && longitude != null) {
            Spacer(Modifier.height(4.dp))
            Text(
                text = stringResource(R.string.gps_coordinates_format, latitude, longitude),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
    }
}

@Composable
private fun RequiredFieldLabel(text: String) {
    val errorColor = MaterialTheme.colorScheme.error
    Text(buildAnnotatedString {
        append(text)
        withStyle(SpanStyle(color = errorColor)) { append(" *") }
    })
}

@Composable
@Suppress("FunctionNaming")
private fun AddressReadOnlyCard(address: String, helperText: String? = null) {
    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = MaterialTheme.shapes.medium,
        tonalElevation = 0.dp,
        color = MaterialTheme.colorScheme.surfaceContainerLow
    ) {
        Row(
            modifier = Modifier.padding(12.dp),
            verticalAlignment = Alignment.Top,
            horizontalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Icon(
                imageVector = Icons.Filled.MyLocation,
                contentDescription = null,
                tint = MaterialTheme.colorScheme.primary,
                modifier = Modifier.size(20.dp)
            )
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(
                    text = stringResource(R.string.address_label),
                    style = MaterialTheme.typography.labelLarge,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                Text(
                    text = when {
                        address.isNotBlank() -> com.kidzone.utils.AddressUtils.formatDisplayAddress(
                            address
                        )

                        helperText != null -> helperText
                        else -> stringResource(R.string.address_auto_placeholder)
                    },
                    style = MaterialTheme.typography.bodyMedium,
                    fontWeight = FontWeight.Medium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }
    }
}

@Composable
private fun PhotosSection(
    existingPhotoUrls: List<String>,
    photoUris: List<Uri>,
    canAddMorePhotos: Boolean,
    isSaving: Boolean,
    placeHashesReady: Boolean,
    onPickFromGallery: () -> Unit,
    onTakePhoto: () -> Unit,
    onRemoveExisting: (Int) -> Unit,
    onRemoveNew: (Int) -> Unit
) {
    Text(
        text = stringResource(R.string.photos_with_count, photoUris.size + existingPhotoUrls.size),
        style = MaterialTheme.typography.titleSmall,
        fontWeight = FontWeight.SemiBold
    )

    if (existingPhotoUrls.isNotEmpty() || photoUris.isNotEmpty()) {
        LazyRow(
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            modifier = Modifier.fillMaxWidth()
        ) {
            itemsIndexed(existingPhotoUrls) { index, url ->
                com.kidzone.presentation.common.KidZonePhotoThumbnail(
                    model = url,
                    onRemove = { onRemoveExisting(index) },
                    enabled = !isSaving,
                    size = PHOTO_THUMBNAIL_SIZE
                )
            }
            itemsIndexed(photoUris) { index, uri ->
                com.kidzone.presentation.common.KidZonePhotoThumbnail(
                    model = uri,
                    onRemove = { onRemoveNew(index) },
                    enabled = !isSaving,
                    size = PHOTO_THUMBNAIL_SIZE
                )
            }
        }
    }

    if (canAddMorePhotos) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            OutlinedButton(
                onClick = onPickFromGallery,
                enabled = !isSaving && placeHashesReady,
                contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp),
                modifier = Modifier.weight(1f)
            ) {
                Icon(
                    Icons.Filled.AddAPhoto,
                    contentDescription = null,
                    modifier = Modifier.size(18.dp)
                )
                Spacer(Modifier.width(6.dp))
                Text(stringResource(R.string.gallery))
            }
            OutlinedButton(
                onClick = onTakePhoto,
                enabled = !isSaving && placeHashesReady,
                contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp),
                modifier = Modifier.weight(1f)
            ) {
                Icon(
                    Icons.Filled.CameraAlt,
                    contentDescription = null,
                    modifier = Modifier.size(18.dp)
                )
                Spacer(Modifier.width(6.dp))
                Text(stringResource(R.string.camera))
            }
        }
    }
}

@Composable
private fun NearbyPlacesList(
    places: List<AddPlaceViewModel.NearbyPlace>,
    onOpenPlace: (String) -> Unit
) {
    val visiblePlaces = places.take(NEARBY_VISIBLE_LIMIT)
    val hiddenCount = places.size - visiblePlaces.size

    Surface(
        modifier = Modifier.fillMaxWidth(),
        color = MaterialTheme.colorScheme.surfaceContainerLow,
        shape = MaterialTheme.shapes.medium
    ) {
        Column(modifier = Modifier.padding(12.dp)) {
            Text(
                text = stringResource(R.string.nearby_places_label),
                style = MaterialTheme.typography.labelLarge,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
            Spacer(Modifier.height(6.dp))
            visiblePlaces.forEach { place ->
                val style = place.category.style
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable { onOpenPlace(place.id) }
                        .padding(vertical = 4.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Icon(
                        imageVector = style.icon,
                        contentDescription = stringResource(R.string.category_label),
                        tint = style.color.readableOnSurface(),
                        modifier = Modifier.size(16.dp)
                    )
                    Spacer(Modifier.size(6.dp))
                    Text(
                        text = place.name,
                        style = MaterialTheme.typography.bodySmall,
                        modifier = Modifier.weight(1f),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    Text(
                        text = "${place.distanceMeters}m",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.primary
                    )
                    Spacer(Modifier.width(4.dp))
                    Text(
                        text = "›",
                        style = MaterialTheme.typography.labelLarge,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }
            if (hiddenCount > 0) {
                Text(
                    text = stringResource(R.string.add_place_more_nearby_count, hiddenCount),
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(top = 4.dp)
                )
            }
        }
    }
}

@Composable
private fun DuplicateWarningDialog(
    candidate: AddPlaceViewModel.NearbyPlace,
    onConfirm: () -> Unit,
    onDismiss: () -> Unit
) {
    val style = candidate.category.style
    androidx.compose.material3.AlertDialog(
        onDismissRequest = onDismiss,
        icon = { Icon(imageVector = style.icon, contentDescription = null, tint = style.color.readableOnSurface()) },
        title = { Text(stringResource(R.string.duplicate_warning_title)) },
        text = {
            Text(
                text = stringResource(
                    R.string.duplicate_warning_message,
                    candidate.distanceMeters,
                    candidate.name,
                    stringResource(candidate.category.labelRes)
                ),
                modifier = Modifier.verticalScroll(rememberScrollState())
            )
        },
        confirmButton = { Button(onClick = onConfirm) { Text(stringResource(R.string.duplicate_warning_confirm)) } },
        dismissButton = { OutlinedButton(onClick = onDismiss) { Text(stringResource(R.string.cancel)) } }
    )
}
