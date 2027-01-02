package com.kidzone.presentation.place.details

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExposedDropdownMenuBox
import androidx.compose.material3.ExposedDropdownMenuDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.MenuAnchorType
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import com.kidzone.R
import com.kidzone.domain.model.Amenity
import com.kidzone.domain.model.Place
import com.kidzone.domain.model.PlaceCategory
import com.kidzone.presentation.common.AmenitiesFlowGrid
import com.kidzone.presentation.common.RequiredFieldLabel
import com.kidzone.presentation.common.style
import com.kidzone.presentation.place.add.PLACE_DESCRIPTION_MAX_LENGTH
import com.kidzone.presentation.place.add.PLACE_NAME_MAX_LENGTH
import com.kidzone.ui.theme.readableOnSurface

private const val COMMENT_MAX_LENGTH = 500
private const val COMMENT_WARNING_LENGTH = 480

@OptIn(ExperimentalMaterial3Api::class)
@Suppress("FunctionNaming", "LongMethod")
@Composable
fun SuggestEditSheet(
    place: Place,
    onSubmit: (
        name: String,
        description: String,
        category: String,
        amenities: Set<String>,
        comment: String
    ) -> Unit,
    onDismiss: () -> Unit
) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)

    var name by remember { mutableStateOf(place.name) }
    var description by remember { mutableStateOf(place.description) }
    var selectedCategory by remember { mutableStateOf(place.category) }
    var selectedAmenities by remember { mutableStateOf(place.amenities) }
    var comment by remember { mutableStateOf("") }

    val originalAmenities = remember(place.amenities) { place.amenities }
    val hasChanges = name.trim() != place.name ||
        description.trim() != place.description ||
        selectedCategory != place.category ||
        selectedAmenities != originalAmenities
    val canSubmit = name.trim().isNotBlank() && comment.trim().isNotBlank() && hasChanges

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp)
                .heightIn(max = 700.dp)
                .verticalScroll(rememberScrollState())
        ) {
            Text(
                text = stringResource(R.string.suggest_edit),
                style = MaterialTheme.typography.titleLarge,
                fontWeight = FontWeight.SemiBold
            )
            Spacer(Modifier.height(4.dp))
            Text(
                text = stringResource(R.string.suggest_edit_subtitle),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )

            Spacer(Modifier.height(16.dp))

            OutlinedTextField(
                value = name,
                onValueChange = { name = it.take(PLACE_NAME_MAX_LENGTH) },
                label = { Text(stringResource(R.string.place_name_label)) },
                singleLine = true,
                supportingText = {
                    Text("${name.length}/$PLACE_NAME_MAX_LENGTH")
                },
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Words),
                modifier = Modifier.fillMaxWidth()
            )

            Spacer(Modifier.height(8.dp))

            OutlinedTextField(
                value = description,
                onValueChange = { description = it.take(PLACE_DESCRIPTION_MAX_LENGTH) },
                label = { Text(stringResource(R.string.place_description_label)) },
                minLines = 2,
                maxLines = 4,
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
                modifier = Modifier.fillMaxWidth()
            )

            Spacer(Modifier.height(8.dp))

            CategoryDropdownSuggest(
                selected = selectedCategory,
                onSelected = { category ->
                    selectedCategory = category
                    selectedAmenities = selectedAmenities
                        .filter { it in Amenity.forCategory(category) }
                        .toSet()
                }
            )

            Spacer(Modifier.height(12.dp))

            Text(
                text = stringResource(R.string.amenities_label),
                style = MaterialTheme.typography.titleSmall,
                fontWeight = FontWeight.SemiBold
            )
            Spacer(Modifier.height(8.dp))
            val applicable = remember(selectedCategory) {
                Amenity.forCategory(selectedCategory)
            }
            AmenitiesFlowGrid(
                amenities = applicable,
                selectedAmenities = selectedAmenities,
                onToggle = { amenity ->
                    selectedAmenities = if (amenity in selectedAmenities) {
                        selectedAmenities - amenity
                    } else {
                        selectedAmenities + amenity
                    }
                }
            )

            Spacer(Modifier.height(16.dp))

            OutlinedTextField(
                value = comment,
                onValueChange = { comment = it.take(COMMENT_MAX_LENGTH) },
                label = {
                    RequiredFieldLabel(
                        label = stringResource(R.string.suggest_edit_comment_label)
                    )
                },
                minLines = 4,
                maxLines = 7,
                supportingText = {
                    Text(
                        text = stringResource(
                            R.string.suggest_edit_comment_counter,
                            comment.length,
                            COMMENT_MAX_LENGTH
                        ),
                        color = if (comment.length >= COMMENT_WARNING_LENGTH) {
                            MaterialTheme.colorScheme.error
                        } else {
                            MaterialTheme.colorScheme.onSurfaceVariant
                        }
                    )
                },
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
                modifier = Modifier.fillMaxWidth()
            )

            Spacer(Modifier.height(16.dp))

            Button(
                onClick = {
                    onSubmit(
                        name,
                        description,
                        selectedCategory.name,
                        selectedAmenities.map { it.name }.toSet(),
                        comment.trim()
                    )
                },
                enabled = canSubmit,
                modifier = Modifier
                    .fillMaxWidth()
                    .height(48.dp)
            ) {
                Text(stringResource(R.string.submit_suggested_edit))
            }

            Spacer(Modifier.height(16.dp))
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun CategoryDropdownSuggest(
    selected: PlaceCategory,
    onSelected: (PlaceCategory) -> Unit
) {
    var expanded by remember { mutableStateOf(false) }
    val selectedStyle = selected.style

    ExposedDropdownMenuBox(
        expanded = expanded,
        onExpandedChange = { expanded = !expanded }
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
            modifier = Modifier
                .fillMaxWidth()
                .menuAnchor(MenuAnchorType.PrimaryNotEditable)
        )
        ExposedDropdownMenu(
            expanded = expanded,
            onDismissRequest = { expanded = false }
        ) {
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
