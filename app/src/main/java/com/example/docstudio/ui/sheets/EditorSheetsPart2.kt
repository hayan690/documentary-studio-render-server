package com.example.docstudio.ui.sheets

import androidx.compose.foundation.Canvas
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
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.docstudio.engine.MotionGraphicsRenderer
import com.example.docstudio.engine.SrtParser
import com.example.docstudio.engine.TimelineActions
import com.example.docstudio.model.*
import com.example.docstudio.ui.theme.JetBrainsMono
import com.example.docstudio.ui.theme.StudioColors
import com.example.docstudio.ui.viewmodel.StudioUiState
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlin.math.roundToInt

@Composable
fun AudioSheetContent(
    state: StudioUiState,
    onUpdateAudioClip: (TrackType, String, (AudioClip) -> AudioClip) -> Unit,
    onUpdateSfxClip: (String, (SfxClip) -> SfxClip) -> Unit,
    onUpdateDucking: ((AudioDuckingSettings) -> AudioDuckingSettings) -> Unit,
    onToggleMute: (TrackType) -> Unit,
    onFixClipping: () -> Unit,
    onOpenSoundLibrary: () -> Unit
) {
    val sel = state.selection
    val selVoice = if (sel?.track == TrackType.VOICE) state.snapshot.voiceClips.find { it.id == sel.id } else null
    val selMusic = if (sel?.track == TrackType.MUSIC) state.snapshot.musicClips.find { it.id == sel.id } else null
    val selSfx = if (sel?.track == TrackType.SFX) state.snapshot.sfxClips.find { it.id == sel.id } else null
    val duck = state.style.ducking

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState()),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        // Headroom Analyzer Card
        val hr = state.headroomReport
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(10.dp))
                .background(if (hr.isClippingRisk) Color(0xFF3A1D1B) else StudioColors.BgRoot)
                .border(1.dp, if (hr.isClippingRisk) StudioColors.Danger else StudioColors.Border, RoundedCornerShape(10.dp))
                .padding(12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text("AUDIO HEADROOM", fontSize = 10.sp, fontWeight = FontWeight.Bold, color = StudioColors.TextMuted)
                Text(hr.summary, fontSize = 12.sp, color = if (hr.isClippingRisk) StudioColors.Danger else StudioColors.Emerald)
            }
            if (hr.isClippingRisk) {
                Button(
                    onClick = onFixClipping,
                    colors = ButtonDefaults.buttonColors(containerColor = StudioColors.Amber, contentColor = StudioColors.OnAmber)
                ) {
                    Text("Auto-fix", fontWeight = FontWeight.Bold, fontSize = 11.sp)
                }
            }
        }

        // Selected Audio Clip Controls
        if (selVoice != null || selMusic != null) {
            val clip = (selVoice ?: selMusic)!!
            val track = if (selVoice != null) TrackType.VOICE else TrackType.MUSIC
            Text("CLIP: ${clip.name}", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = StudioColors.Amber)
            LabeledSlider("Volume", "${(clip.volume * 100).roundToInt()}%", clip.volume, 0f..1.8f) { v ->
                onUpdateAudioClip(track, clip.id) { it.copy(volume = v) }
            }
            LabeledSlider("Fade In", "${clip.fadeInMs}ms", clip.fadeInMs.toFloat(), 0f..4000f) { ms ->
                onUpdateAudioClip(track, clip.id) { it.copy(fadeInMs = ms.toLong()) }
            }
            LabeledSlider("Fade Out", "${clip.fadeOutMs}ms", clip.fadeOutMs.toFloat(), 0f..4000f) { ms ->
                onUpdateAudioClip(track, clip.id) { it.copy(fadeOutMs = ms.toLong()) }
            }
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                Text("Normalize peak (-1 dBFS)", fontSize = 13.sp, color = StudioColors.TextPrimary)
                Switch(checked = clip.normalize, onCheckedChange = { n ->
                    onUpdateAudioClip(track, clip.id) { it.copy(normalize = n) }
                })
            }
        } else if (selSfx != null) {
            Text("SFX CLIP: ${selSfx.sfxName}", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = StudioColors.Amber)
            LabeledSlider("Volume", "${(selSfx.volume * 100).roundToInt()}%", selSfx.volume, 0f..1.8f) { v ->
                onUpdateSfxClip(selSfx.id) { it.copy(volume = v, manual = true, autoKey = null) }
            }
            LabeledSlider("Playback Speed", "${String.format("%.2fx", selSfx.playbackRate)}", selSfx.playbackRate, 0.5f..2.0f) { r ->
                onUpdateSfxClip(selSfx.id) { it.copy(playbackRate = r, manual = true, autoKey = null) }
            }
        }

        // Track Mutes
        Text("TRACK MUTES", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = StudioColors.TextMuted)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            FilterChip(selected = state.snapshot.mutes.voice, onClick = { onToggleMute(TrackType.VOICE) }, label = { Text("Mute Voice") })
            FilterChip(selected = state.snapshot.mutes.music, onClick = { onToggleMute(TrackType.MUSIC) }, label = { Text("Mute Music") })
            FilterChip(selected = state.snapshot.mutes.sfx, onClick = { onToggleMute(TrackType.SFX) }, label = { Text("Mute SFX") })
        }

        // Auto-Ducking
        Text("VOICEOVER AUTO-DUCKING", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = StudioColors.TextMuted)
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            Text("Lower music during speech", fontSize = 13.sp, color = StudioColors.TextPrimary)
            Switch(checked = duck.enabled, onCheckedChange = { e -> onUpdateDucking { it.copy(enabled = e) } })
        }
        if (duck.enabled) {
            LabeledSlider("Music under voice", "${(duck.duringNarration * 100).roundToInt()}%", duck.duringNarration, 0.05f..1f) { v ->
                onUpdateDucking { it.copy(duringNarration = v) }
            }
            LabeledSlider("Music in pauses", "${(duck.inPauses * 100).roundToInt()}%", duck.inPauses, 0.1f..1f) { v ->
                onUpdateDucking { it.copy(inPauses = v) }
            }
        }

        OutlinedButton(onClick = onOpenSoundLibrary, modifier = Modifier.fillMaxWidth()) {
            Icon(Icons.Filled.LibraryMusic, contentDescription = null, tint = StudioColors.Amber)
            Spacer(Modifier.width(8.dp))
            Text("Open Sound Effects Library", color = StudioColors.TextPrimary)
        }
    }
}

@Composable
fun SubtitlesSheetContent(
    state: StudioUiState,
    onAddCueAtPlayhead: (String) -> Unit,
    onUpdateCue: (String, (Cue) -> Cue) -> Unit,
    onShiftAllCues: (Long) -> Unit,
    onImportSrt: () -> Unit,
    onExportSrt: () -> Unit,
    onUpdateSubtitleStyle: ((SubtitleStyle) -> SubtitleStyle) -> Unit
) {
    var tab by remember { mutableIntStateOf(0) } // 0 = Cues, 1 = Style
    var newCueText by remember { mutableStateOf("") }
    val sub = state.style.subtitleStyle

    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
            FilterChip(selected = tab == 0, onClick = { tab = 0 }, label = { Text("Cue List (${state.snapshot.cues.size})") }, modifier = Modifier.weight(1f))
            FilterChip(selected = tab == 1, onClick = { tab = 1 }, label = { Text("Subtitle Style") }, modifier = Modifier.weight(1f))
        }

        if (tab == 0) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                OutlinedButton(onClick = onImportSrt, modifier = Modifier.weight(1f)) { Text("Import .SRT", fontSize = 12.sp) }
                OutlinedButton(onClick = onExportSrt, modifier = Modifier.weight(1f)) { Text("Export .SRT", fontSize = 12.sp) }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                Text("Shift all:", fontSize = 11.sp, color = StudioColors.TextMuted)
                listOf(-500L to "-0.5s", -100L to "-0.1s", 100L to "+0.1s", 500L to "+0.5s").forEach { (d, l) ->
                    OutlinedButton(onClick = { onShiftAllCues(d) }, contentPadding = PaddingValues(horizontal = 8.dp, vertical = 2.dp)) {
                        Text(l, fontFamily = JetBrainsMono, fontSize = 10.sp)
                    }
                }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                OutlinedTextField(
                    value = newCueText,
                    onValueChange = { newCueText = it },
                    placeholder = { Text("Subtitle at ${SrtParser.formatTime(state.playheadMs)}") },
                    singleLine = true,
                    modifier = Modifier.weight(1f)
                )
                Button(
                    onClick = {
                        onAddCueAtPlayhead(newCueText)
                        newCueText = ""
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = StudioColors.Amber, contentColor = StudioColors.OnAmber)
                ) {
                    Text("Add")
                }
            }
            LazyColumn(
                modifier = Modifier.heightIn(max = 260.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                items(state.snapshot.cues, key = { it.id }) { cue ->
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(8.dp))
                            .background(StudioColors.BgElevated)
                            .border(1.dp, StudioColors.Border, RoundedCornerShape(8.dp))
                            .padding(8.dp)
                    ) {
                        Text(
                            text = "${SrtParser.formatTime(cue.startMs)} → ${SrtParser.formatTime(cue.endMs)}",
                            fontFamily = JetBrainsMono,
                            fontSize = 10.sp,
                            color = StudioColors.Amber
                        )
                        OutlinedTextField(
                            value = cue.text,
                            onValueChange = { txt -> onUpdateCue(cue.id) { it.copy(text = txt) } },
                            modifier = Modifier.fillMaxWidth()
                        )
                    }
                }
            }
        } else {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(max = 340.dp)
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                LabeledSlider("Font Size", "${String.format("%.1f", sub.fontSizePct)}%", sub.fontSizePct, 2.5f..8.5f) { v ->
                    onUpdateSubtitleStyle { it.copy(fontSizePct = v) }
                }
                LabeledSlider("Box Opacity", "${(sub.boxOpacity * 100).roundToInt()}%", sub.boxOpacity, 0f..1f) { v ->
                    onUpdateSubtitleStyle { it.copy(boxOpacity = v, boxEnabled = v > 0.02f) }
                }
                Text("POSITION", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = StudioColors.TextMuted)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf("top", "middle", "bottom").forEach { pos ->
                        FilterChip(
                            selected = sub.position == pos,
                            onClick = { onUpdateSubtitleStyle { it.copy(position = pos) } },
                            label = { Text(pos.replaceFirstChar { it.uppercase() }) }
                        )
                    }
                }
                Text("ANIMATION", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = StudioColors.TextMuted)
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    listOf("none", "fade", "pop", "slideUp").forEach { anim ->
                        FilterChip(
                            selected = sub.animation == anim,
                            onClick = { onUpdateSubtitleStyle { it.copy(animation = anim) } },
                            label = { Text(anim, fontSize = 11.sp) }
                        )
                    }
                }
                Text("KARAOKE / WORD HIGHLIGHT", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = StudioColors.TextMuted)
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    listOf("none", "highlight", "karaoke").forEach { mode ->
                        FilterChip(
                            selected = sub.wordHighlightMode == mode,
                            onClick = { onUpdateSubtitleStyle { it.copy(wordHighlightMode = mode) } },
                            label = { Text(mode, fontSize = 11.sp) }
                        )
                    }
                }
            }
        }
    }
}

@Composable
fun SoundLibrarySheetContent(
    state: StudioUiState,
    onAudition: (String) -> Unit,
    onInsertAtPlayhead: (String) -> Unit,
    onUploadCustomSfx: () -> Unit
) {
    var tab by remember { mutableIntStateOf(0) } // 0 = Library, 1 = Credits
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
            FilterChip(selected = tab == 0, onClick = { tab = 0 }, label = { Text("Sounds (${state.sfxNames.size})") }, modifier = Modifier.weight(1f))
            FilterChip(selected = tab == 1, onClick = { tab = 1 }, label = { Text("Upload & Credits") }, modifier = Modifier.weight(1f))
        }

        if (tab == 0) {
            LazyColumn(
                modifier = Modifier.heightIn(max = 320.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                items(state.sfxNames) { sfxName ->
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(8.dp))
                            .background(StudioColors.BgElevated)
                            .border(1.dp, StudioColors.Border, RoundedCornerShape(8.dp))
                            .padding(horizontal = 12.dp, vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            modifier = Modifier.weight(1f).clickable { onAudition(sfxName) }
                        ) {
                            Icon(Icons.Filled.PlayCircleOutline, contentDescription = "Preview $sfxName", tint = StudioColors.Amber)
                            Spacer(Modifier.width(8.dp))
                            Text(sfxName, color = StudioColors.TextPrimary, fontSize = 13.sp)
                        }
                        Button(
                            onClick = { onInsertAtPlayhead(sfxName) },
                            colors = ButtonDefaults.buttonColors(containerColor = StudioColors.Amber, contentColor = StudioColors.OnAmber),
                            contentPadding = PaddingValues(horizontal = 12.dp, vertical = 4.dp)
                        ) {
                            Text("Add", fontWeight = FontWeight.Bold, fontSize = 11.sp)
                        }
                    }
                }
            }
        } else {
            Button(
                onClick = onUploadCustomSfx,
                colors = ButtonDefaults.buttonColors(containerColor = StudioColors.Amber, contentColor = StudioColors.OnAmber),
                modifier = Modifier.fillMaxWidth()
            ) {
                Icon(Icons.Filled.UploadFile, contentDescription = null)
                Spacer(Modifier.width(6.dp))
                Text("Upload Custom Sound Effect", fontWeight = FontWeight.Bold)
            }
            Text("SOUND CREDITS", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = StudioColors.TextMuted)
            if (state.sfxMetadata.isEmpty()) {
                Text("All active sounds are synthesized locally with no external attribution required.", fontSize = 12.sp, color = StudioColors.TextMuted)
            } else {
                LazyColumn(modifier = Modifier.heightIn(max = 220.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    items(state.sfxMetadata.entries.toList()) { (name, meta) ->
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(8.dp))
                                .background(StudioColors.BgElevated)
                                .padding(10.dp)
                        ) {
                            Text(name, fontWeight = FontWeight.Bold, fontSize = 12.sp, color = StudioColors.TextPrimary)
                            Text("By ${meta.author} · ${meta.license}", fontSize = 11.sp, color = StudioColors.TextMuted)
                        }
                    }
                }
            }
        }
    }
}

private data class MotionTemplateMeta(val id: String, val label: String, val kind: String, val preset: String = "default")

private val MOTION_TEMPLATES = listOf(
    MotionTemplateMeta("losingMoney", "Worried Businessman", "stickman", "losingMoney"),
    MotionTemplateMeta("stickman", "Presenter Stickman", "stickman", "default"),
    MotionTemplateMeta("lowerThird", "Lower Third Title", "lowerThird"),
    MotionTemplateMeta("chapterTitle", "Chapter Title Card", "chapterTitle"),
    MotionTemplateMeta("arrowLabel", "Callout Arrow", "arrowLabel"),
    MotionTemplateMeta("chart", "Bar / Line Chart", "chart"),
    MotionTemplateMeta("counter", "Number Counter", "counter"),
    MotionTemplateMeta("timelineBar", "Milestone Timeline", "timelineBar"),
    MotionTemplateMeta("mapRoute", "Schematic Route Map", "mapRoute")
)

@Composable
fun MotionGraphicsSheetContent(
    state: StudioUiState,
    onInsertClip: (MotionGraphicClip) -> Unit,
    onUpdateClip: (String, (MotionGraphicClip) -> MotionGraphicClip) -> Unit
) {
    val selectedGfx = if (state.selection?.track == TrackType.GRAPHICS) {
        state.snapshot.motionClips.find { it.id == state.selection.id }
    } else null

    var selectedTplId by remember { mutableStateOf("losingMoney") }
    var durSec by remember { mutableFloatStateOf(3.5f) }
    var previewMs by remember { mutableLongStateOf(0L) }

    val tpl = MOTION_TEMPLATES.find { it.id == selectedTplId } ?: MOTION_TEMPLATES[0]
    val previewClip = remember(tpl, durSec) {
        TimelineActions.createDefaultMotionClip(tpl.kind, 0L, (durSec * 1000f).toLong(), tpl.preset)
    }

    LaunchedEffect(previewClip) {
        while (isActive) {
            delay(33L)
            val span = (previewClip.endMs - previewClip.startMs).coerceAtLeast(1000L)
            previewMs = (previewMs + 33L) % span
        }
    }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState()),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        if (selectedGfx != null) {
            Text("EDIT SELECTED GRAPHIC: ${selectedGfx.label}", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = StudioColors.Amber)
            LabeledSlider("Opacity", "${(selectedGfx.opacity * 100).roundToInt()}%", selectedGfx.opacity, 0.1f..1f) { op ->
                onUpdateClip(selectedGfx.id) { it.copy(opacity = op) }
            }
            selectedGfx.stickman?.let { sc ->
                sc.characters.firstOrNull()?.let { ch ->
                    Text("STICKMAN POSE", fontSize = 10.sp, fontWeight = FontWeight.Bold, color = StudioColors.TextMuted)
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        items(StickmanPose.entries) { pose ->
                            FilterChip(
                                selected = ch.pose == pose.id,
                                onClick = {
                                    val nextChars = sc.characters.mapIndexed { idx, c -> if (idx == 0) c.copy(pose = pose.id) else c }
                                    onUpdateClip(selectedGfx.id) { it.copy(stickman = sc.copy(characters = nextChars)) }
                                },
                                label = { Text(pose.label, fontSize = 10.sp) }
                            )
                        }
                    }
                    OutlinedTextField(
                        value = ch.speechText,
                        onValueChange = { txt ->
                            val nextChars = sc.characters.mapIndexed { idx, c -> if (idx == 0) c.copy(speechText = txt) else c }
                            onUpdateClip(selectedGfx.id) { it.copy(stickman = sc.copy(characters = nextChars)) }
                        },
                        label = { Text("Speech bubble") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                }
            }
            selectedGfx.lowerThird?.let { lt ->
                OutlinedTextField(
                    value = lt.headline,
                    onValueChange = { h -> onUpdateClip(selectedGfx.id) { it.copy(lowerThird = lt.copy(headline = h)) } },
                    label = { Text("Name / Headline") },
                    modifier = Modifier.fillMaxWidth()
                )
                OutlinedTextField(
                    value = lt.subheadline,
                    onValueChange = { s -> onUpdateClip(selectedGfx.id) { it.copy(lowerThird = lt.copy(subheadline = s)) } },
                    label = { Text("Title / Role") },
                    modifier = Modifier.fillMaxWidth()
                )
            }
            selectedGfx.chapterTitle?.let { ct ->
                OutlinedTextField(
                    value = ct.kicker,
                    onValueChange = { k -> onUpdateClip(selectedGfx.id) { it.copy(chapterTitle = ct.copy(kicker = k)) } },
                    label = { Text("Kicker") },
                    modifier = Modifier.fillMaxWidth()
                )
                OutlinedTextField(
                    value = ct.heading,
                    onValueChange = { h -> onUpdateClip(selectedGfx.id) { it.copy(chapterTitle = ct.copy(heading = h)) } },
                    label = { Text("Heading") },
                    modifier = Modifier.fillMaxWidth()
                )
            }
            selectedGfx.counter?.let { cnt ->
                OutlinedTextField(
                    value = cnt.heading,
                    onValueChange = { h -> onUpdateClip(selectedGfx.id) { it.copy(counter = cnt.copy(heading = h)) } },
                    label = { Text("Counter Heading") },
                    modifier = Modifier.fillMaxWidth()
                )
                LabeledSlider("Target Value", "${cnt.endValue.roundToInt()}", cnt.endValue, 10f..10000f) { v ->
                    onUpdateClip(selectedGfx.id) { it.copy(counter = cnt.copy(endValue = v)) }
                }
            }
            selectedGfx.arrowLabel?.let { arr ->
                OutlinedTextField(
                    value = arr.label,
                    onValueChange = { l -> onUpdateClip(selectedGfx.id) { it.copy(arrowLabel = arr.copy(label = l)) } },
                    label = { Text("Callout Label") },
                    modifier = Modifier.fillMaxWidth()
                )
            }
            HorizontalDivider(color = StudioColors.Border)
        }

        Text("LIVE PREVIEW & TEMPLATES", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = StudioColors.TextMuted)
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .aspectRatio(16f / 9f)
                .clip(RoundedCornerShape(10.dp))
                .background(Color(0xFF090B0F))
                .border(1.dp, StudioColors.Border, RoundedCornerShape(10.dp))
        ) {
            Canvas(modifier = Modifier.fillMaxSize()) {
                drawIntoCanvas { c ->
                    MotionGraphicsRenderer.drawMotionGraphicsFrame(
                        canvas = c.nativeCanvas,
                        width = size.width,
                        height = size.height,
                        timeMs = previewMs,
                        clips = listOf(previewClip)
                    )
                }
            }
        }

        LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            items(MOTION_TEMPLATES) { item ->
                val active = item.id == selectedTplId
                FilterChip(
                    selected = active,
                    onClick = { selectedTplId = item.id },
                    label = { Text(item.label, fontSize = 11.sp) }
                )
            }
        }

        LabeledSlider("Duration", "${String.format("%.1fs", durSec)}", durSec, 1f..15f) { durSec = it }

        Button(
            onClick = {
                val start = state.playheadMs
                val end = start + (durSec * 1000f).toLong()
                onInsertClip(TimelineActions.createDefaultMotionClip(tpl.kind, start, end, tpl.preset))
            },
            colors = ButtonDefaults.buttonColors(containerColor = StudioColors.Amber, contentColor = StudioColors.OnAmber),
            modifier = Modifier.fillMaxWidth().testTag("motion_insert_button")
        ) {
            Icon(Icons.Filled.Add, contentDescription = null)
            Spacer(Modifier.width(6.dp))
            Text("Insert at Playhead (${SrtParser.formatSecDisplay(state.playheadMs)}s)", fontWeight = FontWeight.Bold)
        }
    }
}
