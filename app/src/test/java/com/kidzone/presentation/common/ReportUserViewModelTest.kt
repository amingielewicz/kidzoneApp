package com.kidzone.presentation.common

import app.cash.turbine.test
import com.kidzone.R
import com.kidzone.analytics.AnalyticsHelper
import com.kidzone.analytics.UserReportReason
import com.kidzone.domain.model.User
import com.kidzone.domain.repository.AuthRepository
import com.kidzone.domain.repository.UserReportRepository
import com.kidzone.testutil.MainDispatcherRule
import com.kidzone.testutil.TestFixtures
import com.kidzone.utils.OpResult
import com.kidzone.utils.RepositoryException
import com.kidzone.utils.UiText
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import io.mockk.verify
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runTest
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.extension.ExtendWith

@OptIn(ExperimentalCoroutinesApi::class)
@ExtendWith(MainDispatcherRule::class)
class ReportUserViewModelTest {

    private val repository = mockk<UserReportRepository>()
    private val analytics = mockk<AnalyticsHelper>(relaxed = true)

    private fun viewModel(user: User?): ReportUserViewModel {
        val auth = mockk<AuthRepository>()
        every { auth.currentUser } returns flowOf(user)
        return ReportUserViewModel(auth, repository, analytics)
    }

    @Test
    fun `sends the report and thanks the user`() = runTest {
        coEvery { repository.reportUser(any(), any(), any(), any()) } returns OpResult.success(Unit)
        val viewModel = viewModel(TestFixtures.user(id = "me"))
        advanceUntilIdle()

        viewModel.messages.test {
            viewModel.report("other", UserReportReason.HARASSMENT, "komentarz")
            assertEquals(R.string.thank_you_report_user, (awaitItem() as UiText.StringResource).resId)
        }

        coVerify { repository.reportUser("other", "me", "HARASSMENT", "komentarz") }
        verify { analytics.logReportUser(UserReportReason.HARASSMENT) }
    }

    @Test
    fun `tells the user that the report already exists`() = runTest {
        coEvery { repository.reportUser(any(), any(), any(), any()) } returns
            OpResult.failure(RepositoryException.AlreadyReported(R.string.error_already_reported_user))
        val viewModel = viewModel(TestFixtures.user(id = "me"))
        advanceUntilIdle()

        viewModel.messages.test {
            viewModel.report("other", UserReportReason.SPAM, "")
            assertEquals(R.string.error_already_reported_user, (awaitItem() as UiText.StringResource).resId)
        }
        verify(exactly = 0) { analytics.logReportUser(any()) }
    }

    @Test
    fun `does nothing when nobody is signed in`() = runTest {
        val viewModel = viewModel(null)
        advanceUntilIdle()

        viewModel.report("other", UserReportReason.SPAM, "")
        advanceUntilIdle()

        coVerify(exactly = 0) { repository.reportUser(any(), any(), any(), any()) }
    }
}
