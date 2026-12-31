package com.kidzone.data.repository

import com.kidzone.domain.model.GeoBounds
import com.kidzone.domain.model.Place
import com.kidzone.testutil.TestFixtures
import com.kidzone.utils.GeoHash
import kotlinx.coroutines.test.runTest
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Mapa ma pokazać miejsca z całego widoku, także obok dużego skupiska. */
class MapPlacesLoaderTest {

    private val poland = GeoBounds(north = 56.5, east = 24.5, south = 47.0, west = 14.0)

    private val lodz = (1..150).map { index ->
        TestFixtures.place(id = "lodz-$index").copy(latitude = 51.70 + index * 0.0005, longitude = 19.45)
    }
    private val warsaw = (1..3).map { index ->
        TestFixtures.place(id = "warsaw-$index").copy(latitude = 52.23, longitude = 21.01 + index * 0.001)
    }
    private val szczecin = TestFixtures.place(id = "szczecin").copy(latitude = 53.43, longitude = 14.55)

    private val queries = mutableListOf<String>()
    private var nowMillis = 1_000_000L

    /** Zachowuje się jak Firestore: sortuje po geohashu i ucina wynik na limicie. */
    private fun loader(places: List<Place>) = MapPlacesLoader(now = { nowMillis }) { prefix, limit ->
        queries += prefix
        places.map { GeoHash.encode(it.latitude, it.longitude) to it }
            .filter { (hash, _) -> hash.startsWith(prefix) }
            .sortedBy { (hash, _) -> hash }
            .take(limit)
            .map { (_, place) -> place }
    }

    @Test
    fun `country view shows small towns next to a city with over 100 places`() = runTest {
        val ids = loader(lodz + warsaw + szczecin).load(poland).map { it.id }

        assertTrue(ids.containsAll(warsaw.map { it.id }), "brakuje Warszawy")
        assertTrue("szczecin" in ids, "brakuje Szczecina")
        assertTrue(ids.count { it.startsWith("lodz") } >= MapPlacesLoader.CELL_LIMIT)
        assertEquals(ids.size, ids.distinct().size)
    }

    @Test
    fun `places outside the view are skipped`() = runTest {
        val lodzOnly = GeoBounds(north = 51.9, east = 19.7, south = 51.6, west = 19.2)

        val ids = loader(warsaw + lodz.take(5)).load(lodzOnly).map { it.id }

        assertEquals(lodz.take(5).map { it.id }.toSet(), ids.toSet())
    }

    @Test
    fun `moving back reuses fetched cells until they expire or are invalidated`() = runTest {
        val loader = loader(warsaw)
        loader.load(poland)
        val firstLoad = queries.size

        loader.load(poland)
        assertEquals(firstLoad, queries.size)

        loader.invalidate()
        loader.load(poland)
        assertEquals(2 * firstLoad, queries.size)

        nowMillis += MapPlacesLoader.CELL_TTL_MS
        loader.load(poland)
        assertEquals(3 * firstLoad, queries.size)
    }

    @Test
    fun `sparse country view needs few queries`() = runTest {
        loader(warsaw + szczecin).load(poland)

        assertTrue(queries.size <= 12, "zapytań: ${queries.size}")
    }
}
