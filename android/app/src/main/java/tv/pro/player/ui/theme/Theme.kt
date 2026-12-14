package tv.pro.player.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp

/**
 * The app's palette.
 *
 * The web dashboard's exact colours, so the Android app and the web app look
 * like the same product. The app is dark-only: it is a TV player, it is
 * nearly always watched in a dark room, and a light theme would be a second
 * design to maintain for no benefit.
 */
object Ink {
    /** The page background. */
    val Ink950 = Color(0xFF0B0F19)

    /** The panels that sit on the page. */
    val Ink900 = Color(0xFF131A2A)

    /** The raised panels — cards, the top bar. */
    val Ink800 = Color(0xFF1B2437)

    /** The hairline borders. */
    val Border = Color(0x1AFFFFFF)

    /** The primary text. */
    val Text = Color(0xFFF1F5F9)

    /** The secondary text. */
    val TextMuted = Color(0xFF94A3B8)

    /** The dimmest text — counts, hints. */
    val TextFaint = Color(0xFF64748B)

    /** The accent — the brand's green. */
    val Accent = Color(0xFF22C55E)

    /** The accent's hover state. */
    val AccentHover = Color(0xFF16A34A)

    /** The live badge's red. */
    val Live = Color(0xFFEF4444)

    /** The warning colour. */
    val Warn = Color(0xFFF59E0B)
}

private val TvProColors = darkColorScheme(
    primary = Ink.Accent,
    onPrimary = Color.White,
    primaryContainer = Ink.Accent.copy(alpha = 0.15f),
    onPrimaryContainer = Ink.Text,
    secondary = Ink.Accent,
    onSecondary = Color.White,
    background = Ink.Ink950,
    onBackground = Ink.Text,
    surface = Ink.Ink900,
    onSurface = Ink.Text,
    surfaceVariant = Ink.Ink800,
    onSurfaceVariant = Ink.TextMuted,
    outline = Ink.Border,
    outlineVariant = Ink.Border,
    error = Ink.Live,
    onError = Color.White,
)

/**
 * The type scale.
 *
 * Compact and dense — a channel list that fits on one phone screen shows
 * more channels, and the sports cards stay readable at a glance from across
 * a room.
 */
private val TvProTypography = Typography(
    displaySmall = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Bold,
        fontSize = 30.sp,
        letterSpacing = (-0.5).sp,
    ),
    headlineMedium = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Bold,
        fontSize = 22.sp,
        letterSpacing = (-0.3).sp,
    ),
    headlineSmall = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Bold,
        fontSize = 18.sp,
    ),
    titleLarge = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.SemiBold,
        fontSize = 16.sp,
    ),
    titleMedium = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.SemiBold,
        fontSize = 14.sp,
    ),
    titleSmall = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.SemiBold,
        fontSize = 13.sp,
    ),
    bodyLarge = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Normal,
        fontSize = 14.sp,
    ),
    bodyMedium = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Normal,
        fontSize = 13.sp,
    ),
    bodySmall = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Normal,
        fontSize = 12.sp,
    ),
    labelLarge = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.SemiBold,
        fontSize = 13.sp,
    ),
    labelMedium = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Medium,
        fontSize = 11.sp,
        letterSpacing = 0.3.sp,
    ),
    labelSmall = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Medium,
        fontSize = 10.sp,
        letterSpacing = 0.4.sp,
    ),
)

/**
 * The app's theme.
 *
 * The dark scheme is used whether or not the system is in dark mode: the app
 * has no light theme to fall back to.
 */
@Composable
fun TvProTheme(
    @Suppress("UNUSED_PARAMETER") darkTheme: Boolean = isSystemInDarkTheme(),
    content: @Composable () -> Unit,
) {
    MaterialTheme(
        colorScheme = TvProColors,
        typography = TvProTypography,
        content = content,
    )
}
