package com.example.docstudio.ui.components

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.VolumeOff
import androidx.compose.material.icons.filled.VolumeUp
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.docstudio.engine.SrtParser
import com.example.docstudio.model.*
import com.example.docstudio.ui.theme.JetBrainsMono
import com.example.docstudio.ui.theme.StudioColors
import kotlin.math.max
import kotlin.math.roundToInt

@Composable
fun MultitrackTimeline(
    snapshot: TimelineSnapshot,
    images: List<ImageAsset>,
    voiceAsset: AudioAsset?,
    musicAsset: AudioAsset?,
    selection: TimelineSelection?,
    playheadMs: Long,
    totalDurationMs: Long,
    pxPerSec: Float,
    tableViewMode: Boolean,
    onSeekMs: (Long) -> Unit,
    onSelectClip: (TrackType?, String?) -> Unit,
    onToggleMute: (TrackType) -> Unit,
    modifier: Modifier = Modifier
) {
    if (tableViewMode) {
        TimelineClipTable(
            snapshot = snapshot,
            images = images,
            selection = selection,
            onSelectClip = onSelectClip,
            onSeekMs = onSeekMs,
            modifier = modifier
        )
        return
    }

    var viewportWidthPx by remember { mutableFloatStateOf(1080f) }
    val pxPerMs = pxPerSec / 1000f
    val centerPx = viewportWidthPx / 2f
    val imgById = remember(images) { images.associateBy { it.id } }

    Row(
        modifier = modifier
            .fillMaxWidth()
            .background(Color(0xFF0E1117))
    ) {
        // Left Track Header & Mute Column (compact 52.dp)
        Column(
            modifier = Modifier
                .width(52.dp)
                .fillMaxHeight()
                .background(StudioColors.BgPanel)
                .border(0.5.dp, StudioColors.Border)
        ) {
            Box(modifier = Modifier.height(24.dp).fillMaxWidth(), contentAlignment = Alignment.Center) {
                Text("TIME", fontSize = 9.sp, color = StudioColors.TextMuted, fontFamily = JetBrainsMono)
            }
            TrackHeaderCell("VID", null, false) {}
            TrackHeaderCell("SUB", StudioColors.TrackSubsText, snapshot.mutes.subtitles) { onToggleMute(TrackType.SUBTITLES) }
            TrackHeaderCell("VOC", StudioColors.TrackVoiceWave, snapshot.mutes.voice) { onToggleMute(TrackType.VOICE) }
            TrackHeaderCell("MUS", StudioColors.TrackMusicWave, snapshot.mutes.music) { onToggleMute(TrackType.MUSIC) }
            TrackHeaderCell("SFX", StudioColors.TrackSfxText, snapshot.mutes.sfx) { onToggleMute(TrackType.SFX) }
            TrackHeaderCell("GFX", StudioColors.TrackGraphicsText, snapshot.mutes.graphics) { onToggleMute(TrackType.GRAPHICS) }
        }

        // Scrollable Fixed-Center-Playhead Canvas Area
        Box(
            modifier = Modifier
                .weight(1f)
                .fillMaxHeight()
                .onSizeChanged { viewportWidthPx = it.width.toFloat().coerceAtLeast(100f) }
                .pointerInput(totalDurationMs, pxPerMs) {
                    detectHorizontalDragGestures { change, dragAmount ->
                        change.consume()
                        val deltaMs = (-dragAmount / pxPerMs).toLong()
                        onSeekMs((playheadMs + deltaMs).coerceIn(0L, totalDurationMs))
                    }
                }
                .pointerInput(totalDurationMs, pxPerMs, snapshot, selection) {
                    detectTapGestures { offset ->
                        val tappedMs = (playheadMs + ((offset.x - centerPx) / pxPerMs).toLong()).coerceIn(0L, totalDurationMs)
                        // Determine which track row was tapped
                        val density = this.density
                        val yDp = offset.y / density
                        val hit: TimelineSelection? = when {
                            yDp < 24f -> {
                                onSeekMs(tappedMs)
                                selection
                            }
                            yDp < 64f -> snapshot.videoClips.find { tappedMs in it.startMs..it.endMs }
                                ?.let { TimelineSelection(TrackType.VIDEO, it.id) }
                            yDp < 96f -> snapshot.cues.find { tappedMs in it.startMs..it.endMs }
                                ?.let { TimelineSelection(TrackType.SUBTITLES, it.id) }
                            yDp < 130f -> snapshot.voiceClips.find { tappedMs in it.startMs..it.endMs }
                                ?.let { TimelineSelection(TrackType.VOICE, it.id) }
                            yDp < 164f -> snapshot.musicClips.find { tappedMs in it.startMs..it.endMs }
                                ?.let { TimelineSelection(TrackType.MUSIC, it.id) }
                            yDp < 196f -> snapshot.sfxClips.find { tappedMs in it.startMs..it.endMs }
                                ?.let { TimelineSelection(TrackType.SFX, it.id) }
                            else -> snapshot.motionClips.find { tappedMs in it.startMs..it.endMs }
                                ?.let { TimelineSelection(TrackType.GRAPHICS, it.id) }
                        }
                        if (hit != null) {
                            onSelectClip(hit.track, hit.id)
                        } else if (yDp >= 24f) {
                            onSelectClip(null, null)
                        }
                    }
                }
        ) {
            // Render timeline tracks with Canvas + clip labels
            Canvas(modifier = Modifier.fillMaxSize()) {
                val w = size.width
                val h = size.height
                val cX = w / 2f
                fun msToX(ms: Long): Float = cX + (ms - playheadMs) * pxPerMs

                // Ruler background
                drawRect(Color(0xFF131720), topLeft = Offset.Zero, size = Size(w, 24.dp.toPx()))

                // Time ticks
                val stepMs = when {
                    pxPerSec >= 120f -> 500L
                    pxPerSec >= 60f -> 1000L
                    else -> 2000L
                }
                val visLeftMs = max(0L, playheadMs - (cX / pxPerMs).toLong() - stepMs)
                val visRightMs = playheadMs + ((w - cX) / pxPerMs).toLong() + stepMs
                var t = (visLeftMs / stepMs) * stepMs
                while (t <= visRightMs) {
                    val x = msToX(t)
                    val isMajor = t % (stepMs * 2) == 0L
                    drawLine(
                        color = if (isMajor) Color(0xFF64748B) else Color(0xFF334155),
                        start = Offset(x, if (isMajor) 6.dp.toPx() else 14.dp.toPx()),
                        end = Offset(x, 24.dp.toPx()),
                        strokeWidth = 1.dp.toPx()
                    )
                    t += stepMs
                }

                // Track bands
                val rVideoTop = 26.dp.toPx(); val rVideoH = 36.dp.toPx()
                val rSubTop = 64.dp.toPx(); val rSubH = 30.dp.toPx()
                val rVoiceTop = 96.dp.toPx(); val rVoiceH = 32.dp.toPx()
                val rMusicTop = 130.dp.toPx(); val rMusicH = 32.dp.toPx()
                val rSfxTop = 164.dp.toPx(); val rSfxH = 30.dp.toPx()
                val rGfxTop = 196.dp.toPx(); val rGfxH = 30.dp.toPx()

                fun drawClipBox(startMs: Long, endMs: Long, top: Float, height: Float, fill: Color, selected: Boolean) {
                    val x0 = msToX(startMs)
                    val x1 = msToX(endMs)
                    if (x1 < 0f || x0 > w) return
                    val clipW = max(6.dp.toPx(), x1 - x0 - 2.dp.toPx())
                    drawRoundRect(
                        color = fill,
                        topLeft = Offset(x0 + 1.dp.toPx(), top),
                        size = Size(clipW, height),
                        cornerRadius = CornerRadius(6.dp.toPx(), 6.dp.toPx())
                    )
                    if (selected) {
                        drawRoundRect(
                            color = StudioColors.Amber,
                            topLeft = Offset(x0 + 1.dp.toPx(), top),
                            size = Size(clipW, height),
                            cornerRadius = CornerRadius(6.dp.toPx(), 6.dp.toPx()),
                            style = androidx.compose.ui.graphics.drawscope.Stroke(width = 2.dp.toPx())
                        )
                    }
                }

                snapshot.videoClips.forEach { c ->
                    drawClipBox(
                        c.startMs, c.endMs, rVideoTop, rVideoH,
                        StudioColors.TrackVideoBg,
                        selection?.track == TrackType.VIDEO && selection.id == c.id
                    )
                }
                snapshot.cues.forEach { c ->
                    drawClipBox(
                        c.startMs, c.endMs, rSubTop, rSubH,
                        StudioColors.TrackSubsBg.copy(alpha = if (snapshot.mutes.subtitles) 0.35f else 1f),
                        selection?.track == TrackType.SUBTITLES && selection.id == c.id
                    )
                }
                snapshot.voiceClips.forEach { c ->
                    drawClipBox(
                        c.startMs, c.endMs, rVoiceTop, rVoiceH,
                        StudioColors.TrackVoiceBg.copy(alpha = if (snapshot.mutes.voice) 0.35f else 1f),
                        selection?.track == TrackType.VOICE && selection.id == c.id
                    )
                    // Draw voice waveform peaks
                    val peaks = voiceAsset?.peaks ?: emptyList()
                    if (peaks.isNotEmpty()) {
                        val x0 = msToX(c.startMs)
                        val x1 = msToX(c.endMs)
                        val span = max(1f, x1 - x0)
                        val stepPx = 4.dp.toPx()
                        var px = max(0f, x0)
                        val midY = rVoiceTop + rVoiceH / 2f
                        while (px < minOf(w, x1)) {
                            val u = ((px - x0) / span).coerceIn(0f, 0.999f)
                            val pk = peaks[(u * peaks.size).toInt().coerceIn(0, peaks.lastIndex)]
                            val barH = max(2.dp.toPx(), pk * rVoiceH * 0.78f)
                            drawLine(
                                color = StudioColors.TrackVoiceWave,
                                start = Offset(px, midY - barH / 2f),
                                end = Offset(px, midY + barH / 2f),
                                strokeWidth = 2.dp.toPx()
                            )
                            px += stepPx
                        }
                    }
                }
                snapshot.musicClips.forEach { c ->
                    drawClipBox(
                        c.startMs, c.endMs, rMusicTop, rMusicH,
                        StudioColors.TrackMusicBg.copy(alpha = if (snapshot.mutes.music) 0.35f else 1f),
                        selection?.track == TrackType.MUSIC && selection.id == c.id
                    )
                    val peaks = musicAsset?.peaks ?: emptyList()
                    if (peaks.isNotEmpty()) {
                        val x0 = msToX(c.startMs)
                        val x1 = msToX(c.endMs)
                        val span = max(1f, x1 - x0)
                        val stepPx = 4.dp.toPx()
                        var px = max(0f, x0)
                        val midY = rMusicTop + rMusicH / 2f
                        while (px < minOf(w, x1)) {
                            val u = ((px - x0) / span).coerceIn(0f, 0.999f)
                            val pk = peaks[(u * peaks.size).toInt().coerceIn(0, peaks.lastIndex)]
                            val barH = max(2.dp.toPx(), pk * rMusicH * 0.72f)
                            drawLine(
                                color = StudioColors.TrackMusicWave,
                                start = Offset(px, midY - barH / 2f),
                                end = Offset(px, midY + barH / 2f),
                                strokeWidth = 2.dp.toPx()
                            )
                            px += stepPx
                        }
                    }
                }
                snapshot.sfxClips.forEach { c ->
                    drawClipBox(
                        c.startMs, c.endMs, rSfxTop, rSfxH,
                        StudioColors.TrackSfxBg.copy(alpha = if (snapshot.mutes.sfx) 0.35f else 1f),
                        selection?.track == TrackType.SFX && selection.id == c.id
                    )
                }
                snapshot.motionClips.forEach { c ->
                    drawClipBox(
                        c.startMs, c.endMs, rGfxTop, rGfxH,
                        StudioColors.TrackGraphicsBg.copy(alpha = if (snapshot.mutes.graphics) 0.35f else 1f),
                        selection?.track == TrackType.GRAPHICS && selection.id == c.id
                    )
                }

                // Fixed center playhead line
                drawLine(
                    color = Color.White,
                    start = Offset(cX, 0f),
                    end = Offset(cX, h),
                    strokeWidth = 2.dp.toPx()
                )
                drawCircle(
                    color = StudioColors.Amber,
                    radius = 5.dp.toPx(),
                    center = Offset(cX, 10.dp.toPx())
                )
            }

            // Lightweight overlaid text labels for visible video & subtitle clips
            snapshot.videoClips.forEach { vc ->
                val xPx = centerPx + (vc.startMs - playheadMs) * pxPerMs
                val wPx = (vc.endMs - vc.startMs) * pxPerMs
                if (xPx + wPx > 0f && xPx < viewportWidthPx && wPx > 46f) {
                    val imgName = imgById[vc.imgId]?.name?.substringBeforeLast('.') ?: "Clip"
                    Text(
                        text = imgName,
                        fontSize = 10.sp,
                        color = StudioColors.TextPrimary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier
                            .offset { IntOffset(xPx.roundToInt() + 10, 0) }
                            .padding(top = 34.dp)
                            .widthIn(max = 110.dp)
                    )
                }
            }
            snapshot.cues.forEach { cue ->
                val xPx = centerPx + (cue.startMs - playheadMs) * pxPerMs
                val wPx = (cue.endMs - cue.startMs) * pxPerMs
                if (xPx + wPx > 0f && xPx < viewportWidthPx && wPx > 54f) {
                    Text(
                        text = cue.text,
                        fontSize = 10.sp,
                        color = StudioColors.TrackSubsText,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier
                            .offset { IntOffset(xPx.roundToInt() + 10, 0) }
                            .padding(top = 70.dp)
                            .widthIn(max = 120.dp)
                    )
                }
            }
        }
    }
}

@Composable
private fun TrackHeaderCell(
    label: String,
    accent: Color?,
    muted: Boolean,
    onToggle: () -> Unit
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .height(32.dp)
            .clickable(enabled = accent != null, onClick = onToggle)
            .padding(horizontal = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        Text(
            text = label,
            fontSize = 9.sp,
            fontWeight = FontWeight.Bold,
            fontFamily = JetBrainsMono,
            color = if (muted) StudioColors.TextMuted.copy(alpha = 0.4f) else (accent ?: StudioColors.TextPrimary)
        )
        if (accent != null) {
            Icon(
                imageVector = if (muted) Icons.Filled.VolumeOff else Icons.Filled.VolumeUp,
                contentDescription = "Mute $label",
                tint = if (muted) StudioColors.Danger else StudioColors.TextMuted,
                modifier = Modifier.size(13.dp)
            )
        }
    }
}

@Composable
private fun TimelineClipTable(
    snapshot: TimelineSnapshot,
    images: List<ImageAsset>,
    selection: TimelineSelection?,
    onSelectClip: (TrackType?, String?) -> Unit,
    onSeekMs: (Long) -> Unit,
    modifier: Modifier = Modifier
) {
    val imgById = remember(images) { images.associateBy { it.id } }
    LazyColumn(
        modifier = modifier
            .fillMaxWidth()
            .background(StudioColors.BgRoot)
            .padding(horizontal = 10.dp, vertical = 6.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp)
    ) {
        items(snapshot.videoClips, key = { it.id }) { clip ->
            val selected = selection?.track == TrackType.VIDEO && selection.id == clip.id
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(8.dp))
                    .background(StudioColors.BgPanel)
                    .border(
                        1.dp,
                        if (selected) StudioColors.Amber else StudioColors.Border,
                        RoundedCornerShape(8.dp)
                    )
                    .clickable {
                        onSelectClip(TrackType.VIDEO, clip.id)
                        onSeekMs(clip.startMs)
                    }
                    .padding(horizontal = 12.dp, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Text(
                    text = imgById[clip.imgId]?.name ?: clip.imgId,
                    color = StudioColors.TextPrimary,
                    fontSize = 12.sp,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f)
                )
                Text(
                    text = "${SrtParser.formatTime(clip.startMs)} → ${SrtParser.formatTime(clip.endMs)}",
                    fontFamily = JetBrainsMono,
                    fontSize = 11.sp,
                    color = StudioColors.Amber
                )
            }
        }
    }
}
