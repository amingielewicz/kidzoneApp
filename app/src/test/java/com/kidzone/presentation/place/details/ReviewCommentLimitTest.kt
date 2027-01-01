package com.kidzone.presentation.place.details

import com.kidzone.utils.AppConfig
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

/** Formularz opinii nie może przyjąć tekstu, który repozytorium odrzuci przy zapisie. */
class ReviewCommentLimitTest {

    private val limit = AppConfig.REVIEW_COMMENT_MAX_LENGTH

    @Test
    fun `keeps text up to the limit`() {
        val text = "a".repeat(limit)

        assertEquals(text, limitReviewComment(current = "", new = text))
    }

    @Test
    fun `cuts pasted text to the limit accepted by the repository`() {
        assertEquals("a".repeat(limit), limitReviewComment(current = "", new = "a".repeat(limit * 2)))
    }

    @Test
    fun `older longer comment can be shortened without losing its ending`() {
        val old = "a".repeat(limit) + "koniec"

        assertEquals(old.drop(1), limitReviewComment(current = old, new = old.drop(1)))
    }

    @Test
    fun `older longer comment cannot grow`() {
        val old = "a".repeat(limit + 10)

        assertEquals(old, limitReviewComment(current = old, new = old + "b"))
    }
}
