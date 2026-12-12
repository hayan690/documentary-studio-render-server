package com.example.docstudio.ui.sheets

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.docstudio.engine.AudioSynthAndMixer
import com.example.docstudio.engine.FrameRenderer
import com.example.docstudio.engine.SrtParser
import com.example.docstudio.engine.TimelineActions
import com.example.docstudio.model.*
import com.example.docstudio.ui.theme.JetBrainsMono
import com.example.docstudio.ui.theme.StudioColors
import com.example.docstudio.ui.viewmodel.StudioUiState
import kotlin.math.roundToInt

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun StudioSheetContainer(
    title: String,
    onDismiss: () -> Unit,
    content: @Composable ColumnScope.() -> Unit
) {
    ModalBottomSheet(
        onDismissRequest = onDismiss,
        containerColor = StudioColors.BgPanel,
        contentColor = StudioColors.TextPrimary
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .padding(horizontal = 16.dp)
                .padding(bottom = 20.dp)
        ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(bottom = 12.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Text(
                    text = title,
                    style = MaterialTheme.typography.titleMedium,
                    color = StudioColors.TextPrimary
                )
                IconButton(onClick = onDismiss) {
                    Icon(Icons.Filled.Close, contentDescription = "Close $title", tint = StudioColors.TextMuted)
                }
            }
            content()
        }
    }
}

@Composable
fun LabeledSlider(
    label: String,
    valueLabel: String,
    value: Float,
    range: ClosedFloatingPointRange<Float>,
    onValueChange: (Float) -> Unit
) {
    Column(modifier = Modifier.fillMaxWidth()) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Text(label, fontSize = 12.sp, color = StudioColors.TextMuted)
            Text(valueLabel, fontSize = 12.sp, fontFamily = JetBrainsMono, color = StudioColors.Amber)
        }
        Slider(
            value = value.coerceIn(range.start, range.endInclusive),
            onValueChange = onValueChange,
            valueRange = range,
            colors = SliderDefaults.colors(
                thumbColor = StudioColors.Amber,
                activeTrackColor = StudioColors.Amber
            )
        )
    }
}

@Composable
fun MediaSheetContent(
    state: StudioUiState,
    bitmapProvider: (ImageAsset) -> android.graphics.Bitmap?,
    onImportZip: () -> Unit,
    onPickImages: () -> Unit,
    onPickSrt: () -> Unit,
    onPickVoice: () -> Unit,
    onPickMusic: () -> Unit,
    onSelectBuiltInMusic: (com.example.docstudio.engine.BuiltInMusicOption) -> Unit,
    onRemoveVoice: () -> Unit,
    onRemoveMusic: () -> Unit,
    onRemoveSubs: () -> Unit
) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState()),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Button(
                onClick = onImportZip,
                colors = ButtonDefaults.buttonColors(containerColor = StudioColors.Amber, contentColor = StudioColors.OnAmber),
                modifier = Modifier.weight(1f).testTag("media_import_zip")
            ) {
                Icon(Icons.Filled.FolderZip, contentDescription = null, modifier = Modifier.size(16.dp))
                Spacer(Modifier.width(6.dp))
                Text("Import ZIP", fontWeight = FontWeight.Bold, fontSize = 12.sp)
            }
            OutlinedButton(
                onClick = onPickImages,
                modifier = Modifier.weight(1f).testTag("media_pick_images")
            ) {
                Icon(Icons.Filled.Image, contentDescription = null, tint = StudioColors.Amber, modifier = Modifier.size(16.dp))
                Spacer(Modifier.width(6.dp))
                Text("Add Images", fontSize = 12.sp, color = StudioColors.TextPrimary)
            }
        }

        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedButton(onClick = onPickVoice, modifier = Modifier.weight(1f).testTag("media_pick_voice")) {
                Text("Voiceover", fontSize = 12.sp, color = StudioColors.TextPrimary)
            }
            OutlinedButton(onClick = onPickMusic, modifier = Modifier.weight(1f).testTag("media_pick_music")) {
                Text("Music File", fontSize = 12.sp, color = StudioColors.TextPrimary)
            }
            OutlinedButton(onClick = onPickSrt, modifier = Modifier.weight(1f).testTag("media_pick_srt")) {
                Text("SRT Subs", fontSize = 12.sp, color = StudioColors.TextPrimary)
            }
        }

        // Active Tracks Summary + Remove Chips
        if (state.voiceAsset != null || state.musicAsset != null || state.snapshot.cues.isNotEmpty()) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(10.dp))
                    .background(StudioColors.BgRoot)
                    .border(1.dp, StudioColors.Border, RoundedCornerShape(10.dp))
                    .padding(10.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                Text("LOADED MEDIA", fontSize = 10.sp, fontWeight = FontWeight.Bold, color = StudioColors.TextMuted)
                state.voiceAsset?.let { v ->
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween, modifier = Modifier.fillMaxWidth()) {
                        Text("Voice: ${v.name} (${SrtParser.formatTimeShort(v.durationMs)})", fontSize = 12.sp, color = StudioColors.TrackVoiceWave, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                        TextButton(onClick = onRemoveVoice) { Text("Remove", color = StudioColors.Danger, fontSize = 11.sp) }
                    }
                }
                state.musicAsset?.let { m ->
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween, modifier = Modifier.fillMaxWidth()) {
                        Text("Music: ${m.name}", fontSize = 12.sp, color = StudioColors.TrackMusicWave, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                        TextButton(onClick = onRemoveMusic) { Text("Remove", color = StudioColors.Danger, fontSize = 11.sp) }
                    }
                }
                if (state.snapshot.cues.isNotEmpty()) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween, modifier = Modifier.fillMaxWidth()) {
                        Text("Subtitles: ${state.snapshot.cues.size} cues", fontSize = 12.sp, color = StudioColors.TrackSubsText)
                        TextButton(onClick = onRemoveSubs) { Text("Clear", color = StudioColors.Danger, fontSize = 11.sp) }
                    }
                }
            }
        }

        // Built-in Documentary Music Beds
        Text("BUILT-IN BACKGROUND MUSIC", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = StudioColors.TextMuted)
        LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            items(AudioSynthAndMixer.BUILTIN_MUSIC_OPTIONS) { opt ->
                val active = state.musicAsset?.builtInMusicId == opt.id
                Column(
                    modifier = Modifier
                        .width(142.dp)
                        .clip(RoundedCornerShape(10.dp))
                        .background(if (active) StudioColors.Amber.copy(alpha = 0.16f) else StudioColors.BgElevated)
                        .border(1.dp, if (active) StudioColors.Amber else StudioColors.Border, RoundedCornerShape(10.dp))
                        .clickable { onSelectBuiltInMusic(opt) }
                        .padding(10.dp)
                ) {
                    Text(opt.label, fontSize = 12.sp, fontWeight = FontWeight.Bold, color = StudioColors.TextPrimary)
                    Text(opt.description, fontSize = 10.sp, color = StudioColors.TextMuted, maxLines = 2)
                }
            }
        }

        // Loaded Images Carousel
        Text("IMAGES (${state.images.size})", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = StudioColors.TextMuted)
        LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            items(state.images, key = { it.id }) { img ->
                val bmp = remember(img.id, img.filePath) { bitmapProvider(img) }
                Column(
                    modifier = Modifier
                        .width(86.dp)
                        .clip(RoundedCornerShape(8.dp))
                        .background(StudioColors.BgElevated)
                        .border(1.dp, StudioColors.Border, RoundedCornerShape(8.dp))
                ) {
                    if (bmp != null) {
                        Image(
                            bitmap = bmp.asImageBitmap(),
                            contentDescription = img.name,
                            contentScale = ContentScale.Crop,
                            modifier = Modifier.fillMaxWidth().height(54.dp)
                        )
                    } else {
                        Box(
                            modifier = Modifier.fillMaxWidth().height(54.dp).background(StudioColors.TrackVideoBg),
                            contentAlignment = Alignment.Center
                        ) {
                            Icon(Icons.Filled.Photo, contentDescription = null, tint = StudioColors.Amber)
                        }
                    }
                    Text(
                        text = img.name,
                        fontSize = 10.sp,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        color = StudioColors.TextPrimary,
                        modifier = Modifier.padding(4.dp)
                    )
                }
            }
        }
    }
}

@Composable
fun TransitionSheetContent(
    clip: VideoClip,
    onUpdate: (VideoClip) -> Unit
) {
    var editingOut by remember { mutableStateOf(false) }
    val currentId = if (editingOut) clip.out else clip.`in`

    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
            FilterChip(
                selected = !editingOut,
                onClick = { editingOut = false },
                label = { Text("Enter (${TransitionId.fromId(clip.`in`).label})") },
                modifier = Modifier.weight(1f)
            )
            FilterChip(
                selected = editingOut,
                onClick = { editingOut = true },
                label = { Text("Leave (${TransitionId.fromId(clip.out).label})") },
                modifier = Modifier.weight(1f)
            )
        }

        LazyColumn(
            modifier = Modifier.heightIn(max = 320.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            items(TransitionId.entries) { tr ->
                val selected = tr.id == currentId
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(8.dp))
                        .background(if (selected) StudioColors.Amber.copy(alpha = 0.16f) else StudioColors.BgElevated)
                        .border(1.dp, if (selected) StudioColors.Amber else StudioColors.Border, RoundedCornerShape(8.dp))
                        .clickable {
                            onUpdate(
                                if (editingOut) clip.copy(out = tr.id, manualOut = true)
                                else clip.copy(`in` = tr.id, manualIn = true)
                            )
                        }
                        .padding(horizontal = 12.dp, vertical = 12.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(tr.label, color = StudioColors.TextPrimary, fontSize = 13.sp, fontWeight = FontWeight.Medium)
                    if (selected) Icon(Icons.Filled.Check, contentDescription = null, tint = StudioColors.Amber)
                }
            }
        }
    }
}

@Composable
fun CameraSheetContent(
    clip: VideoClip,
    defaultMotion: String,
    onUpdate: (VideoClip) -> Unit
) {
    var tab by remember { mutableIntStateOf(0) } // 0 = Camera Motion, 1 = Image Adjustments
    val adj = clip.adjustments ?: ImageAdjustments()

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState()),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
            FilterChip(selected = tab == 0, onClick = { tab = 0 }, label = { Text("Camera Motion") }, modifier = Modifier.weight(1f))
            FilterChip(selected = tab == 1, onClick = { tab = 1 }, label = { Text("Image Adjustments") }, modifier = Modifier.weight(1f))
        }

        if (tab == 0) {
            Text("PRESET MOTION", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = StudioColors.TextMuted)
            LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                item {
                    val isDefault = clip.cameraMode == null
                    FilterChip(
                        selected = isDefault,
                        onClick = { onUpdate(clip.copy(cameraMode = null, cameraKeyframes = null, manualCamera = false)) },
                        label = { Text("Project Default") }
                    )
                }
                items(ZoomMotion.entries) { zm ->
                    val selected = clip.cameraMode == zm.id
                    FilterChip(
                        selected = selected,
                        onClick = {
                            onUpdate(
                                clip.copy(
                                    cameraMode = zm.id,
                                    cameraKeyframes = FrameRenderer.buildPresetKeyframes(zm.id, 0),
                                    manualCamera = true
                                )
                            )
                        },
                        label = { Text(zm.label) }
                    )
                }
            }

            LabeledSlider(
                label = "Handheld shake",
                valueLabel = "${(clip.cameraShake * 100).roundToInt()}%",
                value = clip.cameraShake,
                range = 0f..1f
            ) { shake ->
                onUpdate(clip.copy(cameraShake = shake, manualCamera = true))
            }

            val kfs = clip.cameraKeyframes ?: FrameRenderer.buildPresetKeyframes(clip.cameraMode ?: defaultMotion, 0)
            if (kfs.size >= 2) {
                val startKf = kfs.first()
                val endKf = kfs.last()
                Text("START FOCUS & ZOOM", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = StudioColors.TextMuted)
                LabeledSlider("Start Zoom", "${(startKf.zoom * 100).roundToInt()}%", startKf.zoom, 0.9f..2.0f) { z ->
                    val next = kfs.mapIndexed { i, k -> if (i == 0) k.copy(zoom = z) else k }
                    onUpdate(clip.copy(cameraMode = "custom", cameraKeyframes = next, manualCamera = true))
                }
                LabeledSlider("End Zoom", "${(endKf.zoom * 100).roundToInt()}%", endKf.zoom, 0.9f..2.0f) { z ->
                    val next = kfs.mapIndexed { i, k -> if (i == kfs.lastIndex) k.copy(zoom = z) else k }
                    onUpdate(clip.copy(cameraMode = "custom", cameraKeyframes = next, manualCamera = true))
                }
                LabeledSlider("End Pan X", "${(endKf.x * 100).roundToInt()}%", endKf.x, 0f..1f) { x ->
                    val next = kfs.mapIndexed { i, k -> if (i == kfs.lastIndex) k.copy(x = x) else k }
                    onUpdate(clip.copy(cameraMode = "custom", cameraKeyframes = next, manualCamera = true))
                }
                LabeledSlider("End Pan Y", "${(endKf.y * 100).roundToInt()}%", endKf.y, 0f..1f) { y ->
                    val next = kfs.mapIndexed { i, k -> if (i == kfs.lastIndex) k.copy(y = y) else k }
                    onUpdate(clip.copy(cameraMode = "custom", cameraKeyframes = next, manualCamera = true))
                }
            }
        } else {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                Text("Non-destructive adjustments", fontSize = 12.sp, color = StudioColors.TextMuted)
                TextButton(onClick = { onUpdate(clip.copy(adjustments = null)) }) {
                    Text("Restore original", color = StudioColors.Amber)
                }
            }
            LabeledSlider("Scale", "${(adj.scale * 100).roundToInt()}%", adj.scale, 0.5f..2.5f) {
                onUpdate(clip.copy(adjustments = adj.copy(scale = it)))
            }
            LabeledSlider("Rotate", "${adj.rotationDeg.roundToInt()}°", adj.rotationDeg, -180f..180f) {
                onUpdate(clip.copy(adjustments = adj.copy(rotationDeg = it)))
            }
            LabeledSlider("Crop Offset X", "${(adj.cropX * 100).roundToInt()}%", adj.cropX, -0.5f..0.5f) {
                onUpdate(clip.copy(adjustments = adj.copy(cropX = it)))
            }
            LabeledSlider("Crop Offset Y", "${(adj.cropY * 100).roundToInt()}%", adj.cropY, -0.5f..0.5f) {
                onUpdate(clip.copy(adjustments = adj.copy(cropY = it)))
            }
            LabeledSlider("Opacity", "${(adj.opacity * 100).roundToInt()}%", adj.opacity, 0f..1f) {
                onUpdate(clip.copy(adjustments = adj.copy(opacity = it)))
            }
            LabeledSlider("Brightness", "${adj.brightness.roundToInt()}%", adj.brightness, 50f..150f) {
                onUpdate(clip.copy(adjustments = adj.copy(brightness = it)))
            }
            LabeledSlider("Contrast", "${adj.contrast.roundToInt()}%", adj.contrast, 50f..150f) {
                onUpdate(clip.copy(adjustments = adj.copy(contrast = it)))
            }
            LabeledSlider("Saturation", "${adj.saturation.roundToInt()}%", adj.saturation, 0f..200f) {
                onUpdate(clip.copy(adjustments = adj.copy(saturation = it)))
            }
            LabeledSlider("Temperature", "${adj.temperature.roundToInt()}", adj.temperature, -50f..50f) {
                onUpdate(clip.copy(adjustments = adj.copy(temperature = it)))
            }
            LabeledSlider("Vignette", "${adj.vignette.roundToInt()}%", adj.vignette, 0f..100f) {
                onUpdate(clip.copy(adjustments = adj.copy(vignette = it)))
            }
        }
    }
}

@Composable
fun TimingSheetContent(
    startMs: Long,
    endMs: Long,
    onNudgeStart: (Long) -> Unit,
    onNudgeEnd: (Long) -> Unit
) {
    val deltas = listOf(-1000L to "-1s", -100L to "-0.1s", -10L to "-10ms", 10L to "+10ms", 100L to "+0.1s", 1000L to "+1s")
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(
            text = "Duration: ${SrtParser.formatSecDisplay(endMs - startMs)}s  (${SrtParser.formatTime(startMs)} → ${SrtParser.formatTime(endMs)})",
            fontFamily = JetBrainsMono,
            fontSize = 12.sp,
            color = StudioColors.Amber
        )

        Text("MOVE CLIP START (${startMs}ms)", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = StudioColors.TextMuted)
        LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            items(deltas) { (d, lbl) ->
                OutlinedButton(onClick = { onNudgeStart(d) }, contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp)) {
                    Text(lbl, fontFamily = JetBrainsMono, fontSize = 11.sp, color = StudioColors.TextPrimary)
                }
            }
        }

        Text("TRIM CLIP END (${endMs}ms)", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = StudioColors.TextMuted)
        LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            items(deltas) { (d, lbl) ->
                OutlinedButton(onClick = { onNudgeEnd(d) }, contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp)) {
                    Text(lbl, fontFamily = JetBrainsMono, fontSize = 11.sp, color = StudioColors.TextPrimary)
                }
            }
        }
    }
}

@Composable
fun StyleSheetContent(
    state: StudioUiState,
    onUpdateStyle: ((ProjectStyle) -> ProjectStyle) -> Unit,
    onResetTimingToSrt: () -> Unit
) {
    val st = state.style
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState()),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Text("VIDEO FORMAT & FRAME RATE", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = StudioColors.TextMuted)
        LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            items(AVAILABLE_VIDEO_SIZES) { sz ->
                FilterChip(
                    selected = st.size == sz.value,
                    onClick = { onUpdateStyle { it.copy(size = sz.value) } },
                    label = { Text(sz.label, fontSize = 11.sp) }
                )
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            listOf(24, 25, 30, 60).forEach { fps ->
                FilterChip(
                    selected = st.fps == fps,
                    onClick = { onUpdateStyle { it.copy(fps = fps) } },
                    label = { Text("$fps FPS", fontFamily = JetBrainsMono, fontSize = 11.sp) }
                )
            }
        }

        Text("IMAGE TIMING MODE", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = StudioColors.TextMuted)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            FilterChip(
                selected = st.mode == "spread",
                onClick = { onUpdateStyle { it.copy(mode = "spread") } },
                label = { Text("Spread over audio/SRT") }
            )
            FilterChip(
                selected = st.mode == "line",
                onClick = { onUpdateStyle { it.copy(mode = "line") } },
                label = { Text("One per subtitle") }
            )
        }
        if (state.snapshot.hasManualVideoTiming) {
            OutlinedButton(onClick = onResetTimingToSrt, modifier = Modifier.fillMaxWidth()) {
                Text("Reset manual video timing to SRT", color = StudioColors.Amber)
            }
        }

        Text("DEFAULT CAMERA MOTION", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = StudioColors.TextMuted)
        LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            items(ZoomMotion.entries) { zm ->
                FilterChip(
                    selected = st.motion == zm.id,
                    onClick = { onUpdateStyle { it.copy(motion = zm.id) } },
                    label = { Text(zm.label, fontSize = 11.sp) }
                )
            }
        }

        Text("DEFAULT TRANSITION", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = StudioColors.TextMuted)
        LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            item {
                FilterChip(
                    selected = st.allIn == "mix",
                    onClick = { onUpdateStyle { it.copy(allIn = "mix", allOut = "mix") } },
                    label = { Text("Mix (varied)") }
                )
            }
            items(TransitionId.entries) { tr ->
                FilterChip(
                    selected = st.allIn == tr.id,
                    onClick = { onUpdateStyle { it.copy(allIn = tr.id, allOut = tr.id) } },
                    label = { Text(tr.label, fontSize = 11.sp) }
                )
            }
        }

        Text("AUTO CUT SOUND EFFECT", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = StudioColors.TextMuted)
        LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            item {
                FilterChip(
                    selected = st.allSfx.isBlank(),
                    onClick = { onUpdateStyle { it.copy(allSfx = "") } },
                    label = { Text("None") }
                )
            }
            items(listOf("Soft click", "Whoosh", "Pop", "Camera shutter", "mix")) { sfx ->
                FilterChip(
                    selected = st.allSfx == sfx,
                    onClick = { onUpdateStyle { it.copy(allSfx = sfx) } },
                    label = { Text(if (sfx == "mix") "Mix" else sfx, fontSize = 11.sp) }
                )
            }
        }

        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            Text("Fill frame (crop edges to fill aspect)", fontSize = 13.sp, color = StudioColors.TextPrimary)
            Switch(checked = st.fill, onCheckedChange = { v -> onUpdateStyle { it.copy(fill = v) } })
        }
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            Text("Show subtitles", fontSize = 13.sp, color = StudioColors.TextPrimary)
            Switch(checked = st.subs, onCheckedChange = { v -> onUpdateStyle { it.copy(subs = v) } })
        }
    }
}
