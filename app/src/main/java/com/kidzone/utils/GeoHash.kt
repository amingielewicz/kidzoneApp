package com.kidzone.utils

import com.kidzone.domain.model.GeoBounds

/**
 * 🎯 Odpowiedzialności:
 * - Kodowanie współrzędnych geograficznych (lat, lng) do formatu Geohash.
 * - Wyznaczanie optymalnej długości prefixu dla zapytań o promieniu.
 *
 * ⚙️ Techniczne:
 * - Wykorzystuje bazę BASE32 (standard Geohash).
 * - Precision 7 ≈ 150m (używane do zapisu w Firestore).
 * - Algorytm czysto obliczeniowy, brak zewnętrznych zależności.
 */
object GeoHash {

    private const val LAT_RANGE = 180.0
    private const val LNG_RANGE = 360.0
    private const val BITS_PER_CHAR = 5
    private const val CELL_CENTER = 0.5
    private const val BASE32 = "0123456789bcdefghjkmnpqrstuvwxyz"

    /**
     * Koduje (latitude, longitude) w geohash o zadanej precyzji (domyślnie 7).
     */
    fun encode(latitude: Double, longitude: Double, precision: Int = 7): String {
        var latMin = -90.0
        var latMax = 90.0
        var lngMin = -180.0
        var lngMax = 180.0
        var isLng = true
        var bit = 0
        var charIndex = 0
        val hash = StringBuilder()

        while (hash.length < precision) {
            if (isLng) {
                val mid = (lngMin + lngMax) / 2
                if (longitude >= mid) {
                    charIndex = charIndex or (1 shl (4 - bit))
                    lngMin = mid
                } else {
                    lngMax = mid
                }
            } else {
                val mid = (latMin + latMax) / 2
                if (latitude >= mid) {
                    charIndex = charIndex or (1 shl (4 - bit))
                    latMin = mid
                } else {
                    latMax = mid
                }
            }
            isLng = !isLng
            bit++
            if (bit == 5) {
                hash.append(BASE32[charIndex])
                bit = 0
                charIndex = 0
            }
        }
        return hash.toString()
    }

    /**
     * Zwraca rekomendowaną długość prefixu geohash dla podanego promienia.
     *
     * Mapowanie jest przybliżone – celowo bierzemy krótszy prefix (większy
     * prostokąt) żeby nie wyciąć miejsc na granicy bucketu. Klient i tak
     * robi dokładne filtrowanie haversine.
     */
    fun prefixLengthForRadius(radiusKm: Double): Int = when {
        radiusKm <= 0.5 -> 6   // ~1.2 km bucket
        radiusKm <= 5.0 -> 5   // ~5 km bucket
        radiusKm <= 20.0 -> 4  // ~39 km bucket
        radiusKm <= 100.0 -> 3 // ~156 km bucket
        else -> 2              // ~600 km bucket
    }

    /** Liczba komórek o długości [precision] potrzebnych do pokrycia obszaru [bounds]. */
    fun cellCount(bounds: GeoBounds, precision: Int): Long {
        val rows = rowRange(bounds, precision)
        return (rows.last - rows.first + 1) * columnRanges(bounds, precision).sumOf { it.last - it.first + 1 }
    }

    /**
     * Zwraca wszystkie prefiksy o długości [precision], które razem pokrywają obszar [bounds],
     * również gdy przecina on południk 180°.
     */
    fun cellsCovering(bounds: GeoBounds, precision: Int): List<String> {
        val height = LAT_RANGE / (1L shl latBits(precision))
        val width = LNG_RANGE / (1L shl lngBits(precision))
        val columns = columnRanges(bounds, precision).flatten()
        return rowRange(bounds, precision).flatMap { row ->
            columns.map { column ->
                encode(
                    latitude = (row + CELL_CENTER) * height - LAT_RANGE / 2,
                    longitude = (column + CELL_CENTER) * width - LNG_RANGE / 2,
                    precision = precision
                )
            }
        }.distinct()
    }

    private fun lngBits(precision: Int): Int = (precision * BITS_PER_CHAR + 1) / 2

    private fun latBits(precision: Int): Int = precision * BITS_PER_CHAR / 2

    private fun rowRange(bounds: GeoBounds, precision: Int): LongRange =
        cellIndex(bounds.south, LAT_RANGE, latBits(precision))..cellIndex(bounds.north, LAT_RANGE, latBits(precision))

    private fun columnRanges(bounds: GeoBounds, precision: Int): List<LongRange> {
        val bits = lngBits(precision)
        val west = cellIndex(bounds.west, LNG_RANGE, bits)
        val east = cellIndex(bounds.east, LNG_RANGE, bits)
        return if (bounds.west <= bounds.east) {
            listOf(west..east)
        } else {
            listOf(west until (1L shl bits), 0L..east)
        }
    }

    private fun cellIndex(value: Double, range: Double, bits: Int): Long {
        val cells = 1L shl bits
        return ((value + range / 2) / range * cells).toLong().coerceIn(0L, cells - 1)
    }
}
