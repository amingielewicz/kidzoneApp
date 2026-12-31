package com.kidzone.data.repository

import com.kidzone.domain.model.GeoBounds
import com.kidzone.domain.model.Place
import com.kidzone.utils.GeoHash
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import java.util.concurrent.ConcurrentHashMap

/**
 * 🎯 Odpowiedzialności:
 * - Pobranie miejsc z całego widocznego obszaru mapy, niezależnie od przybliżenia.
 *
 * ⚙️ Techniczne:
 * - Obszar jest dzielony na komórki geohash, które pokrywają go w całości.
 * - Zapytanie o komórkę ma limit. Gdy komórka go wyczerpie, jest dzielona na mniejsze z wyższym
 *   limitem, żeby skupisko w jednym mieście nie zasłoniło pozostałych miejscowości.
 * - Wyniki komórek są pamiętane przez [CELL_TTL_MS], więc przesuwanie mapy nie pobiera ich ponownie.
 *
 * @param fetchCell pobiera do `limit` miejsc, których geohash zaczyna się od `prefix`.
 */
internal class MapPlacesLoader(
    private val now: () -> Long = System::currentTimeMillis,
    private val fetchCell: suspend (prefix: String, limit: Int) -> List<Place>
) {
    private data class CellResult(val places: List<Place>, val fetchedAtMillis: Long)

    private val cells = ConcurrentHashMap<String, CellResult>()

    /** Zwraca miejsca z obszaru [bounds]. Błąd dowolnej komórki przerywa całe pobieranie. */
    suspend fun load(bounds: GeoBounds): List<Place> {
        val precision = startPrecision(bounds)
        return loadCells(GeoHash.cellsCovering(bounds, precision), bounds, precision, splitsLeft = MAX_SPLITS)
            .distinctBy { it.id }
            .filter { bounds.contains(it.latitude, it.longitude) }
    }

    /** Zapomina wyniki, np. po dodaniu, zmianie lub usunięciu miejsca. */
    fun invalidate() = cells.clear()

    private suspend fun loadCells(
        prefixes: List<String>,
        bounds: GeoBounds,
        precision: Int,
        splitsLeft: Int
    ): List<Place> = coroutineScope {
        prefixes.map { prefix -> async { loadCell(prefix, bounds, precision, splitsLeft) } }.awaitAll().flatten()
    }

    private suspend fun loadCell(
        prefix: String,
        bounds: GeoBounds,
        precision: Int,
        splitsLeft: Int
    ): List<Place> {
        val limit = if (splitsLeft == 0) DENSE_CELL_LIMIT else CELL_LIMIT
        val key = "$prefix:$limit"
        val places = cached(key) ?: fetchCell(prefix, limit).also {
            if (cells.size >= MAX_CACHED_CELLS) cells.clear()
            cells[key] = CellResult(it, now())
        }
        if (places.size < limit || splitsLeft == 0) return places

        val children = GeoHash.cellsCovering(bounds, precision + 1).filter { it.startsWith(prefix) }
        return places + loadCells(children, bounds, precision + 1, splitsLeft - 1)
    }

    private fun cached(key: String): List<Place>? =
        cells[key]?.takeIf { now() - it.fetchedAtMillis < CELL_TTL_MS }?.places

    private fun startPrecision(bounds: GeoBounds): Int =
        (MAX_START_PRECISION downTo 1).firstOrNull { GeoHash.cellCount(bounds, it) <= MAX_START_CELLS } ?: 1

    companion object {
        const val CELL_LIMIT = 100

        /** Limit dla komórki po podziale; wyższy, żeby licznik miejsc na mapie był prawdziwy. */
        const val DENSE_CELL_LIMIT = 500
        const val CELL_TTL_MS = 600_000L
        private const val MAX_START_PRECISION = 5
        private const val MAX_START_CELLS = 12L
        private const val MAX_SPLITS = 1
        private const val MAX_CACHED_CELLS = 500
    }
}
