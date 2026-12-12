package com.example.docstudio.ui.screens

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.Redo
import androidx.compose.material.icons.automirrored.filled.Undo
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.R
import com.example.docstudio.engine.FrameRenderer
import com.example.docstudio.engine.SrtParser
import com.example.docstudio.model.ImageAsset
import com.example.docstudio.model.TrackType
import com.example.docstudio.ui.components.MultitrackTimeline
import com.example.docstudio.ui.theme.JetBrainsMono
import com.example.docstudio.ui.theme.StudioColors
import com.example.docstudio.ui.viewmodel.StudioUiState

enum class ActiveSheet {
    NONE, MEDIA, TRANSITION, CAMERA, TIMING, AUDIO, TEXT, SOUNDS, GRAPHICS, STYLE, MATCH, EXPORT, PROJECTS, SETTINGS
}

@Composable
fun EditorScreen(
    state: StudioUiState,
    bitmapProvider: (ImageAsset) -> android.graphics.Bitmap?,
    onBackHome: () -> Unit,
    onTogglePlay: () -> Unit,
    onSeekMs: (Long) -> Unit,
    onUndo: () -> Unit,
    onRedo: () -> Unit,
    onZoomDelta: (Float) -> Unit,
    onSelectClip: (TrackType?, String?) -> Unit,
    onToggleMute: (TrackType) -> Unit,
    onSplit: () -> Unit,
    onDuplicate: () -> Unit,
    onCopy: () -> Unit,
    onPaste: () -> Unit,
    onDelete: () -> Unit,
    onReplaceSelectedImage: () -> Unit,
    onOpenSheet: (ActiveSheet) -> Unit
) {
    var tableViewMode by remember { mutableStateOf(false) }
    val imgById = remember(state.images) { state.images.associateBy { it.id } }
    val (vidW, vidH) = remember(state.style.size) { SrtParser.parseDimensions(state.style.size) }
    val aspect = (vidW.toFloat() / vidH.toFloat()).coerceIn(0.45f, 2.2f)

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(StudioColors.BgRoot)
            .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Top + WindowInsetsSides.Horizontal))
    ) {
        // Top Header Bar
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .height(52.dp)
                .background(StudioColors.BgPanel)
                .padding(horizontal = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                modifier = Modifier.weight(1f)
            ) {
                IconButton(
                    onClick = onBackHome,
                    modifier = Modifier
                        .minimumInteractiveComponentSize()
                        .testTag("editor_home_button")
                ) {
                    Icon(
                        imageVector = Icons.AutoMirrored.Filled.ArrowBack,
                        contentDescription = "Back to Home",
                        tint = StudioColors.TextPrimary
                    )
                }
                Text(
                    text = state.projectName,
                    style = MaterialTheme.typography.titleSmall,
                    color = StudioColors.TextPrimary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier
                        .clickable { onOpenSheet(ActiveSheet.PROJECTS) }
                        .padding(horizontal = 6.dp, vertical = 8.dp)
                        .testTag("editor_project_title")
                )
            }

            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                // Live Cloud / Local Render Status Pill
                val cloud = state.cloud
                if (cloud.jobStatus.isNotBlank()) {
                    val pillColor = when (cloud.jobStatus) {
                        "done" -> StudioColors.Emerald
                        "failed" -> StudioColors.Danger
                        else -> StudioColors.Amber
                    }
                    val pillText = when (cloud.jobStatus) {
                        "done" -> "MP4 Ready"
                        "failed" -> "Failed"
                        else -> "${cloud.progress}%"
                    }
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(20.dp))
                            .background(pillColor.copy(alpha = 0.16f))
                            .border(1.dp, pillColor.copy(alpha = 0.6f), RoundedCornerShape(20.dp))
                            .clickable { onOpenSheet(ActiveSheet.EXPORT) }
                            .padding(horizontal = 10.dp, vertical = 5.dp)
                            .testTag("cloud_status_pill")
                    ) {
                        Text(
                            text = pillText,
                            fontSize = 11.sp,
                            fontFamily = JetBrainsMono,
                            fontWeight = FontWeight.Bold,
                            color = pillColor
                        )
                    }
                }

                Button(
                    onClick = { onOpenSheet(ActiveSheet.EXPORT) },
                    colors = ButtonDefaults.buttonColors(
                        containerColor = StudioColors.Amber,
                        contentColor = StudioColors.OnAmber
                    ),
                    contentPadding = PaddingValues(horizontal = 14.dp, vertical = 0.dp),
                    modifier = Modifier
                        .height(36.dp)
                        .testTag("editor_export_button")
                ) {
                    Icon(Icons.Filled.FileUpload, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(modifier = Modifier.width(4.dp))
                    Text(stringResource(R.string.export_button), fontWeight = FontWeight.Bold, fontSize = 13.sp)
                }
            }
        }

        // Preview Area + Multitrack Timeline
        BoxWithConstraints(
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth()
        ) {
            val isWide = maxWidth >= 820.dp
            if (isWide) {
                Row(modifier = Modifier.fillMaxSize()) {
                    Column(
                        modifier = Modifier
                            .weight(1f)
                            .fillMaxHeight(),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.Center
                    ) {
                        PreviewCanvasBox(
                            state = state,
                            aspect = aspect,
                            imgById = imgById,
                            bitmapProvider = bitmapProvider,
                            onTogglePlay = onTogglePlay,
                            modifier = Modifier
                                .weight(1f)
                                .padding(12.dp)
                        )
                        TransportRow(
                            state = state,
                            tableViewMode = tableViewMode,
                            onTogglePlay = onTogglePlay,
                            onUndo = onUndo,
                            onRedo = onRedo,
                            onZoomDelta = onZoomDelta,
                            onToggleTable = { tableViewMode = !tableViewMode }
                        )
                    }
                    MultitrackTimeline(
                        snapshot = state.snapshot,
                        images = state.images,
                        voiceAsset = state.voiceAsset,
                        musicAsset = state.musicAsset,
                        selection = state.selection,
                        playheadMs = state.playheadMs,
                        totalDurationMs = state.totalDurationMs,
                        pxPerSec = state.timelineZoomPxPerSec,
                        tableViewMode = tableViewMode,
                        onSeekMs = onSeekMs,
                        onSelectClip = onSelectClip,
                        onToggleMute = onToggleMute,
                        modifier = Modifier
                            .weight(1f)
                            .fillMaxHeight()
                    )
                }
            } else {
                Column(modifier = Modifier.fillMaxSize()) {
                    PreviewCanvasBox(
                        state = state,
                        aspect = aspect,
                        imgById = imgById,
                        bitmapProvider = bitmapProvider,
                        onTogglePlay = onTogglePlay,
                        modifier = Modifier
                            .weight(0.46f)
                            .fillMaxWidth()
                            .padding(horizontal = 12.dp, vertical = 8.dp)
                    )
                    TransportRow(
                        state = state,
                        tableViewMode = tableViewMode,
                        onTogglePlay = onTogglePlay,
                        onUndo = onUndo,
                        onRedo = onRedo,
                        onZoomDelta = onZoomDelta,
                        onToggleTable = { tableViewMode = !tableViewMode }
                    )
                    MultitrackTimeline(
                        snapshot = state.snapshot,
                        images = state.images,
                        voiceAsset = state.voiceAsset,
                        musicAsset = state.musicAsset,
                        selection = state.selection,
                        playheadMs = state.playheadMs,
                        totalDurationMs = state.totalDurationMs,
                        pxPerSec = state.timelineZoomPxPerSec,
                        tableViewMode = tableViewMode,
                        onSeekMs = onSeekMs,
                        onSelectClip = onSelectClip,
                        onToggleMute = onToggleMute,
                        modifier = Modifier
                            .weight(0.54f)
                            .fillMaxWidth()
                    )
                }
            }
        }

        // Bottom Contextual Tool Bar
        BottomContextualToolbar(
            state = state,
            onSplit = onSplit,
            onDuplicate = onDuplicate,
            onCopy = onCopy,
            onPaste = onPaste,
            onDelete = onDelete,
            onClearSelection = { onSelectClip(null, null) },
            onReplaceImage = onReplaceSelectedImage,
            onOpenSheet = onOpenSheet
        )
    }
}

@Composable
private fun PreviewCanvasBox(
    state: StudioUiState,
    aspect: Float,
    imgById: Map<String, ImageAsset>,
    bitmapProvider: (ImageAsset) -> android.graphics.Bitmap?,
    onTogglePlay: () -> Unit,
    modifier: Modifier = Modifier
) {
    Box(
        modifier = modifier,
        contentAlignment = Alignment.Center
    ) {
        Box(
            modifier = Modifier
                .aspectRatio(aspect)
                .clip(RoundedCornerShape(10.dp))
                .border(1.dp, StudioColors.Border, RoundedCornerShape(10.dp))
                .clickable(onClick = onTogglePlay)
                .testTag("preview_canvas")
        ) {
            Canvas(modifier = Modifier.fillMaxSize()) {
                drawIntoCanvas { canvas ->
                    FrameRenderer.drawCanvasFrame(
                        canvas = canvas.nativeCanvas,
                        width = size.width,
                        height = size.height,
                        timeMs = state.playheadMs,
                        clips = state.snapshot.videoClips,
                        imagesById = imgById,
                        bitmapProvider = bitmapProvider,
                        motionClips = if (state.snapshot.mutes.graphics) emptyList() else state.snapshot.motionClips,
                        cues = state.snapshot.cues,
                        defaultMotion = state.style.motion,
                        fillFrame = state.style.fill,
                        showSubs = state.style.subs && !state.snapshot.mutes.subtitles,
                        subtitleStyle = state.style.subtitleStyle
                    )
                }
            }

            if (state.localExport.running) {
                Box(
                    modifier = Modifier
                        .align(Alignment.TopEnd)
                        .padding(8.dp)
                        .clip(RoundedCornerShape(20.dp))
                        .background(Color.Black.copy(alpha = 0.72f))
                        .padding(horizontal = 10.dp, vertical = 4.dp)
                ) {
                    Text(
                        text = "${(state.localExport.progress * 100).toInt()}%",
                        fontFamily = JetBrainsMono,
                        fontSize = 11.sp,
                        color = StudioColors.Amber
                    )
                }
            }
        }
    }
}

@Composable
private fun TransportRow(
    state: StudioUiState,
    tableViewMode: Boolean,
    onTogglePlay: () -> Unit,
    onUndo: () -> Unit,
    onRedo: () -> Unit,
    onZoomDelta: (Float) -> Unit,
    onToggleTable: () -> Unit
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .height(48.dp)
            .background(StudioColors.BgPanel)
            .border(0.5.dp, StudioColors.Border)
            .padding(horizontal = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        Text(
            text = "${SrtParser.formatTime(state.playheadMs)} / ${SrtParser.formatTime(state.totalDurationMs)}",
            fontFamily = JetBrainsMono,
            fontSize = 11.sp,
            color = StudioColors.TextPrimary
        )

        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(2.dp)) {
            IconButton(
                onClick = onUndo,
                enabled = state.canUndo,
                modifier = Modifier.testTag("transport_undo")
            ) {
                Icon(
                    imageVector = Icons.AutoMirrored.Filled.Undo,
                    contentDescription = "Undo",
                    tint = if (state.canUndo) StudioColors.TextPrimary else StudioColors.TextMuted.copy(alpha = 0.35f),
                    modifier = Modifier.size(19.dp)
                )
            }

            Box(
                modifier = Modifier
                    .size(36.dp)
                    .clip(CircleShape)
                    .background(StudioColors.Amber)
                    .clickable(onClick = onTogglePlay)
                    .testTag("transport_play_pause"),
                contentAlignment = Alignment.Center
            ) {
                Icon(
                    imageVector = if (state.isPlaying) Icons.Filled.Pause else Icons.Filled.PlayArrow,
                    contentDescription = if (state.isPlaying) "Pause" else "Play",
                    tint = StudioColors.OnAmber
                )
            }

            IconButton(
                onClick = onRedo,
                enabled = state.canRedo,
                modifier = Modifier.testTag("transport_redo")
            ) {
                Icon(
                    imageVector = Icons.AutoMirrored.Filled.Redo,
                    contentDescription = "Redo",
                    tint = if (state.canRedo) StudioColors.TextPrimary else StudioColors.TextMuted.copy(alpha = 0.35f),
                    modifier = Modifier.size(19.dp)
                )
            }
        }

        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(
                onClick = { onZoomDelta(-18f) },
                modifier = Modifier.testTag("transport_zoom_out")
            ) {
                Icon(Icons.Filled.ZoomOut, contentDescription = "Zoom out", tint = StudioColors.TextMuted, modifier = Modifier.size(18.dp))
            }
            IconButton(
                onClick = { onZoomDelta(18f) },
                modifier = Modifier.testTag("transport_zoom_in")
            ) {
                Icon(Icons.Filled.ZoomIn, contentDescription = "Zoom in", tint = StudioColors.TextMuted, modifier = Modifier.size(18.dp))
            }
            IconButton(
                onClick = onToggleTable,
                modifier = Modifier.testTag("transport_table_toggle")
            ) {
                Icon(
                    imageVector = Icons.Filled.TableRows,
                    contentDescription = "Toggle clip table",
                    tint = if (tableViewMode) StudioColors.Amber else StudioColors.TextMuted,
                    modifier = Modifier.size(18.dp)
                )
            }
        }
    }
}

@Composable
private fun BottomContextualToolbar(
    state: StudioUiState,
    onSplit: () -> Unit,
    onDuplicate: () -> Unit,
    onCopy: () -> Unit,
    onPaste: () -> Unit,
    onDelete: () -> Unit,
    onClearSelection: () -> Unit,
    onReplaceImage: () -> Unit,
    onOpenSheet: (ActiveSheet) -> Unit
) {
    val sel = state.selection
    val scroll = rememberScrollState()
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .background(StudioColors.BgPanel)
            .border(0.5.dp, StudioColors.Border)
            .navigationBarsPadding()
            .horizontalScroll(scroll)
            .padding(horizontal = 6.dp, vertical = 6.dp),
        horizontalArrangement = Arrangement.spacedBy(4.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        if (sel == null) {
            ToolbarItem(Icons.Filled.PermMedia, "Media", testTag = "tool_media") { onOpenSheet(ActiveSheet.MEDIA) }
            ToolbarItem(Icons.Filled.GraphicEq, "Audio", testTag = "tool_audio") { onOpenSheet(ActiveSheet.AUDIO) }
            ToolbarItem(Icons.Filled.Subtitles, "Text", testTag = "tool_text") { onOpenSheet(ActiveSheet.TEXT) }
            ToolbarItem(Icons.Filled.VolumeUp, "Sounds", testTag = "tool_sounds") { onOpenSheet(ActiveSheet.SOUNDS) }
            ToolbarItem(Icons.Filled.Layers, "Graphics", testTag = "tool_graphics") { onOpenSheet(ActiveSheet.GRAPHICS) }
            ToolbarItem(Icons.Filled.Tune, "Style", testTag = "tool_style") { onOpenSheet(ActiveSheet.STYLE) }
            ToolbarItem(Icons.Filled.AutoFixHigh, "Match", testTag = "tool_match") { onOpenSheet(ActiveSheet.MATCH) }
            if (state.hasClipboard) {
                ToolbarItem(Icons.Filled.ContentPaste, "Paste", tint = StudioColors.Amber, testTag = "tool_paste") { onPaste() }
            }
            ToolbarItem(Icons.Filled.FolderOpen, "Projects", testTag = "tool_projects") { onOpenSheet(ActiveSheet.PROJECTS) }
            ToolbarItem(Icons.Filled.Settings, "Settings", testTag = "tool_settings") { onOpenSheet(ActiveSheet.SETTINGS) }
        } else {
            ToolbarItem(Icons.Filled.Check, "Done", tint = StudioColors.Amber, testTag = "tool_done") { onClearSelection() }
            ToolbarItem(Icons.Filled.ContentCut, "Split", testTag = "tool_split") { onSplit() }
            ToolbarItem(Icons.Filled.ControlPointDuplicate, "Duplicate", testTag = "tool_duplicate") { onDuplicate() }
            ToolbarItem(Icons.Filled.ContentCopy, "Copy", testTag = "tool_copy") { onCopy() }
            ToolbarItem(Icons.Filled.Schedule, "Timing", testTag = "tool_timing") { onOpenSheet(ActiveSheet.TIMING) }
            if (sel.track == TrackType.VIDEO) {
                ToolbarItem(Icons.Filled.AutoAwesomeMotion, "Transition", testTag = "tool_transition") { onOpenSheet(ActiveSheet.TRANSITION) }
                ToolbarItem(Icons.Filled.Videocam, "Camera", testTag = "tool_camera") { onOpenSheet(ActiveSheet.CAMERA) }
                ToolbarItem(Icons.Filled.SwapHoriz, "Replace", testTag = "tool_replace") { onReplaceImage() }
            }
            if (sel.track == TrackType.VOICE || sel.track == TrackType.MUSIC || sel.track == TrackType.SFX) {
                ToolbarItem(Icons.Filled.VolumeUp, "Volume", testTag = "tool_volume") { onOpenSheet(ActiveSheet.AUDIO) }
            }
            if (sel.track == TrackType.SUBTITLES) {
                ToolbarItem(Icons.Filled.Edit, "Edit text", testTag = "tool_edit_text") { onOpenSheet(ActiveSheet.TEXT) }
            }
            if (sel.track == TrackType.GRAPHICS) {
                ToolbarItem(Icons.Filled.Layers, "Edit GFX", testTag = "tool_edit_gfx") { onOpenSheet(ActiveSheet.GRAPHICS) }
            }
            ToolbarItem(Icons.Filled.Delete, "Delete", tint = StudioColors.Danger, testTag = "tool_delete") { onDelete() }
        }
    }
}

@Composable
private fun ToolbarItem(
    icon: ImageVector,
    label: String,
    tint: Color = StudioColors.TextPrimary,
    testTag: String,
    onClick: () -> Unit
) {
    Column(
        modifier = Modifier
            .minimumInteractiveComponentSize()
            .clip(RoundedCornerShape(10.dp))
            .clickable(onClick = onClick)
            .padding(horizontal = 10.dp, vertical = 6.dp)
            .testTag(testTag),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(3.dp)
    ) {
        Icon(imageVector = icon, contentDescription = label, tint = tint, modifier = Modifier.size(20.dp))
        Text(text = label, fontSize = 10.sp, color = tint, maxLines = 1)
    }
}
