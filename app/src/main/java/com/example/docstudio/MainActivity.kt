package com.example.docstudio

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import com.example.docstudio.engine.SrtParser
import com.example.docstudio.model.TrackType
import com.example.docstudio.ui.screens.ActiveSheet
import com.example.docstudio.ui.screens.EditorScreen
import com.example.docstudio.ui.screens.HomeScreen
import com.example.docstudio.ui.sheets.*
import com.example.docstudio.ui.theme.DocStudioTheme
import com.example.docstudio.ui.theme.StudioColors
import com.example.docstudio.ui.viewmodel.StudioViewModel
import kotlinx.serialization.Serializable
import java.io.OutputStreamWriter

@Serializable
object HomeRoute

@Serializable
object EditorRoute

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            DocStudioTheme {
                DocumentaryStudioApp()
            }
        }
    }
}

@Composable
fun DocumentaryStudioApp(vm: StudioViewModel = viewModel()) {
    val state by vm.uiState.collectAsStateWithLifecycle()
    val navController = rememberNavController()
    var activeSheet by remember { mutableStateOf(ActiveSheet.NONE) }
    val snackbarHostState = remember { SnackbarHostState() }
    val context = androidx.compose.ui.platform.LocalContext.current

    // SAF & Photo Picker Launchers (zero broad storage permissions required)
    val zipImportLauncher = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) {
            vm.importZipBundle(uri)
            navController.navigate(EditorRoute) { launchSingleTop = true }
        }
    }
    val imagesPickerLauncher = rememberLauncherForActivityResult(ActivityResultContracts.PickMultipleVisualMedia(60)) { uris ->
        if (uris.isNotEmpty()) vm.importImagesFromUris(uris)
    }
    val replaceImageLauncher = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        val sel = state.selection
        if (uri != null && sel?.track == TrackType.VIDEO) {
            val clip = state.snapshot.videoClips.find { it.id == sel.id }
            if (clip != null) vm.replaceImageForAsset(clip.imgId, uri)
        }
    }
    val srtPickerLauncher = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) vm.importSrtUri(uri)
    }
    val voicePickerLauncher = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) vm.importVoiceUri(uri)
    }
    val musicPickerLauncher = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) vm.importMusicUri(uri)
    }
    val customSfxPickerLauncher = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) vm.importCustomSfxUri(uri)
    }
    val exportSrtLauncher = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/x-subrip")) { uri ->
        if (uri != null) {
            val srtText = SrtParser.exportSrt(state.snapshot.cues)
            runCatching {
                context.contentResolver.openOutputStream(uri)?.use { out ->
                    OutputStreamWriter(out).use { it.write(srtText) }
                }
                vm.showToast("Exported SRT subtitles.")
            }
        }
    }
    val exportArchiveLauncher = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/zip")) { uri ->
        if (uri != null) vm.exportProjectArchive(uri)
    }
    val importArchiveLauncher = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) {
            vm.importProjectArchive(uri)
            navController.navigate(EditorRoute) { launchSingleTop = true }
        }
    }
    val exportRenamedZipLauncher = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/zip")) { uri ->
        if (uri != null) vm.exportRenamedImagesZip(uri)
    }

    LaunchedEffect(state.statusToast) {
        val msg = state.statusToast ?: return@LaunchedEffect
        snackbarHostState.showSnackbar(msg, duration = SnackbarDuration.Short)
        vm.clearToast()
    }

    Box(modifier = Modifier.fillMaxSize()) {
        NavHost(navController = navController, startDestination = HomeRoute) {
            composable<HomeRoute> {
                HomeScreen(
                    state = state,
                    onImportZip = { zipImportLauncher.launch(arrayOf("application/zip", "application/x-zip-compressed")) },
                    onNewProject = {
                        vm.startNewEmptyProject()
                        navController.navigate(EditorRoute) { launchSingleTop = true }
                    },
                    onContinueEditing = {
                        navController.navigate(EditorRoute) { launchSingleTop = true }
                    },
                    onOpenProject = { pid -> vm.openSavedProject(pid) },
                    onDeleteProject = { pid -> vm.deleteSavedProject(pid) },
                    onOpenBackups = { activeSheet = ActiveSheet.PROJECTS },
                    onRestoreCrashRecovery = {
                        state.crashRecoveryBackup?.let {
                            vm.restoreBackup(it)
                            navController.navigate(EditorRoute) { launchSingleTop = true }
                        }
                    },
                    onDismissCrashRecovery = { vm.dismissCrashRecovery() }
                )
            }

            composable<EditorRoute> {
                BackHandler {
                    if (activeSheet != ActiveSheet.NONE) {
                        activeSheet = ActiveSheet.NONE
                    } else {
                        vm.stopPlayback()
                        navController.popBackStack()
                    }
                }

                EditorScreen(
                    state = state,
                    bitmapProvider = vm::getBitmapForAsset,
                    onBackHome = {
                        vm.stopPlayback()
                        navController.popBackStack()
                    },
                    onTogglePlay = { vm.togglePlayback() },
                    onSeekMs = { vm.seekTo(it) },
                    onUndo = { vm.undo() },
                    onRedo = { vm.redo() },
                    onZoomDelta = { delta -> vm.setTimelineZoom(state.timelineZoomPxPerSec + delta) },
                    onSelectClip = { track, id -> vm.selectClip(track, id) },
                    onToggleMute = { track -> vm.toggleTrackMute(track) },
                    onSplit = { vm.splitSelection() },
                    onDuplicate = { vm.duplicateSelection() },
                    onCopy = { vm.copySelection() },
                    onPaste = { vm.pasteAtPlayhead() },
                    onDelete = { vm.deleteSelection() },
                    onReplaceSelectedImage = {
                        replaceImageLauncher.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
                    },
                    onOpenSheet = { activeSheet = it }
                )
            }
        }

        // Active Modal Sheet Dispatcher
        when (activeSheet) {
            ActiveSheet.MEDIA -> StudioSheetContainer("Media & Assets", onDismiss = { activeSheet = ActiveSheet.NONE }) {
                MediaSheetContent(
                    state = state,
                    bitmapProvider = vm::getBitmapForAsset,
                    onImportZip = { zipImportLauncher.launch(arrayOf("application/zip", "application/x-zip-compressed")) },
                    onPickImages = { imagesPickerLauncher.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) },
                    onPickSrt = { srtPickerLauncher.launch(arrayOf("text/*", "application/x-subrip", "*/*")) },
                    onPickVoice = { voicePickerLauncher.launch(arrayOf("audio/*")) },
                    onPickMusic = { musicPickerLauncher.launch(arrayOf("audio/*")) },
                    onSelectBuiltInMusic = { vm.selectBuiltInMusic(it) },
                    onRemoveVoice = { vm.removeVoiceover() },
                    onRemoveMusic = { vm.removeMusic() },
                    onRemoveSubs = { vm.removeSubtitles() }
                )
            }
            ActiveSheet.TRANSITION -> {
                val clip = state.selection?.takeIf { it.track == TrackType.VIDEO }
                    ?.let { sel -> state.snapshot.videoClips.find { it.id == sel.id } }
                if (clip != null) {
                    StudioSheetContainer("Clip Transition", onDismiss = { activeSheet = ActiveSheet.NONE }) {
                        TransitionSheetContent(clip = clip) { updated ->
                            vm.updateVideoClip(clip.id) { updated }
                        }
                    }
                } else activeSheet = ActiveSheet.NONE
            }
            ActiveSheet.CAMERA -> {
                val clip = state.selection?.takeIf { it.track == TrackType.VIDEO }
                    ?.let { sel -> state.snapshot.videoClips.find { it.id == sel.id } }
                if (clip != null) {
                    StudioSheetContainer("Camera & Image Adjustments", onDismiss = { activeSheet = ActiveSheet.NONE }) {
                        CameraSheetContent(clip = clip, defaultMotion = state.style.motion) { updated ->
                            vm.updateVideoClip(clip.id) { updated }
                        }
                    }
                } else activeSheet = ActiveSheet.NONE
            }
            ActiveSheet.TIMING -> {
                val sel = state.selection
                val span: Pair<Long, Long>? = when (sel?.track) {
                    TrackType.VIDEO -> state.snapshot.videoClips.find { it.id == sel.id }?.let { it.startMs to it.endMs }
                    TrackType.SUBTITLES -> state.snapshot.cues.find { it.id == sel.id }?.let { it.startMs to it.endMs }
                    TrackType.VOICE -> state.snapshot.voiceClips.find { it.id == sel.id }?.let { it.startMs to it.endMs }
                    TrackType.MUSIC -> state.snapshot.musicClips.find { it.id == sel.id }?.let { it.startMs to it.endMs }
                    TrackType.SFX -> state.snapshot.sfxClips.find { it.id == sel.id }?.let { it.startMs to it.endMs }
                    TrackType.GRAPHICS -> state.snapshot.motionClips.find { it.id == sel.id }?.let { it.startMs to it.endMs }
                    null -> null
                }
                if (span != null) {
                    StudioSheetContainer("Precision Timing Nudge", onDismiss = { activeSheet = ActiveSheet.NONE }) {
                        TimingSheetContent(
                            startMs = span.first,
                            endMs = span.second,
                            onNudgeStart = { vm.nudgeSelectionStart(it) },
                            onNudgeEnd = { vm.nudgeSelectionEnd(it) }
                        )
                    }
                } else activeSheet = ActiveSheet.NONE
            }
            ActiveSheet.STYLE -> StudioSheetContainer("Project Style & Format", onDismiss = { activeSheet = ActiveSheet.NONE }) {
                StyleSheetContent(
                    state = state,
                    onUpdateStyle = { vm.updateStyle(it) },
                    onResetTimingToSrt = { vm.resetTimingToSrt() }
                )
            }
            ActiveSheet.AUDIO -> StudioSheetContainer("Audio, Ducking & Headroom", onDismiss = { activeSheet = ActiveSheet.NONE }) {
                AudioSheetContent(
                    state = state,
                    onUpdateAudioClip = { track, id, fn -> vm.updateAudioClip(track, id, fn) },
                    onUpdateSfxClip = { id, fn -> vm.updateSfxClip(id, fn) },
                    onUpdateDucking = { fn -> vm.updateStyle { it.copy(ducking = fn(it.ducking)) } },
                    onToggleMute = { vm.toggleTrackMute(it) },
                    onFixClipping = { vm.fixAudioClipping() },
                    onOpenSoundLibrary = { activeSheet = ActiveSheet.SOUNDS }
                )
            }
            ActiveSheet.TEXT -> StudioSheetContainer("Subtitles & Karaoke Styler", onDismiss = { activeSheet = ActiveSheet.NONE }) {
                SubtitlesSheetContent(
                    state = state,
                    onAddCueAtPlayhead = { vm.addCueAtPlayhead(it) },
                    onUpdateCue = { id, fn -> vm.updateCue(id, fn) },
                    onShiftAllCues = { vm.shiftAllCues(it) },
                    onImportSrt = { srtPickerLauncher.launch(arrayOf("text/*", "application/x-subrip", "*/*")) },
                    onExportSrt = { exportSrtLauncher.launch("${state.projectName.replace(' ', '_')}.srt") },
                    onUpdateSubtitleStyle = { fn -> vm.updateStyle { it.copy(subtitleStyle = fn(it.subtitleStyle)) } }
                )
            }
            ActiveSheet.SOUNDS -> StudioSheetContainer("Sound Effects Library", onDismiss = { activeSheet = ActiveSheet.NONE }) {
                SoundLibrarySheetContent(
                    state = state,
                    onAudition = { vm.auditionSfx(it) },
                    onInsertAtPlayhead = {
                        vm.insertSfxAtPlayhead(it)
                        activeSheet = ActiveSheet.NONE
                    },
                    onUploadCustomSfx = { customSfxPickerLauncher.launch(arrayOf("audio/*")) }
                )
            }
            ActiveSheet.GRAPHICS -> StudioSheetContainer("Stickman & Motion Graphics", onDismiss = { activeSheet = ActiveSheet.NONE }) {
                MotionGraphicsSheetContent(
                    state = state,
                    onInsertClip = {
                        vm.insertMotionGraphic(it)
                        activeSheet = ActiveSheet.NONE
                    },
                    onUpdateClip = { id, fn -> vm.updateMotionClip(id, fn) }
                )
            }
            ActiveSheet.MATCH -> StudioSheetContainer("Match & Rename Prompts", onDismiss = { activeSheet = ActiveSheet.NONE }) {
                MatchAndRenameSheetContent(
                    state = state,
                    onUpdatePrompts = { vm.updatePromptsText(it) },
                    onUpdateMatch = { id, p, c -> vm.updateImageManualMatch(id, p, c) },
                    onApplyToTimeline = { vm.applyMatchOrderToTimeline() },
                    onExportRenamedZip = { exportRenamedZipLauncher.launch("${state.projectName}_renamed.zip") }
                )
            }
            ActiveSheet.EXPORT -> StudioSheetContainer("Export & Cloud Render", onDismiss = { activeSheet = ActiveSheet.NONE }) {
                ExportSheetContent(
                    state = state,
                    onStartCloudRender = { vm.startCloudRender() },
                    onRetryCloudJob = { vm.retryCloudJob(it) },
                    onDownloadCloudMp4 = { id, title -> vm.downloadCloudMp4(id, title) },
                    onStartLocalExport = { vm.startLocalMp4Export() },
                    onCancelLocalExport = { vm.cancelLocalExport() },
                    onShareFile = { vm.shareFile(it) }
                )
            }
            ActiveSheet.PROJECTS -> StudioSheetContainer("Projects, Archives & Backups", onDismiss = { activeSheet = ActiveSheet.NONE }) {
                ProjectsSheetContent(
                    state = state,
                    onRenameProject = { vm.renameProject(it) },
                    onOpenProject = {
                        vm.openSavedProject(it)
                        activeSheet = ActiveSheet.NONE
                    },
                    onDeleteProject = { vm.deleteSavedProject(it) },
                    onCreateBackup = { vm.createManualBackup(it) },
                    onRestoreBackup = {
                        vm.restoreBackup(it)
                        activeSheet = ActiveSheet.NONE
                    },
                    onExportArchive = { exportArchiveLauncher.launch("${state.projectName}.avmproj.zip") },
                    onImportArchive = { importArchiveLauncher.launch(arrayOf("application/zip", "application/x-zip-compressed")) }
                )
            }
            ActiveSheet.SETTINGS -> StudioSheetContainer("Server Settings & Render History", onDismiss = { activeSheet = ActiveSheet.NONE }) {
                SettingsAndCloudHistorySheetContent(
                    state = state,
                    onUpdateCloudConfig = { u, t -> vm.updateCloudConfig(u, t) },
                    onTestConnection = { vm.testCloudConnection() },
                    onRefreshHistory = { vm.refreshCloudHistory() },
                    onDownloadJob = { id, title -> vm.downloadCloudMp4(id, title) },
                    onRetryJob = { vm.retryCloudJob(it) },
                    onDeleteJob = { vm.deleteCloudJob(it) }
                )
            }
            ActiveSheet.NONE -> {}
        }

        // Busy Modal Overlay (ZIP extraction / audio decoding / MP4 download)
        state.busyMessage?.let { msg ->
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(Color.Black.copy(alpha = 0.65f)),
                contentAlignment = Alignment.Center
            ) {
                Column(
                    modifier = Modifier
                        .clip(RoundedCornerShape(14.dp))
                        .background(StudioColors.BgPanel)
                        .padding(24.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    CircularProgressIndicator(color = StudioColors.Amber)
                    Text(msg, color = StudioColors.TextPrimary, style = MaterialTheme.typography.bodyMedium)
                }
            }
        }

        SnackbarHost(
            hostState = snackbarHostState,
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .navigationBarsPadding()
                .padding(bottom = 70.dp)
        )
    }
}
