package com.kidzone.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.graphics.luminance

private const val DARK_THEME_LIGHTENING = 0.55f
private const val LIGHT_THEME_DARKENING = 0.15f
private const val DARK_SURFACE_MAX_LUMINANCE = 0.5f

/**
 * Stałe kolory kategorii i odznak są tłem pod białą ikonę. Jako tekst na ciemnym tle byłyby nieczytelne,
 * a na tle we własnym odcieniu (etykieta kategorii) za słabe, więc dostają jaśniejszy lub ciemniejszy odcień.
 */
internal fun Color.readable(onDarkSurface: Boolean): Color = if (onDarkSurface) {
    lerp(this, Color.White, DARK_THEME_LIGHTENING)
} else {
    lerp(this, Color.Black, LIGHT_THEME_DARKENING)
}

/** Wersja koloru do tekstu i ikon na tle bieżącego motywu. Nie używaj jej do wypełnienia pod białą ikoną. */
@Composable
internal fun Color.readableOnSurface(): Color =
    readable(onDarkSurface = MaterialTheme.colorScheme.surface.luminance() < DARK_SURFACE_MAX_LUMINANCE)
