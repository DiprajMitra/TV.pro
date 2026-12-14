package tv.pro.player

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import tv.pro.player.ui.TvProApp
import tv.pro.player.ui.theme.TvProTheme

/**
 * The one activity the app has.
 *
 * Every screen is a composable inside it, rather than a set of activities
 * navigating to one another. The app has three screens and they all share
 * the same player and the same catalogue, so a single activity keeps that
 * state in one place.
 */
class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)

        setContent {
            TvProTheme {
                TvProApp()
            }
        }
    }
}
