package com.kidzone.domain.model

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import java.io.File

/** Nowa kategoria musi trafić też do `firestore.rules`, bo serwer odrzuci miejsce z nieznaną. */
class PlaceCategoryRulesTest {

    @Test
    fun `rules accept exactly the categories known to the app`() {
        val rules = generateSequence(File("").absoluteFile) { it.parentFile }
            .map { File(it, "firestore.rules") }
            .first { it.exists() }
            .readText()
        val accepted = rules.substringAfter("function isValidCategory(value)").substringBefore("}")

        assertEquals(
            PlaceCategory.entries.map { it.name },
            Regex("'(\\w+)'").findAll(accepted).map { it.groupValues[1] }.toList()
        )
    }
}
