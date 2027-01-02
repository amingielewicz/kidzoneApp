package com.kidzone.presentation.maintenance

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.navigation.NavHostController
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import org.junit.Rule
import org.junit.Test

class AppGateTest {

    @get:Rule
    val composeRule = createComposeRule()

    @Test
    fun maintenance_replacesAppAndReturnsToTheSameScreen() {
        var message by mutableStateOf<String?>(null)
        lateinit var navController: NavHostController
        composeRule.setContent {
            MaterialTheme {
                AppGate(isUpdateRequired = false, maintenanceMessage = message) {
                    navController = rememberNavController()
                    NavHost(navController, startDestination = "start") {
                        composable("start") { Text("Start") }
                        composable("form") { Text("Form") }
                    }
                }
            }
        }
        composeRule.runOnIdle { navController.navigate("form") }
        composeRule.onNodeWithText("Form").assertIsDisplayed()

        composeRule.runOnIdle { message = "Wracamy o 15:00" }
        composeRule.onNodeWithText("Wracamy o 15:00").assertIsDisplayed()
        composeRule.onNodeWithText("Form").assertDoesNotExist()

        composeRule.runOnIdle { message = null }
        composeRule.onNodeWithText("Form").assertIsDisplayed()
    }
}
