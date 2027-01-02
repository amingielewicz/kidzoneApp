package com.kidzone.utils

import com.kidzone.R
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

/** Zablokowana osoba widzi powód wpisany w panelu, a nie ogólny komunikat. */
class BanReasonTextTest {

    private fun resourceFor(reason: String?) = (banReasonText(reason) as UiText.StringResource).resId

    @Test
    fun `reason typed in the panel is shown as is`() {
        assertEquals(UiText.DynamicString("Spam w opiniach"), banReasonText(" Spam w opiniach "))
    }

    @Test
    fun `default panel reason and old codes are translated`() {
        assertEquals(R.string.ban_reason_terms_violation, resourceFor("Naruszenie regulaminu"))
        assertEquals(R.string.ban_reason_spam, resourceFor("SPAM"))
    }

    @Test
    fun `missing reason falls back to a general one`() {
        assertEquals(R.string.ban_reason_other, resourceFor(null))
        assertEquals(R.string.ban_reason_other, resourceFor(" "))
    }
}
