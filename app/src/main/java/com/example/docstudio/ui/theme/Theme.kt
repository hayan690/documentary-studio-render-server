package com.example.docstudio.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp
import com.example.R

object StudioColors {
    val BgRoot = Color(0xFF0B0D11)
    val BgPanel = Color(0xFF151922)
    val BgElevated = Color(0xFF1C222C)
    val Border = Color(0xFF2A313C)
    val Amber = Color(0xFFFFB224)
    val OnAmber = Color(0xFF1A1200)
    val TextPrimary = Color(0xFFEDF0F5)
    val TextMuted = Color(0xFF8D98A8)
    val Danger = Color(0xFFFF7A66)
    val Emerald = Color(0xFF34D399)

    val TrackVideoBg = Color(0xFF222834)
    val TrackSubsBg = Color(0xFF2F3B57)
    val TrackSubsText = Color(0xFFD6E2FF)
    val TrackVoiceBg = Color(0xFF1F3A2F)
    val TrackVoiceWave = Color(0xFF58D6A0)
    val TrackMusicBg = Color(0xFF3A2B52)
    val TrackMusicWave = Color(0xFFB794F6)
    val TrackSfxBg = Color(0xFF5A3A1C)
    val TrackSfxText = Color(0xFFFFD9A8)
    val TrackGraphicsBg = Color(0xFF322346)
    val TrackGraphicsText = Color(0xFFE9D5FF)
}

val PlusJakartaSans = FontFamily(
    Font(R.font.plus_jakarta_sans, FontWeight.Normal),
    Font(R.font.plus_jakarta_sans, FontWeight.Medium),
    Font(R.font.plus_jakarta_sans, FontWeight.SemiBold),
    Font(R.font.plus_jakarta_sans, FontWeight.Bold)
)

val JetBrainsMono = FontFamily(
    Font(R.font.jetbrains_mono, FontWeight.Normal),
    Font(R.font.jetbrains_mono, FontWeight.Bold)
)

private val StudioColorScheme = darkColorScheme(
    primary = StudioColors.Amber,
    onPrimary = StudioColors.OnAmber,
    secondary = StudioColors.TrackMusicWave,
    onSecondary = Color.White,
    background = StudioColors.BgRoot,
    onBackground = StudioColors.TextPrimary,
    surface = StudioColors.BgPanel,
    onSurface = StudioColors.TextPrimary,
    surfaceVariant = StudioColors.BgElevated,
    onSurfaceVariant = StudioColors.TextMuted,
    outline = StudioColors.Border,
    error = StudioColors.Danger,
    onError = Color.Black
)

val StudioTypography = Typography(
    headlineSmall = TextStyle(
        fontFamily = PlusJakartaSans,
        fontWeight = FontWeight.Bold,
        fontSize = 22.sp,
        lineHeight = 28.sp
    ),
    titleMedium = TextStyle(
        fontFamily = PlusJakartaSans,
        fontWeight = FontWeight.Bold,
        fontSize = 16.sp,
        lineHeight = 22.sp
    ),
    titleSmall = TextStyle(
        fontFamily = PlusJakartaSans,
        fontWeight = FontWeight.SemiBold,
        fontSize = 14.sp,
        lineHeight = 20.sp
    ),
    bodyMedium = TextStyle(
        fontFamily = PlusJakartaSans,
        fontWeight = FontWeight.Normal,
        fontSize = 14.sp,
        lineHeight = 20.sp
    ),
    bodySmall = TextStyle(
        fontFamily = PlusJakartaSans,
        fontWeight = FontWeight.Normal,
        fontSize = 12.sp,
        lineHeight = 16.sp
    ),
    labelMedium = TextStyle(
        fontFamily = PlusJakartaSans,
        fontWeight = FontWeight.SemiBold,
        fontSize = 12.sp,
        lineHeight = 16.sp
    ),
    labelSmall = TextStyle(
        fontFamily = JetBrainsMono,
        fontWeight = FontWeight.Medium,
        fontSize = 11.sp,
        lineHeight = 14.sp
    )
)

@Composable
fun DocStudioTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = StudioColorScheme,
        typography = StudioTypography,
        content = content
    )
}
