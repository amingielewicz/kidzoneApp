package com.kidzone.ui.theme

import androidx.compose.material3.ColorScheme
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.graphics.luminance
import com.kidzone.domain.model.PlaceCategory
import com.kidzone.presentation.common.UserBadge
import com.kidzone.presentation.common.style
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Progi WCAG AA: 4,5 dla tekstu, 3 dla ikon i ramek. */
class ColorContrastTest {

    @Test
    fun `text is readable in both themes`() {
        mapOf("light" to LightColors, "dark" to DarkColors).forEach { (theme, colors) ->
            textPairs(colors).forEach { (name, pair) -> assertContrast("$theme $name", pair.first, pair.second, TEXT) }
        }
    }

    @Test
    fun `field borders are visible in both themes`() {
        listOf(LightColors, DarkColors).forEach { assertContrast("outline", it.outline, it.surface, GRAPHIC) }
    }

    @Test
    fun `category labels are readable in both themes`() {
        PlaceCategory.entries.forEach { category ->
            val color = category.style.color
            val onLight = color.copy(alpha = 0.14f).compositeOver(LightColors.surface)
            assertContrast("$category light", color.readable(onDarkSurface = false), onLight, TEXT)
            darkSurfaces.forEach { surface ->
                val tinted = color.copy(alpha = 0.14f).compositeOver(surface)
                assertContrast("$category dark", color.readable(onDarkSurface = true), tinted, TEXT)
            }
        }
    }

    @Test
    fun `badges are readable in both themes`() {
        UserBadge.entries.forEach { badge ->
            val color = badge.color
            val onLight = color.copy(alpha = 0.2f).compositeOver(LightColors.surface)
            assertContrast("$badge light", color.readable(onDarkSurface = false), onLight, GRAPHIC)
            darkSurfaces.forEach { surface ->
                val tinted = color.copy(alpha = 0.2f).compositeOver(surface)
                assertContrast("$badge dark", color.readable(onDarkSurface = true), tinted, TEXT)
            }
        }
    }

    private val darkSurfaces = with(DarkColors) { listOf(surface, surfaceContainerHigh, surfaceContainerHighest) }

    private fun textPairs(colors: ColorScheme) = with(colors) {
        mapOf(
            "primary" to (onPrimary to primary),
            "primaryContainer" to (onPrimaryContainer to primaryContainer),
            "secondary" to (onSecondary to secondary),
            "secondaryContainer" to (onSecondaryContainer to secondaryContainer),
            "tertiary" to (onTertiary to tertiary),
            "tertiaryContainer" to (onTertiaryContainer to tertiaryContainer),
            "error" to (onError to error),
            "errorContainer" to (onErrorContainer to errorContainer),
            "surface" to (onSurface to surface),
            "surfaceVariant" to (onSurfaceVariant to surfaceVariant),
            "primary as text" to (primary to surfaceContainerHigh),
            "secondary as text" to (secondary to surface),
            "error as text" to (error to surfaceContainerHigh)
        )
    }

    private fun assertContrast(name: String, foreground: Color, background: Color, minimum: Float) {
        val (darker, lighter) = listOf(foreground.luminance(), background.luminance()).sorted()
        val contrast = (lighter + 0.05f) / (darker + 0.05f)
        assertTrue(contrast >= minimum, "$name: $contrast < $minimum")
    }

    private companion object {
        const val TEXT = 4.5f
        const val GRAPHIC = 3f
    }
}
