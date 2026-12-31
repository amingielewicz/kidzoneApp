@file:Suppress("FunctionNaming", "TooManyFunctions")

package com.kidzone.presentation.ranking

import androidx.compose.animation.AnimatedContentScope
import androidx.compose.animation.ExperimentalSharedTransitionApi
import androidx.compose.animation.SharedTransitionScope
import androidx.compose.foundation.background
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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.EmojiEvents
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.filled.Person
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.PrimaryTabRow
import androidx.compose.material3.Tab
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import coil.compose.AsyncImage
import com.kidzone.domain.model.Place
import com.kidzone.domain.model.User
import com.kidzone.presentation.common.BadgesIconRow
import com.kidzone.presentation.common.CategoryBadge
import com.kidzone.presentation.common.CategoryIcon
import com.kidzone.presentation.common.EmptyState
import com.kidzone.presentation.common.KidZoneCard
import com.kidzone.presentation.common.KidZoneDropdownMenuItem
import com.kidzone.presentation.common.PlaceRatingStatus
import com.kidzone.presentation.common.KidZoneSpacing
import com.kidzone.presentation.common.ReportUserDialog
import com.kidzone.presentation.common.ReportUserViewModel
import com.kidzone.presentation.common.ReportedUser
import com.kidzone.presentation.common.UserBadge
import com.kidzone.presentation.common.chronologicalOrder
import com.kidzone.presentation.common.shimmerEffect
import com.kidzone.R
import com.kidzone.presentation.common.KidZoneRankingColors

private const val RANKING_SWIPE_THRESHOLD_PX = 80f
private const val PLACEHOLDER_AVATAR_BLUE = 0xFF42A5F5
private const val PLACEHOLDER_AVATAR_ICON_BLUE = 0xFFE3F2FD

/**
 * 🎯 Odpowiedzialności:
 * - Wyświetlanie globalnych rankingów najlepiej ocenianych miejsc oraz najaktywniejszych rodziców.
 * - Obsługa przełączania zakładek rankingu oraz nawigacji do szczegółów liderów.
 *
 * 📥 Wejście:
 * - [onOpenPlaceDetails] nawigacja do miejsca z rankingu.
 * - [initialTab] wybór startowej zakładki (Miejsca / Rodzice).
 *
 * 📤 Wyjście:
 * - Zdarzenia wyboru elementów rankingu.
 */
@OptIn(ExperimentalMaterial3Api::class, ExperimentalSharedTransitionApi::class)
@Composable
@Suppress("LongMethod", "CyclomaticComplexMethod", "LongParameterList")
fun RankingScreen(
    onOpenPlaceDetails: (placeId: String, source: String?) -> Unit,
    initialTab: String = "",
    viewModel: RankingViewModel = hiltViewModel(),
    reportUserViewModel: ReportUserViewModel = hiltViewModel(),
    sharedTransitionScope: SharedTransitionScope? = null,
    animatedContentScope: AnimatedContentScope? = null
) {
    val state by viewModel.uiState.collectAsState()
    val currentUserId by reportUserViewModel.currentUserId.collectAsState()
    var userToReport by remember { mutableStateOf<ReportedUser?>(null) }

    ReportUserDialog(
        user = userToReport,
        onDismiss = { userToReport = null },
        viewModel = reportUserViewModel
    )

    val placesListState = rememberLazyListState()
    val usersListState = rememberLazyListState()

    val networkStatus by com.kidzone.presentation.common.rememberNetworkStatus()
    var previousNetworkStatus by androidx.compose.runtime.remember { androidx.compose.runtime.mutableStateOf(networkStatus) }
    androidx.compose.runtime.LaunchedEffect(networkStatus) {
        if (previousNetworkStatus == com.kidzone.presentation.common.NetworkStatus.UNAVAILABLE
            && networkStatus == com.kidzone.presentation.common.NetworkStatus.AVAILABLE
        ) {
            viewModel.refresh()
        }
        previousNetworkStatus = networkStatus
    }

    var selectedTab by rememberSaveable { mutableIntStateOf(0) }
    androidx.compose.runtime.LaunchedEffect(initialTab) {
        selectedTab = when (initialTab) {
            "users" -> 1
            "places" -> 0
            else -> selectedTab
        }
    }

    Column(modifier = Modifier.fillMaxSize()) {
        PrimaryTabRow(selectedTabIndex = selectedTab) {
            Tab(
                selected = selectedTab == 0,
                onClick = { selectedTab = 0 },
                text = { Text(stringResource(R.string.ranking_tab_places)) },
                icon = { Icon(Icons.Filled.EmojiEvents, contentDescription = null) }
            )
            Tab(
                selected = selectedTab == 1,
                onClick = { selectedTab = 1 },
                text = { Text(stringResource(R.string.ranking_tab_users)) },
                icon = { Icon(Icons.Filled.Person, contentDescription = null) }
            )
        }

        when {
            state.isLoading && state.topPlaces.isEmpty() && state.topUsers.isEmpty() -> {
                RankingSkeleton()
            }

            state.errorMessage != null && state.topPlaces.isEmpty() && state.topUsers.isEmpty() -> {
                FullScreenCentered {
                    Text(
                        text = state.errorMessage!!.asString(),
                        color = MaterialTheme.colorScheme.error,
                        style = MaterialTheme.typography.bodyMedium
                    )
                }
            }

            else -> {
                PullToRefreshBox(
                    isRefreshing = state.isLoading,
                    onRefresh = { viewModel.refresh(forceShowLoading = true) },
                    modifier = Modifier
                        .fillMaxSize()
                        .pointerInput(selectedTab) {
                            var dragDistance = 0f
                            detectHorizontalDragGestures(
                                onDragEnd = {
                                    when {
                                        dragDistance <= -RANKING_SWIPE_THRESHOLD_PX &&
                                            selectedTab == 0 -> selectedTab = 1
                                        dragDistance >= RANKING_SWIPE_THRESHOLD_PX &&
                                            selectedTab == 1 -> selectedTab = 0
                                    }
                                    dragDistance = 0f
                                },
                                onDragCancel = { dragDistance = 0f },
                                onHorizontalDrag = { _, dragAmount ->
                                    dragDistance += dragAmount
                                }
                            )
                        }
                ) {
                    when (selectedTab) {
                        0 -> TopPlacesList(
                            places = state.topPlaces,
                            onOpenPlaceDetails = { onOpenPlaceDetails(it, "ranking") },
                            sharedTransitionScope = sharedTransitionScope,
                            animatedContentScope = animatedContentScope,
                            lazyListState = placesListState
                        )
                        else -> TopUsersList(
                            users = state.topUsers,
                            badgesByUserId = state.userBadges,
                            currentUserId = currentUserId,
                            onReportUser = { userToReport = ReportedUser(it.id, it.name) },
                            lazyListState = usersListState
                        )
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalSharedTransitionApi::class)
@Composable
private fun TopPlacesList(
    places: List<Place>,
    onOpenPlaceDetails: (placeId: String) -> Unit,
    sharedTransitionScope: SharedTransitionScope? = null,
    animatedContentScope: AnimatedContentScope? = null,
    lazyListState: LazyListState = rememberLazyListState()
) {
    if (places.isEmpty()) {
        EmptyState(
            icon = Icons.Filled.EmojiEvents,
            title = stringResource(R.string.ranking_empty_places_title),
            message = stringResource(R.string.ranking_empty_places_message)
        )
        return
    }

    LazyColumn(
        state = lazyListState,
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        items(items = places, key = { "ranking_${it.id}" }) { place ->
            val position = places.indexOf(place) + 1
            TopPlaceCard(
                position = position,
                place = place,
                onClick = { onOpenPlaceDetails(place.id) },
                sharedTransitionScope = sharedTransitionScope,
                animatedContentScope = animatedContentScope
            )
        }
    }
}

@Composable
private fun TopUsersList(
    users: List<User>,
    badgesByUserId: Map<String, List<UserBadge>>,
    currentUserId: String?,
    onReportUser: (User) -> Unit,
    lazyListState: LazyListState = rememberLazyListState()
) {
    if (users.isEmpty()) {
        EmptyState(
            icon = Icons.Filled.Person,
            title = stringResource(R.string.ranking_empty_users_title),
            message = stringResource(R.string.ranking_empty_users_message)
        )
        return
    }

    LazyColumn(
        state = lazyListState,
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item {
            Text(
                text = stringResource(R.string.ranking_badges_hint),
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.78f),
                modifier = Modifier.padding(bottom = 4.dp)
            )
        }
        items(items = users, key = { it.id }) { user ->
            val position = users.indexOf(user) + 1
            val badges = badgesByUserId[user.id].orEmpty()
            TopUserCard(
                position = position,
                user = user,
                badges = badges,
                onReport = if (currentUserId != null && user.id != currentUserId) {
                    { onReportUser(user) }
                } else null
            )
        }
    }
}

@OptIn(ExperimentalSharedTransitionApi::class)
@Composable
private fun TopPlaceCard(
    position: Int,
    place: Place,
    onClick: () -> Unit,
    sharedTransitionScope: SharedTransitionScope? = null,
    animatedContentScope: AnimatedContentScope? = null
) {
    val categoryLabel = stringResource(place.category.labelRes)
    val addressLabel = place.address.takeIf { it.isNotBlank() }?.let {
        ", ${stringResource(R.string.address_prefix, it)}"
    }.orEmpty()
    val desc = stringResource(
        R.string.ranking_place_content_description,
        position,
        place.name,
        categoryLabel,
        addressLabel,
        place.averageRating,
        place.reviewsCount
    )
    val openDetailsLabel = stringResource(R.string.map_open_place_details_label)

    val cardModifier = Modifier
            .fillMaxWidth()
            .semantics(mergeDescendants = true) {
                contentDescription = desc
            }
            .clickable(
                onClickLabel = openDetailsLabel,
                role = Role.Button,
                onClick = onClick
            )

    KidZoneCard(modifier = cardModifier) {
        TopPlaceCardContent(
            position = position,
            place = place,
            sharedTransitionScope = sharedTransitionScope,
            animatedContentScope = animatedContentScope
        )
    }
}

@OptIn(ExperimentalSharedTransitionApi::class)
@Composable
private fun TopPlaceCardContent(
    position: Int,
    place: Place,
    sharedTransitionScope: SharedTransitionScope? = null,
    animatedContentScope: AnimatedContentScope? = null
) {
        Row(
            modifier = Modifier.padding(14.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            PositionMedal(position = position)
            Spacer(Modifier.width(12.dp))

            CategoryIcon(
                category = place.category,
                animationKey = "ranking_place_icon_${place.id}",
                sharedTransitionScope = sharedTransitionScope,
                animatedContentScope = animatedContentScope,
                size = 28.dp,
                iconSize = 18.dp
            )

            Spacer(Modifier.width(12.dp))
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = place.name,
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold, maxLines = 2,
                    overflow = TextOverflow.Ellipsis
                )
                if (place.address.isNotBlank()) {
                    Spacer(Modifier.height(KidZoneSpacing.GapTiny))
                    Text(
                        text = place.address,
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 2
                    )
                }
                Spacer(Modifier.height(KidZoneSpacing.GapSmall))
                CategoryBadge(category = place.category)
            }
            Spacer(Modifier.width(8.dp))
            PlaceRatingStatus(place = place, iconSize = 18.dp)
        }
}

@Composable
private fun TopUserCard(
    position: Int,
    user: User,
    badges: List<UserBadge>,
    onReport: (() -> Unit)?
) {
    val userName = user.name.ifBlank { stringResource(R.string.default_user_name) }
    val badgesLabel = if (badges.isEmpty()) {
        stringResource(R.string.no_badges)
    } else {
        stringResource(R.string.badges_count_label, badges.size)
    }
    val desc = stringResource(
        R.string.ranking_user_content_description,
        position,
        userName,
        user.placesAddedCount,
        user.reviewsCount,
        badgesLabel
    )

    val cardModifier = Modifier
            .fillMaxWidth()
            .semantics(mergeDescendants = true) {
                contentDescription = desc
            }

    KidZoneCard(modifier = cardModifier) {
        TopUserCardContent(position = position, user = user, badges = badges, onReport = onReport)
    }
}

@Composable
private fun TopUserCardContent(
    position: Int,
    user: User,
    badges: List<UserBadge>,
    onReport: (() -> Unit)?
) {
        Column(modifier = Modifier.padding(14.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                PositionMedal(position = position)
                Spacer(Modifier.width(12.dp))
                UserAvatar(user = user)
                Spacer(Modifier.width(12.dp))
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = user.name.ifBlank { stringResource(R.string.default_user_name) },
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.SemiBold,
                        maxLines = 2
                    )
                    Text(
                        text = stringResource(R.string.user_activity_summary, user.placesAddedCount, user.reviewsCount),
                        style = MaterialTheme.typography.bodySmall,
                        fontWeight = FontWeight.SemiBold,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
                if (onReport != null) {
                    ReportUserMenu(onReport = onReport)
                }
            }
            if (badges.isNotEmpty()) {
                Spacer(Modifier.height(8.dp))
                BadgesIconRow(
                    badges = chronologicalOrder(badges, user.badgeEarnedAt)
                )
            }
        }
}

@Suppress("FunctionNaming")
@Composable
private fun ReportUserMenu(onReport: () -> Unit) {
    var expanded by remember { mutableStateOf(false) }

    Box {
        IconButton(onClick = { expanded = true }) {
            Icon(
                imageVector = Icons.Filled.MoreVert,
                contentDescription = stringResource(R.string.more_actions),
                tint = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
        DropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
            KidZoneDropdownMenuItem(
                text = stringResource(R.string.report_user),
                onClick = {
                    expanded = false
                    onReport()
                },
                leadingIcon = Icons.Filled.Person
            )
        }
    }
}

@Composable
private fun UserAvatar(user: User) {
    val avatarSize = 44.dp

    if (user.avatarUrl.isNullOrBlank()) {
        Box(
            modifier = Modifier
                .size(avatarSize)
                .clip(CircleShape)
                .background(Color(PLACEHOLDER_AVATAR_BLUE)),
            contentAlignment = Alignment.Center
        ) {
            Icon(
                imageVector = Icons.Filled.Person,
                contentDescription = null,
                tint = Color(PLACEHOLDER_AVATAR_ICON_BLUE),
                modifier = Modifier.size(26.dp)
            )
        }
    } else {
        AsyncImage(
            model = user.avatarUrl,
            contentDescription = null,
            modifier = Modifier
                .size(avatarSize)
                .clip(CircleShape),
            contentScale = ContentScale.Crop
        )
    }
}

@Composable
private fun PositionMedal(position: Int) {
    val (background, contentColor) = when (position) {
        1 -> KidZoneRankingColors.Gold to KidZoneRankingColors.GoldContent
        2 -> KidZoneRankingColors.Silver to KidZoneRankingColors.SilverContent
        3 -> KidZoneRankingColors.Bronze to KidZoneRankingColors.BronzeContent
        else -> MaterialTheme.colorScheme.surfaceVariant to MaterialTheme.colorScheme.onSurfaceVariant
    }
    Box(
        modifier = Modifier
            .size(36.dp)
            .clip(CircleShape)
            .background(background),
        contentAlignment = Alignment.Center
    ) {
        Text(
            text = position.toString(),
            color = contentColor,
            style = MaterialTheme.typography.titleMedium,
            fontWeight = FontWeight.Bold
        )
    }
}

@Composable
private fun RankingSkeleton() {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        repeat(8) {
            KidZoneCard(
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(
                    modifier = Modifier.padding(12.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Box(
                        modifier = Modifier
                            .size(36.dp)
                            .clip(CircleShape)
                            .shimmerEffect()
                    )
                    Spacer(Modifier.width(12.dp))
                    Column(modifier = Modifier.weight(1f)) {
                        Box(
                            modifier = Modifier
                                .width(150.dp)
                                .height(20.dp)
                                .clip(MaterialTheme.shapes.small)
                                .shimmerEffect()
                        )
                        Spacer(Modifier.height(6.dp))
                        Box(
                            modifier = Modifier
                                .width(100.dp)
                                .height(14.dp)
                                .clip(MaterialTheme.shapes.small)
                                .shimmerEffect()
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun FullScreenCentered(content: @Composable () -> Unit) {
    Box(
        modifier = Modifier
            .fillMaxSize()
            .padding(16.dp),
        contentAlignment = Alignment.Center
    ) {
        content()
    }
}
