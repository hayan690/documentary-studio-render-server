package com.example.docstudio.ui.viewmodel

import android.app.Application
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.util.LruCache
import androidx.core.content.FileProvider
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.example.docstudio.data.*
import com.example.docstudio.engine.*
import com.example.docstudio.model.*
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import java.io.File
import java.io.FileOutputStream

sealed class ClipboardItem {
    data class Video(val clip: VideoClip) : ClipboardItem()
    data class CueItem(val cue: Cue) : ClipboardItem()
    data class Audio(val track: TrackType, val clip: AudioClip) : ClipboardItem()
    data class Sfx(val clip: SfxClip) : ClipboardItem()
    data class Graphics(val clip: MotionGraphicClip) : ClipboardItem()
}

data class LocalExportProgress(
    val running: Boolean = false,
    val progress: Float = 0f,
    val message: String = "",
    val outputPath: String? = null,
    val error: String = ""
)

data class StudioUiState(
    val projectId: String = "proj_sample",
    val projectName: String = "Sample Documentary",
    val isSample: Boolean = true,
    val promptsText: String = "",
    val images: List<ImageAsset> = emptyList(),
    val voiceAsset: AudioAsset? = null,
    val musicAsset: AudioAsset? = null,
    val sfxNames: List<String> = TimelineActions.DEFAULT_BUILT_IN_SFX_NAMES,
    val sfxMetadata: Map<String, SfxMetadata> = emptyMap(),
    val style: ProjectStyle = ProjectStyle(),
    val snapshot: TimelineSnapshot = TimelineSnapshot(),
    val selection: TimelineSelection? = null,
    val playheadMs: Long = 0L,
    val totalDurationMs: Long = 9000L,
    val isPlaying: Boolean = false,
    val timelineZoomPxPerSec: Float = 72f,
    val canUndo: Boolean = false,
    val canRedo: Boolean = false,
    val hasClipboard: Boolean = false,
    val headroomReport: AudioHeadroomReport = AudioHeadroomReport(),
    val importReport: ImportReportData? = null,
    val savedProjects: List<ProjectEntity> = emptyList(),
    val backups: List<BackupEntity> = emptyList(),
    val crashRecoveryBackup: BackupEntity? = null,
    val statusToast: String? = null,
    val busyMessage: String? = null,
    val localExport: LocalExportProgress = LocalExportProgress(),
    val cloud: CloudState = CloudState()
)

class StudioViewModel(application: Application) : AndroidViewModel(application) {
    private val appContext: Context = application.applicationContext
    private val repository = ProjectRepository(appContext)
    private val cloudClient = CloudRenderClient(appContext)

    private val _uiState = MutableStateFlow(StudioUiState())
    val uiState: StateFlow<StudioUiState> = _uiState.asStateFlow()

    private val undoStack = ArrayDeque<TimelineSnapshot>()
    private val redoStack = ArrayDeque<TimelineSnapshot>()
    private var clipboard: ClipboardItem? = null

    private val bitmapCache = object : LruCache<String, Bitmap>(28) {
        override fun entryRemoved(evicted: Boolean, key: String?, oldValue: Bitmap?, newValue: Bitmap?) {
            // Let GC reclaim naturally
        }
    }

    private val sfxCache = linkedMapOf<String, Pair<File, PcmBuffer>>()
    private var voicePcm: PcmBuffer? = null
    private var musicPcm: PcmBuffer? = null
    private val livePlayer = AudioSynthAndMixer.LiveAudioPlayer()

    private var playJob: Job? = null
    private var autoSaveJob: Job? = null
    private var cloudPollJob: Job? = null
    private var localExportJob: Job? = null
    private var backupJob: Job? = null

    init {
        _uiState.update {
            it.copy(
                cloud = it.cloud.copy(
                    serverUrl = cloudClient.getSavedServerUrl(),
                    authToken = cloudClient.getSavedToken()
                )
            )
        }

        viewModelScope.launch(Dispatchers.IO) {
            sfxCache.putAll(AudioSynthAndMixer.writeBuiltInSfxCache(appContext))
            loadInitialProject()
        }

        viewModelScope.launch {
            repository.projectsFlow.collect { list ->
                _uiState.update { it.copy(savedProjects = list) }
            }
        }

        viewModelScope.launch {
            uiState.map { it.projectId }.distinctUntilChanged().flatMapLatest { pid ->
                repository.backupsFlow(pid)
            }.collect { baks ->
                val recovery = if (repository.isSessionDirty()) {
                    baks.firstOrNull { it.reason == "crash-recovery" }
                } else null
                _uiState.update { it.copy(backups = baks, crashRecoveryBackup = recovery) }
            }
        }

        startBackupTicker()
    }

    private suspend fun loadInitialProject() {
        val lastId = repository.getLastActiveProjectId()
        if (lastId != null) {
            val saved = repository.loadProject(lastId)
            if (saved != null) {
                hydratePayload(saved)
                return
            }
        }
        loadSampleProjectInternal()
    }

    private fun loadSampleProjectInternal() {
        val (imgs, cues, vids) = TimelineActions.createSampleProject()
        val snap = TimelineSnapshot(videoClips = vids, cues = cues)
        val syncedSfx = TimelineActions.syncAutoSfxForCuts(
            snap, ProjectStyle().allSfx, ProjectStyle().vol, sfxDurationsMap()
        )
        val finalSnap = snap.copy(sfxClips = syncedSfx)
        undoStack.clear()
        redoStack.clear()
        voicePcm = null
        musicPcm = null
        _uiState.update {
            it.copy(
                projectId = "proj_sample",
                projectName = "Sample Documentary",
                isSample = true,
                promptsText = "",
                images = imgs,
                voiceAsset = null,
                musicAsset = null,
                style = ProjectStyle(),
                snapshot = finalSnap,
                selection = null,
                playheadMs = 0L,
                totalDurationMs = 9000L,
                canUndo = false,
                canRedo = false,
                importReport = null
            )
        }
        recomputeHeadroom()
    }

    fun startNewEmptyProject() {
        stopPlayback()
        val pid = "proj_${System.currentTimeMillis()}"
        undoStack.clear()
        redoStack.clear()
        voicePcm = null
        musicPcm = null
        bitmapCache.evictAll()
        _uiState.update {
            it.copy(
                projectId = pid,
                projectName = "Untitled Documentary",
                isSample = false,
                promptsText = "",
                images = emptyList(),
                voiceAsset = null,
                musicAsset = null,
                style = ProjectStyle(),
                snapshot = TimelineSnapshot(),
                selection = null,
                playheadMs = 0L,
                totalDurationMs = 9000L,
                canUndo = false,
                canRedo = false,
                importReport = null
            )
        }
        recomputeHeadroom()
        scheduleAutoSave()
    }

    fun openSavedProject(projectId: String) {
        stopPlayback()
        viewModelScope.launch {
            _uiState.update { it.copy(busyMessage = "Loading project...") }
            val loaded = repository.loadProject(projectId)
            if (loaded != null) {
                hydratePayload(loaded)
            } else {
                showToast("Could not open saved project.")
            }
            _uiState.update { it.copy(busyMessage = null) }
        }
    }

    fun deleteSavedProject(projectId: String) {
        viewModelScope.launch {
            repository.deleteProject(projectId)
            if (_uiState.value.projectId == projectId) {
                loadSampleProjectInternal()
            }
            showToast("Project deleted.")
        }
    }

    private suspend fun hydratePayload(payload: PersistedProjectPayload) {
        bitmapCache.evictAll()
        voicePcm = payload.voice?.filePath?.takeIf { it.isNotBlank() }?.let { path ->
            val f = File(path)
            if (f.exists()) AudioSynthAndMixer.decodeAudioFile(f) else null
        }
        musicPcm = payload.music?.filePath?.takeIf { it.isNotBlank() }?.let { path ->
            val f = File(path)
            if (f.exists()) AudioSynthAndMixer.decodeAudioFile(f) else null
        }
        // Load custom SFX files into sfxCache
        for ((name, path) in payload.customSfxFiles) {
            val f = File(path)
            if (f.exists()) {
                runCatching { AudioSynthAndMixer.decodeAudioFile(f) }.getOrNull()?.let { pcm ->
                    sfxCache[name] = f to pcm
                }
            }
        }
        undoStack.clear()
        redoStack.clear()
        val total = TimelineActions.getMasterClockDurationMs(payload.voice, payload.music, payload.timeline)
        _uiState.update {
            it.copy(
                projectId = payload.id,
                projectName = payload.name,
                isSample = payload.sample,
                promptsText = payload.promptsText,
                images = payload.images,
                voiceAsset = payload.voice,
                musicAsset = payload.music,
                sfxNames = sfxCache.keys.toList(),
                sfxMetadata = payload.sfxMetadata,
                style = payload.style,
                snapshot = payload.timeline,
                selection = null,
                playheadMs = 0L,
                totalDurationMs = total,
                canUndo = false,
                canRedo = false,
                importReport = null
            )
        }
        recomputeHeadroom()
    }

    fun getBitmapForAsset(asset: ImageAsset): Bitmap? {
        if (asset.sampleIndex != null || asset.filePath.isBlank()) return null
        val key = asset.filePath
        bitmapCache.get(key)?.let { if (!it.isRecycled) return it }
        val f = File(key)
        if (!f.exists()) return null
        return runCatching {
            val opts = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeFile(key, opts)
            var sample = 1
            while (opts.outWidth / sample > 1440 || opts.outHeight / sample > 1440) {
                sample *= 2
            }
            val dec = BitmapFactory.Options().apply { inSampleSize = sample }
            BitmapFactory.decodeFile(key, dec)?.also { bitmapCache.put(key, it) }
        }.getOrNull()
    }

    private fun sfxDurationsMap(): Map<String, Long> =
        sfxCache.mapValues { it.value.second.durationMs }

    private fun commitSnapshot(nextSnap: TimelineSnapshot, recordUndo: Boolean = true) {
        val st = _uiState.value
        if (recordUndo) {
            undoStack.addLast(st.snapshot)
            while (undoStack.size > 60) undoStack.removeFirst()
            redoStack.clear()
        }
        val total = TimelineActions.getMasterClockDurationMs(st.voiceAsset, st.musicAsset, nextSnap)
        val clampedPlayhead = st.playheadMs.coerceIn(0L, total)
        _uiState.update {
            it.copy(
                snapshot = nextSnap,
                totalDurationMs = total,
                playheadMs = clampedPlayhead,
                canUndo = undoStack.isNotEmpty(),
                canRedo = redoStack.isNotEmpty()
            )
        }
        recomputeHeadroom()
        repository.setSessionDirty(true)
        scheduleAutoSave()
    }

    fun undo() {
        val prev = undoStack.removeLastOrNull() ?: return
        stopPlayback()
        redoStack.addLast(_uiState.value.snapshot)
        val total = TimelineActions.getMasterClockDurationMs(_uiState.value.voiceAsset, _uiState.value.musicAsset, prev)
        _uiState.update {
            it.copy(
                snapshot = prev,
                totalDurationMs = total,
                selection = null,
                canUndo = undoStack.isNotEmpty(),
                canRedo = redoStack.isNotEmpty()
            )
        }
        recomputeHeadroom()
        scheduleAutoSave()
    }

    fun redo() {
        val next = redoStack.removeLastOrNull() ?: return
        stopPlayback()
        undoStack.addLast(_uiState.value.snapshot)
        val total = TimelineActions.getMasterClockDurationMs(_uiState.value.voiceAsset, _uiState.value.musicAsset, next)
        _uiState.update {
            it.copy(
                snapshot = next,
                totalDurationMs = total,
                selection = null,
                canUndo = undoStack.isNotEmpty(),
                canRedo = redoStack.isNotEmpty()
            )
        }
        recomputeHeadroom()
        scheduleAutoSave()
    }

    fun selectClip(track: TrackType?, id: String?) {
        val sel = if (track != null && id != null) TimelineSelection(track, id) else null
        _uiState.update { it.copy(selection = sel) }
    }

    fun seekTo(ms: Long) {
        val clamped = ms.coerceIn(0L, _uiState.value.totalDurationMs)
        _uiState.update { it.copy(playheadMs = clamped) }
        if (_uiState.value.isPlaying) {
            restartAudioFrom(clamped)
        }
    }

    fun togglePlayback() {
        if (_uiState.value.isPlaying) {
            stopPlayback()
        } else {
            startPlayback()
        }
    }

    private fun startPlayback() {
        val st = _uiState.value
        val startFrom = if (st.playheadMs >= st.totalDurationMs - 80L) 0L else st.playheadMs
        _uiState.update { it.copy(isPlaying = true, playheadMs = startFrom) }
        restartAudioFrom(startFrom)

        playJob?.cancel()
        playJob = viewModelScope.launch {
            var lastWall = System.currentTimeMillis()
            while (isActive && _uiState.value.isPlaying) {
                delay(33L)
                val now = System.currentTimeMillis()
                val dt = (now - lastWall).coerceIn(0L, 120L)
                lastWall = now
                val cur = _uiState.value.playheadMs + dt
                val total = _uiState.value.totalDurationMs
                if (cur >= total) {
                    _uiState.update { it.copy(playheadMs = total, isPlaying = false) }
                    livePlayer.stop()
                    break
                } else {
                    _uiState.update { it.copy(playheadMs = cur) }
                }
            }
        }
    }

    private fun restartAudioFrom(startMs: Long) {
        val st = _uiState.value
        viewModelScope.launch(Dispatchers.Default) {
            val mixed = AudioSynthAndMixer.mixMasterPcm(
                masterClockMs = st.totalDurationMs,
                voicePcm = voicePcm,
                musicPcm = musicPcm,
                voiceClips = st.snapshot.voiceClips,
                musicClips = st.snapshot.musicClips,
                sfxClips = st.snapshot.sfxClips,
                cues = st.snapshot.cues,
                sfxMap = sfxCache.mapValues { it.value.second },
                mutes = st.snapshot.mutes,
                ducking = st.style.ducking
            )
            if (_uiState.value.isPlaying) {
                livePlayer.startStreamFrom(mixed, startMs)
            }
        }
    }

    fun stopPlayback() {
        playJob?.cancel()
        playJob = null
        livePlayer.stop()
        _uiState.update { it.copy(isPlaying = false) }
    }

    fun auditionSfx(name: String) {
        val pcm = sfxCache[name]?.second ?: return
        livePlayer.playOnce(pcm)
    }

    fun setTimelineZoom(pxPerSec: Float) {
        _uiState.update { it.copy(timelineZoomPxPerSec = pxPerSec.coerceIn(22f, 240f)) }
    }

    fun renameProject(newName: String) {
        _uiState.update { it.copy(projectName = newName) }
        scheduleAutoSave()
    }

    // ---- Media Import Actions ----

    fun importImagesFromUris(uris: List<Uri>) {
        if (uris.isEmpty()) return
        stopPlayback()
        viewModelScope.launch {
            _uiState.update { it.copy(busyMessage = "Importing ${uris.size} image(s)...") }
            val st = _uiState.value
            val pid = if (st.isSample) "proj_${System.currentTimeMillis()}" else st.projectId
            val existing = if (st.isSample) emptyList() else st.images
            val imported = uris.mapIndexedNotNull { idx, uri ->
                repository.importImageUri(pid, uri, idx)
            }
            val combined = (existing + imported).sortedWith { a, b -> SrtParser.naturalCompare(a.name, b.name) }
            val cues = if (st.isSample) emptyList() else st.snapshot.cues
            val total = if (st.voiceAsset != null) st.voiceAsset.durationMs else maxOf(3000L * combined.size, cues.maxOfOrNull { it.endMs } ?: 9000L)
            val baseSnap = (if (st.isSample) TimelineSnapshot() else st.snapshot).copy(cues = cues)
            val updatedSnap = TimelineActions.applyGlobalStylePreservingEdits(
                snapshot = baseSnap.copy(hasManualVideoTiming = false),
                images = combined,
                totalMs = total,
                style = st.style,
                availableSfxDurationsMs = sfxDurationsMap()
            )
            _uiState.update {
                it.copy(
                    projectId = pid,
                    projectName = if (it.isSample) "Imported Documentary" else it.projectName,
                    isSample = false,
                    images = combined,
                    busyMessage = null
                )
            }
            commitSnapshot(updatedSnap)
            showToast("Added ${imported.size} image(s).")
        }
    }

    fun replaceImageForAsset(imgId: String, uri: Uri) {
        viewModelScope.launch {
            val st = _uiState.value
            val replaced = repository.importImageUri(st.projectId, uri, 0) ?: return@launch
            val nextImgs = st.images.map { if (it.id == imgId) replaced.copy(id = imgId, prompt = it.prompt, cue = it.cue) else it }
            bitmapCache.evictAll()
            _uiState.update { it.copy(images = nextImgs) }
            scheduleAutoSave()
            showToast("Replaced image.")
        }
    }

    fun importSrtUri(uri: Uri) {
        viewModelScope.launch {
            val text = repository.importTextUri(uri)
            val cues = SrtParser.parseSrt(text)
            if (cues.isEmpty()) {
                showToast("No valid subtitle cues found in SRT.")
                return@launch
            }
            val st = _uiState.value
            val base = st.snapshot.copy(cues = cues)
            val total = TimelineActions.getMasterClockDurationMs(st.voiceAsset, st.musicAsset, base)
            val updated = TimelineActions.applyGlobalStylePreservingEdits(base, st.images, total, st.style, sfxDurationsMap())
            commitSnapshot(updated)
            showToast("Loaded ${cues.size} subtitle cue(s).")
        }
    }

    fun importVoiceUri(uri: Uri) {
        stopPlayback()
        viewModelScope.launch {
            _uiState.update { it.copy(busyMessage = "Decoding voiceover audio...") }
            val st = _uiState.value
            val pid = if (st.isSample) "proj_${System.currentTimeMillis()}" else st.projectId
            val asset = repository.importAudioUri(pid, uri, "voice")
            if (asset == null) {
                _uiState.update { it.copy(busyMessage = null) }
                showToast("Failed to decode voiceover audio.")
                return@launch
            }
            voicePcm = AudioSynthAndMixer.decodeAudioFile(File(asset.filePath))
            val voiceClip = AudioClip(
                id = TimelineActions.nextClipId("voc"),
                name = asset.name,
                startMs = 0L,
                endMs = asset.durationMs
            )
            val baseImgs = if (st.isSample) emptyList() else st.images
            val baseCues = if (st.isSample) emptyList() else st.snapshot.cues
            val baseSnap = (if (st.isSample) TimelineSnapshot() else st.snapshot).copy(
                voiceClips = listOf(voiceClip),
                cues = baseCues
            )
            val updated = TimelineActions.applyGlobalStylePreservingEdits(
                baseSnap, baseImgs, asset.durationMs, st.style, sfxDurationsMap()
            )
            _uiState.update {
                it.copy(
                    projectId = pid,
                    isSample = false,
                    images = baseImgs,
                    voiceAsset = asset,
                    busyMessage = null
                )
            }
            commitSnapshot(updated)
            showToast("Loaded voiceover (${SrtParser.formatTimeShort(asset.durationMs)}).")
        }
    }

    fun importMusicUri(uri: Uri) {
        stopPlayback()
        viewModelScope.launch {
            _uiState.update { it.copy(busyMessage = "Decoding music track...") }
            val st = _uiState.value
            val pid = if (st.isSample) "proj_${System.currentTimeMillis()}" else st.projectId
            val asset = repository.importAudioUri(pid, uri, "music")
            if (asset == null) {
                _uiState.update { it.copy(busyMessage = null) }
                showToast("Failed to decode music audio.")
                return@launch
            }
            musicPcm = AudioSynthAndMixer.decodeAudioFile(File(asset.filePath))
            val targetEnd = maxOf(st.totalDurationMs, asset.durationMs)
            val musicClip = AudioClip(
                id = TimelineActions.nextClipId("mus"),
                name = asset.name,
                startMs = 0L,
                endMs = targetEnd,
                volume = 0.5f,
                fadeInMs = 300L,
                fadeOutMs = 800L
            )
            _uiState.update { it.copy(projectId = pid, isSample = false, musicAsset = asset, busyMessage = null) }
            commitSnapshot(st.snapshot.copy(musicClips = listOf(musicClip)))
            showToast("Loaded background music.")
        }
    }

    fun selectBuiltInMusic(option: BuiltInMusicOption) {
        stopPlayback()
        viewModelScope.launch {
            _uiState.update { it.copy(busyMessage = "Generating ${option.label}...") }
            val st = _uiState.value
            val pid = if (st.isSample) "proj_${System.currentTimeMillis()}" else st.projectId
            val asset = repository.createBuiltInMusicAsset(pid, option.id, option.label)
            musicPcm = AudioSynthAndMixer.decodeAudioFile(File(asset.filePath))
            val musicClip = AudioClip(
                id = TimelineActions.nextClipId("mus"),
                name = asset.name,
                startMs = 0L,
                endMs = st.totalDurationMs.coerceAtLeast(8000L),
                volume = 0.45f,
                fadeInMs = 300L,
                fadeOutMs = 800L
            )
            _uiState.update { it.copy(projectId = pid, isSample = false, musicAsset = asset, busyMessage = null) }
            commitSnapshot(st.snapshot.copy(musicClips = listOf(musicClip)))
            showToast("Added ${option.label} music bed.")
        }
    }

    fun importCustomSfxUri(uri: Uri, author: String = "", license: String = "Custom Upload") {
        viewModelScope.launch {
            val st = _uiState.value
            val asset = repository.importAudioUri(st.projectId, uri, "sfx") ?: return@launch
            val pcm = AudioSynthAndMixer.decodeAudioFile(File(asset.filePath))
            val cleanName = asset.name.substringBeforeLast('.')
            sfxCache[cleanName] = File(asset.filePath) to pcm
            val nextMeta = st.sfxMetadata.toMutableMap()
            nextMeta[cleanName] = SfxMetadata(
                source = "upload",
                title = cleanName,
                author = author.ifBlank { "Local file" },
                license = license
            )
            _uiState.update { it.copy(sfxNames = sfxCache.keys.toList(), sfxMetadata = nextMeta) }
            scheduleAutoSave()
            showToast("Added SFX \"$cleanName\".")
        }
    }

    fun importZipBundle(uri: Uri) {
        stopPlayback()
        viewModelScope.launch {
            _uiState.update { it.copy(busyMessage = "Extracting ZIP project bundle...") }
            runCatching {
                val pid = "proj_${System.currentTimeMillis()}"
                val res = repository.importMediaBundleZip(pid, uri)
                val voiceAsset = res.audioFiles.getOrNull(res.selectedVoiceIdx)
                val musicAsset = res.audioFiles.getOrNull(res.selectedMusicIdx)
                voicePcm = voiceAsset?.let { AudioSynthAndMixer.decodeAudioFile(File(it.filePath)) }
                musicPcm = musicAsset?.let { AudioSynthAndMixer.decodeAudioFile(File(it.filePath)) }

                val total = when {
                    voiceAsset != null -> voiceAsset.durationMs
                    res.cues.isNotEmpty() -> res.cues.maxOf { it.endMs }
                    res.images.isNotEmpty() -> res.images.size * 3000L
                    else -> 9000L
                }
                val voiceClips = voiceAsset?.let {
                    listOf(AudioClip(TimelineActions.nextClipId("voc"), it.name, 0L, it.durationMs))
                } ?: emptyList()
                val musicClips = musicAsset?.let {
                    listOf(AudioClip(TimelineActions.nextClipId("mus"), it.name, 0L, total, volume = 0.45f, fadeInMs = 300L, fadeOutMs = 800L))
                } ?: emptyList()

                val prompts = SrtParser.parsePrompts(res.promptsText)
                val matchedImgs = SrtParser.autoMatchImages(res.images, prompts, res.cues)
                val style = _uiState.value.style
                val rawSnap = TimelineSnapshot(
                    cues = res.cues,
                    voiceClips = voiceClips,
                    musicClips = musicClips
                )
                val finalSnap = TimelineActions.applyGlobalStylePreservingEdits(
                    rawSnap, matchedImgs, total, style, sfxDurationsMap()
                )
                val projTitle = repository.getDisplayName(uri).substringBeforeLast('.').ifBlank { "Imported Project" }
                undoStack.clear()
                redoStack.clear()
                bitmapCache.evictAll()
                _uiState.update {
                    it.copy(
                        projectId = pid,
                        projectName = projTitle,
                        isSample = false,
                        promptsText = res.promptsText,
                        images = matchedImgs,
                        voiceAsset = voiceAsset,
                        musicAsset = musicAsset,
                        snapshot = finalSnap,
                        totalDurationMs = total,
                        playheadMs = 0L,
                        selection = null,
                        importReport = res.report,
                        busyMessage = null
                    )
                }
                recomputeHeadroom()
                scheduleAutoSave()
                showToast("Imported ${matchedImgs.size} images & ${res.cues.size} cues.")
            }.onFailure { err ->
                _uiState.update { it.copy(busyMessage = null) }
                showToast("ZIP import failed: ${err.message}")
            }
        }
    }

    fun removeVoiceover() {
        stopPlayback()
        voicePcm = null
        val st = _uiState.value
        _uiState.update { it.copy(voiceAsset = null) }
        commitSnapshot(st.snapshot.copy(voiceClips = emptyList()))
    }

    fun removeMusic() {
        stopPlayback()
        musicPcm = null
        val st = _uiState.value
        _uiState.update { it.copy(musicAsset = null) }
        commitSnapshot(st.snapshot.copy(musicClips = emptyList()))
    }

    fun removeSubtitles() {
        commitSnapshot(_uiState.value.snapshot.copy(cues = emptyList()))
    }

    // ---- Style & Clip Updates ----

    fun updateStyle(transform: (ProjectStyle) -> ProjectStyle) {
        val st = _uiState.value
        val nextStyle = transform(st.style)
        val updatedSnap = TimelineActions.applyGlobalStylePreservingEdits(
            snapshot = st.snapshot,
            images = st.images,
            totalMs = st.totalDurationMs,
            style = nextStyle,
            availableSfxDurationsMs = sfxDurationsMap()
        )
        _uiState.update { it.copy(style = nextStyle) }
        commitSnapshot(updatedSnap)
    }

    fun resetTimingToSrt() {
        val st = _uiState.value
        val updated = TimelineActions.applyGlobalStylePreservingEdits(
            snapshot = st.snapshot.copy(hasManualVideoTiming = false),
            images = st.images,
            totalMs = st.totalDurationMs,
            style = st.style,
            availableSfxDurationsMs = sfxDurationsMap()
        )
        commitSnapshot(updated)
        showToast("Video timing reset to SRT cues.")
    }

    fun updateVideoClip(id: String, transform: (VideoClip) -> VideoClip) {
        val st = _uiState.value
        val next = st.snapshot.videoClips.map { if (it.id == id) transform(it) else it }.sortedBy { it.startMs }
        val hasManual = st.snapshot.hasManualVideoTiming || next.any { it.manualTiming }
        commitSnapshot(st.snapshot.copy(videoClips = next, hasManualVideoTiming = hasManual))
    }

    fun updateAudioClip(track: TrackType, id: String, transform: (AudioClip) -> AudioClip) {
        val st = _uiState.value
        val nextSnap = if (track == TrackType.VOICE) {
            st.snapshot.copy(voiceClips = st.snapshot.voiceClips.map { if (it.id == id) transform(it) else it })
        } else {
            st.snapshot.copy(musicClips = st.snapshot.musicClips.map { if (it.id == id) transform(it) else it })
        }
        commitSnapshot(nextSnap)
    }

    fun updateSfxClip(id: String, transform: (SfxClip) -> SfxClip) {
        val st = _uiState.value
        val next = st.snapshot.sfxClips.map { if (it.id == id) transform(it) else it }
        commitSnapshot(st.snapshot.copy(sfxClips = next))
    }

    fun insertSfxAtPlayhead(sfxName: String) {
        val st = _uiState.value
        val dur = sfxCache[sfxName]?.second?.durationMs ?: 500L
        val nid = TimelineActions.nextClipId("sfx")
        val clip = SfxClip(
            id = nid,
            sfxName = sfxName,
            startMs = st.playheadMs,
            endMs = st.playheadMs + dur.coerceIn(180L, 4000L),
            volume = 0.55f,
            manual = true
        )
        val next = (st.snapshot.sfxClips + clip).sortedBy { it.startMs }
        commitSnapshot(st.snapshot.copy(sfxClips = next))
        _uiState.update { it.copy(selection = TimelineSelection(TrackType.SFX, nid)) }
        auditionSfx(sfxName)
    }

    fun insertMotionGraphic(clip: MotionGraphicClip) {
        val st = _uiState.value
        val next = (st.snapshot.motionClips + clip).sortedBy { it.startMs }
        commitSnapshot(st.snapshot.copy(motionClips = next))
        _uiState.update { it.copy(selection = TimelineSelection(TrackType.GRAPHICS, clip.id)) }
        showToast("Inserted ${clip.label}.")
    }

    fun updateMotionClip(id: String, transform: (MotionGraphicClip) -> MotionGraphicClip) {
        val st = _uiState.value
        val next = st.snapshot.motionClips.map { if (it.id == id) transform(it) else it }
        commitSnapshot(st.snapshot.copy(motionClips = next))
    }

    fun updateCue(id: String, transform: (Cue) -> Cue) {
        val st = _uiState.value
        val next = st.snapshot.cues.map { if (it.id == id) transform(it) else it }.sortedBy { it.startMs }
        commitSnapshot(st.snapshot.copy(cues = next))
    }

    fun addCueAtPlayhead(text: String) {
        val st = _uiState.value
        val nid = TimelineActions.nextClipId("cue")
        val cue = Cue(
            id = nid,
            startMs = st.playheadMs,
            endMs = st.playheadMs + 2500L,
            text = text.ifBlank { "New subtitle line" }
        )
        val next = (st.snapshot.cues + cue).sortedBy { it.startMs }
        commitSnapshot(st.snapshot.copy(cues = next))
        _uiState.update { it.copy(selection = TimelineSelection(TrackType.SUBTITLES, nid)) }
    }

    fun shiftAllCues(deltaMs: Long) {
        val st = _uiState.value
        val next = st.snapshot.cues.map { c ->
            val dur = (c.endMs - c.startMs).coerceAtLeast(200L)
            val ns = (c.startMs + deltaMs).coerceAtLeast(0L)
            c.copy(startMs = ns, endMs = ns + dur)
        }
        commitSnapshot(st.snapshot.copy(cues = next))
    }

    fun toggleTrackMute(track: TrackType) {
        val m = _uiState.value.snapshot.mutes
        val nextM = when (track) {
            TrackType.VOICE -> m.copy(voice = !m.voice)
            TrackType.MUSIC -> m.copy(music = !m.music)
            TrackType.SFX -> m.copy(sfx = !m.sfx)
            TrackType.SUBTITLES -> m.copy(subtitles = !m.subtitles)
            TrackType.GRAPHICS -> m.copy(graphics = !m.graphics)
            TrackType.VIDEO -> m
        }
        commitSnapshot(_uiState.value.snapshot.copy(mutes = nextM))
    }

    fun splitSelection() {
        val st = _uiState.value
        val (nextSnap, nextSel) = TimelineActions.splitAtPlayhead(st.snapshot, st.selection, st.playheadMs)
        if (nextSnap != st.snapshot) {
            commitSnapshot(nextSnap)
            _uiState.update { it.copy(selection = nextSel) }
        } else {
            showToast("Place playhead inside a selected clip to split.")
        }
    }

    fun duplicateSelection() {
        val st = _uiState.value
        val (nextSnap, nextSel) = TimelineActions.duplicateSelection(st.snapshot, st.selection)
        if (nextSnap != st.snapshot) {
            commitSnapshot(nextSnap)
            _uiState.update { it.copy(selection = nextSel) }
        }
    }

    fun deleteSelection() {
        val st = _uiState.value
        val nextSnap = TimelineActions.deleteSelection(st.snapshot, st.selection)
        if (nextSnap != st.snapshot) {
            commitSnapshot(nextSnap)
            _uiState.update { it.copy(selection = null) }
        }
    }

    fun copySelection() {
        val st = _uiState.value
        val sel = st.selection ?: return
        clipboard = when (sel.track) {
            TrackType.VIDEO -> st.snapshot.videoClips.find { it.id == sel.id }?.let { ClipboardItem.Video(it) }
            TrackType.SUBTITLES -> st.snapshot.cues.find { it.id == sel.id }?.let { ClipboardItem.CueItem(it) }
            TrackType.VOICE -> st.snapshot.voiceClips.find { it.id == sel.id }?.let { ClipboardItem.Audio(TrackType.VOICE, it) }
            TrackType.MUSIC -> st.snapshot.musicClips.find { it.id == sel.id }?.let { ClipboardItem.Audio(TrackType.MUSIC, it) }
            TrackType.SFX -> st.snapshot.sfxClips.find { it.id == sel.id }?.let { ClipboardItem.Sfx(it) }
            TrackType.GRAPHICS -> st.snapshot.motionClips.find { it.id == sel.id }?.let { ClipboardItem.Graphics(it) }
        }
        _uiState.update { it.copy(hasClipboard = clipboard != null) }
        if (clipboard != null) showToast("Copied clip.")
    }

    fun pasteAtPlayhead() {
        val item = clipboard ?: return
        val st = _uiState.value
        val t = st.playheadMs
        val snap = st.snapshot
        when (item) {
            is ClipboardItem.Video -> {
                val dur = (item.clip.endMs - item.clip.startMs).coerceAtLeast(200L)
                val nid = TimelineActions.nextClipId("vid")
                val c = item.clip.copy(id = nid, startMs = t, endMs = t + dur, manualTiming = true)
                commitSnapshot(snap.copy(videoClips = (snap.videoClips + c).sortedBy { it.startMs }, hasManualVideoTiming = true))
                _uiState.update { it.copy(selection = TimelineSelection(TrackType.VIDEO, nid)) }
            }
            is ClipboardItem.CueItem -> {
                val dur = (item.cue.endMs - item.cue.startMs).coerceAtLeast(200L)
                val nid = TimelineActions.nextClipId("cue")
                val c = item.cue.copy(id = nid, startMs = t, endMs = t + dur)
                commitSnapshot(snap.copy(cues = (snap.cues + c).sortedBy { it.startMs }))
                _uiState.update { it.copy(selection = TimelineSelection(TrackType.SUBTITLES, nid)) }
            }
            is ClipboardItem.Audio -> {
                val dur = (item.clip.endMs - item.clip.startMs).coerceAtLeast(200L)
                val nid = TimelineActions.nextClipId(if (item.track == TrackType.VOICE) "voc" else "mus")
                val c = item.clip.copy(id = nid, startMs = t, endMs = t + dur, manualTiming = true)
                val next = if (item.track == TrackType.VOICE) {
                    snap.copy(voiceClips = (snap.voiceClips + c).sortedBy { it.startMs })
                } else {
                    snap.copy(musicClips = (snap.musicClips + c).sortedBy { it.startMs })
                }
                commitSnapshot(next)
                _uiState.update { it.copy(selection = TimelineSelection(item.track, nid)) }
            }
            is ClipboardItem.Sfx -> {
                val dur = (item.clip.endMs - item.clip.startMs).coerceAtLeast(150L)
                val nid = TimelineActions.nextClipId("sfx")
                val c = item.clip.copy(id = nid, startMs = t, endMs = t + dur, manual = true, autoKey = null)
                commitSnapshot(snap.copy(sfxClips = (snap.sfxClips + c).sortedBy { it.startMs }))
                _uiState.update { it.copy(selection = TimelineSelection(TrackType.SFX, nid)) }
            }
            is ClipboardItem.Graphics -> {
                val dur = (item.clip.endMs - item.clip.startMs).coerceAtLeast(400L)
                val nid = TimelineActions.nextClipId("gfx")
                val c = item.clip.copy(id = nid, startMs = t, endMs = t + dur)
                commitSnapshot(snap.copy(motionClips = (snap.motionClips + c).sortedBy { it.startMs }))
                _uiState.update { it.copy(selection = TimelineSelection(TrackType.GRAPHICS, nid)) }
            }
        }
    }

    fun nudgeSelectionStart(deltaMs: Long) {
        val st = _uiState.value
        val sel = st.selection ?: return
        val snap = st.snapshot
        when (sel.track) {
            TrackType.VIDEO -> updateVideoClip(sel.id) { c ->
                val dur = (c.endMs - c.startMs).coerceAtLeast(150L)
                val ns = (c.startMs + deltaMs).coerceAtLeast(0L)
                c.copy(startMs = ns, endMs = ns + dur, manualTiming = true)
            }
            TrackType.SUBTITLES -> updateCue(sel.id) { c ->
                val dur = (c.endMs - c.startMs).coerceAtLeast(200L)
                val ns = (c.startMs + deltaMs).coerceAtLeast(0L)
                c.copy(startMs = ns, endMs = ns + dur)
            }
            TrackType.VOICE, TrackType.MUSIC -> updateAudioClip(sel.track, sel.id) { c ->
                val dur = (c.endMs - c.startMs).coerceAtLeast(150L)
                val ns = (c.startMs + deltaMs).coerceAtLeast(0L)
                c.copy(startMs = ns, endMs = ns + dur, manualTiming = true)
            }
            TrackType.SFX -> updateSfxClip(sel.id) { c ->
                val dur = (c.endMs - c.startMs).coerceAtLeast(100L)
                val ns = (c.startMs + deltaMs).coerceAtLeast(0L)
                c.copy(startMs = ns, endMs = ns + dur, manual = true, autoKey = null)
            }
            TrackType.GRAPHICS -> updateMotionClip(sel.id) { c ->
                val dur = (c.endMs - c.startMs).coerceAtLeast(300L)
                val ns = (c.startMs + deltaMs).coerceAtLeast(0L)
                c.copy(startMs = ns, endMs = ns + dur)
            }
        }
    }

    fun nudgeSelectionEnd(deltaMs: Long) {
        val sel = _uiState.value.selection ?: return
        when (sel.track) {
            TrackType.VIDEO -> updateVideoClip(sel.id) { c ->
                c.copy(endMs = (c.endMs + deltaMs).coerceAtLeast(c.startMs + 150L), manualTiming = true)
            }
            TrackType.SUBTITLES -> updateCue(sel.id) { c ->
                c.copy(endMs = (c.endMs + deltaMs).coerceAtLeast(c.startMs + 200L))
            }
            TrackType.VOICE, TrackType.MUSIC -> updateAudioClip(sel.track, sel.id) { c ->
                c.copy(endMs = (c.endMs + deltaMs).coerceAtLeast(c.startMs + 150L), manualTiming = true)
            }
            TrackType.SFX -> updateSfxClip(sel.id) { c ->
                c.copy(endMs = (c.endMs + deltaMs).coerceAtLeast(c.startMs + 100L), manual = true, autoKey = null)
            }
            TrackType.GRAPHICS -> updateMotionClip(sel.id) { c ->
                c.copy(endMs = (c.endMs + deltaMs).coerceAtLeast(c.startMs + 300L))
            }
        }
    }

    fun fixAudioClipping() {
        val st = _uiState.value
        val rep = st.headroomReport
        if (!rep.isClippingRisk) return
        val nextSnap = st.snapshot.copy(
            voiceClips = st.snapshot.voiceClips.map { it.copy(volume = (it.volume * rep.recommendedVoiceScale).coerceIn(0.1f, 1.5f)) },
            musicClips = st.snapshot.musicClips.map { it.copy(volume = (it.volume * rep.recommendedMusicScale).coerceIn(0.05f, 1.5f)) },
            sfxClips = st.snapshot.sfxClips.map { it.copy(volume = (it.volume * rep.recommendedSfxScale).coerceIn(0.05f, 1.5f)) }
        )
        commitSnapshot(nextSnap)
        showToast("Balanced clip gains to remove clipping risk.")
    }

    private fun recomputeHeadroom() {
        val st = _uiState.value
        val rep = AudioSynthAndMixer.analyzeAudioHeadroom(
            voicePcm = voicePcm,
            musicPcm = musicPcm,
            voiceClips = st.snapshot.voiceClips,
            musicClips = st.snapshot.musicClips,
            sfxClips = st.snapshot.sfxClips,
            sfxMap = sfxCache.mapValues { it.value.second },
            mutes = st.snapshot.mutes,
            ducking = st.style.ducking
        )
        _uiState.update { it.copy(headroomReport = rep) }
    }

    // ---- Smart Match & Rename ----

    fun updatePromptsText(text: String) {
        val st = _uiState.value
        val prompts = SrtParser.parsePrompts(text)
        val rematched = SrtParser.autoMatchImages(st.images, prompts, st.snapshot.cues)
        _uiState.update { it.copy(promptsText = text, images = rematched) }
        scheduleAutoSave()
    }

    fun updateImageManualMatch(imgId: String, promptNum: Int?, cueNum: Int?) {
        val st = _uiState.value
        val next = st.images.map { img ->
            if (img.id == imgId) {
                img.copy(prompt = promptNum, cue = cueNum, conf = 1f, reason = "Manually paired", by = "manual")
            } else img
        }
        _uiState.update { it.copy(images = next) }
        scheduleAutoSave()
    }

    fun applyMatchOrderToTimeline() {
        val st = _uiState.value
        val sorted = st.images.sortedWith(compareBy<ImageAsset> { it.cue ?: Int.MAX_VALUE }.thenBy { it.prompt ?: Int.MAX_VALUE })
        val updated = TimelineActions.applyGlobalStylePreservingEdits(
            snapshot = st.snapshot.copy(hasManualVideoTiming = false),
            images = sorted,
            totalMs = st.totalDurationMs,
            style = st.style,
            availableSfxDurationsMs = sfxDurationsMap()
        )
        _uiState.update { it.copy(images = sorted) }
        commitSnapshot(updated)
        showToast("Applied matched order to timeline.")
    }

    fun exportRenamedImagesZip(outUri: Uri) {
        val st = _uiState.value
        viewModelScope.launch {
            _uiState.update { it.copy(busyMessage = "Packaging renamed images ZIP...") }
            runCatching {
                repository.exportRenamedImagesZip(st.images, st.snapshot.cues, outUri)
            }.onSuccess {
                showToast("Exported renamed images ZIP + CSV.")
            }.onFailure {
                showToast("ZIP export failed: ${it.message}")
            }
            _uiState.update { it.copy(busyMessage = null) }
        }
    }

    // ---- Project Backups & Archives ----

    private fun buildCurrentPayload(): PersistedProjectPayload {
        val st = _uiState.value
        return PersistedProjectPayload(
            id = st.projectId,
            name = st.projectName,
            sample = st.isSample,
            promptsText = st.promptsText,
            style = st.style,
            timeline = st.snapshot,
            images = st.images,
            voice = st.voiceAsset,
            music = st.musicAsset,
            customSfxFiles = sfxCache.filterKeys { it !in TimelineActions.DEFAULT_BUILT_IN_SFX_NAMES }
                .mapValues { it.value.first.absolutePath },
            sfxMetadata = st.sfxMetadata
        )
    }

    private fun scheduleAutoSave() {
        autoSaveJob?.cancel()
        autoSaveJob = viewModelScope.launch {
            delay(1200L)
            val payload = buildCurrentPayload()
            if (!payload.sample || payload.images.size > 3 || payload.voice != null || payload.timeline.motionClips.isNotEmpty()) {
                repository.saveProject(payload)
                repository.saveBackup(payload.id, "Crash recovery checkpoint", "crash-recovery", payload)
                repository.setSessionDirty(false)
            }
        }
    }

    private fun startBackupTicker() {
        backupJob?.cancel()
        backupJob = viewModelScope.launch {
            while (isActive) {
                delay(180_000L) // every 3 min
                val payload = buildCurrentPayload()
                if (!payload.sample) {
                    repository.saveBackup(payload.id, "Auto-save checkpoint", "auto", payload)
                }
            }
        }
    }

    fun createManualBackup(label: String) {
        viewModelScope.launch {
            val payload = buildCurrentPayload()
            repository.saveProject(payload)
            repository.saveBackup(payload.id, label.ifBlank { "Manual snapshot" }, "manual", payload)
            showToast("Backup snapshot saved.")
        }
    }

    fun restoreBackup(entity: BackupEntity) {
        val payload = repository.decodeBackupPayload(entity) ?: return
        viewModelScope.launch {
            hydratePayload(payload)
            showToast("Restored backup \"${entity.label}\".")
        }
    }

    fun dismissCrashRecovery() {
        repository.setSessionDirty(false)
        _uiState.update { it.copy(crashRecoveryBackup = null) }
    }

    fun exportProjectArchive(outUri: Uri) {
        viewModelScope.launch {
            _uiState.update { it.copy(busyMessage = "Creating project archive (.avmproj.zip)...") }
            runCatching {
                repository.exportProjectArchive(buildCurrentPayload(), outUri)
            }.onSuccess {
                showToast("Project archive saved.")
            }.onFailure {
                showToast("Export failed: ${it.message}")
            }
            _uiState.update { it.copy(busyMessage = null) }
        }
    }

    fun importProjectArchive(uri: Uri) {
        viewModelScope.launch {
            _uiState.update { it.copy(busyMessage = "Importing project archive...") }
            runCatching {
                val payload = repository.importProjectArchive(uri)
                hydratePayload(payload)
                repository.saveProject(payload)
            }.onSuccess {
                showToast("Project archive imported.")
            }.onFailure {
                showToast("Import failed: ${it.message}")
            }
            _uiState.update { it.copy(busyMessage = null) }
        }
    }

    // ---- Local MP4 Export ----

    fun startLocalMp4Export() {
        stopPlayback()
        if (_uiState.value.localExport.running) return
        val st = _uiState.value
        val (w, h) = SrtParser.parseDimensions(st.style.size)
        val outDir = File(appContext.filesDir, "exports").apply { mkdirs() }
        val safeTitle = st.projectName.replace(Regex("[^\\w\\-]"), "_").ifBlank { "documentary" }
        val outFile = File(outDir, "${safeTitle}_${w}x${h}_${st.style.fps}fps.mp4")

        localExportJob?.cancel()
        localExportJob = viewModelScope.launch {
            _uiState.update {
                it.copy(localExport = LocalExportProgress(running = true, progress = 0.01f, message = "Starting local render..."))
            }
            runCatching {
                LocalMp4Exporter.exportMp4(
                    outFile = outFile,
                    width = w,
                    height = h,
                    fps = st.style.fps,
                    masterClockMs = st.totalDurationMs,
                    clips = st.snapshot.videoClips,
                    imagesById = st.images.associateBy { it.id },
                    bitmapProvider = ::getBitmapForAsset,
                    motionClips = st.snapshot.motionClips,
                    cues = st.snapshot.cues,
                    voicePcm = voicePcm,
                    musicPcm = musicPcm,
                    voiceClips = st.snapshot.voiceClips,
                    musicClips = st.snapshot.musicClips,
                    sfxClips = st.snapshot.sfxClips,
                    sfxMap = sfxCache.mapValues { it.value.second },
                    mutes = st.snapshot.mutes,
                    ducking = st.style.ducking,
                    defaultMotion = st.style.motion,
                    fillFrame = st.style.fill,
                    showSubs = st.style.subs,
                    subtitleStyle = st.style.subtitleStyle,
                    onProgress = { ratio, msg ->
                        _uiState.update { s ->
                            s.copy(localExport = s.localExport.copy(running = true, progress = ratio, message = msg))
                        }
                    }
                )
            }.onSuccess { resultFile ->
                saveVideoToPublicDownloads(resultFile)
                _uiState.update {
                    it.copy(
                        localExport = LocalExportProgress(
                            running = false,
                            progress = 1f,
                            message = "Saved to Downloads/${resultFile.name}",
                            outputPath = resultFile.absolutePath
                        )
                    )
                }
                showToast("MP4 exported successfully.")
            }.onFailure { err ->
                if (err !is CancellationException) {
                    _uiState.update {
                        it.copy(
                            localExport = LocalExportProgress(
                                running = false,
                                error = err.message ?: "Local MP4 export failed."
                            )
                        )
                    }
                } else {
                    _uiState.update { it.copy(localExport = LocalExportProgress()) }
                }
            }
        }
    }

    fun cancelLocalExport() {
        localExportJob?.cancel()
        _uiState.update { it.copy(localExport = LocalExportProgress()) }
    }

    // ---- Cloud Render Server ----

    fun updateCloudConfig(serverUrl: String, token: String) {
        cloudClient.saveServerUrl(serverUrl)
        cloudClient.saveToken(token)
        _uiState.update {
            it.copy(
                cloud = it.cloud.copy(
                    serverUrl = serverUrl.trim().trimEnd('/'),
                    authToken = token.trim()
                )
            )
        }
    }

    fun testCloudConnection() {
        val c = _uiState.value.cloud
        viewModelScope.launch {
            _uiState.update { it.copy(cloud = it.cloud.copy(checkingHealth = true, healthMessage = "Checking server...")) }
            cloudClient.checkHealth(c.serverUrl, c.authToken).onSuccess { h ->
                _uiState.update {
                    it.copy(
                        cloud = it.cloud.copy(
                            checkingHealth = false,
                            healthOk = h.ok,
                            healthMessage = if (h.ok) "Connected (${h.workers ?: 1} worker(s))" else "Server reported not ready"
                        )
                    )
                }
                refreshCloudHistory()
            }.onFailure { err ->
                _uiState.update {
                    it.copy(
                        cloud = it.cloud.copy(
                            checkingHealth = false,
                            healthOk = false,
                            healthMessage = err.message ?: "Connection failed"
                        )
                    )
                }
            }
        }
    }

    fun refreshCloudHistory() {
        val c = _uiState.value.cloud
        viewModelScope.launch {
            cloudClient.listJobs(c.serverUrl, c.authToken).onSuccess { list ->
                _uiState.update { it.copy(cloud = it.cloud.copy(history = list)) }
            }
        }
    }

    fun startCloudRender() {
        stopPlayback()
        val st = _uiState.value
        if (st.cloud.jobStatus == "uploading" || st.cloud.jobStatus == "queued" || st.cloud.jobStatus == "rendering") {
            return
        }
        if (st.snapshot.videoClips.isEmpty() && st.snapshot.motionClips.isEmpty()) {
            _uiState.update {
                it.copy(
                    cloud = it.cloud.copy(
                        jobStatus = "failed",
                        error = "Add at least one image or motion clip before exporting.",
                        message = "Nothing to render"
                    )
                )
            }
            return
        }
        val (w, h) = SrtParser.parseDimensions(st.style.size)
        viewModelScope.launch {
            _uiState.update {
                it.copy(
                    cloud = it.cloud.copy(
                        jobStatus = "uploading",
                        progress = 2,
                        message = "Preparing media upload...",
                        error = "",
                        downloadReady = false,
                        localDownloadedPath = null
                    )
                )
            }
            cloudClient.submitCloudRenderJob(
                baseUrl = st.cloud.serverUrl,
                token = st.cloud.authToken,
                projectTitle = st.projectName,
                width = w,
                height = h,
                fps = st.style.fps,
                masterClockMs = st.totalDurationMs,
                style = st.style,
                snapshot = st.snapshot,
                images = st.images,
                voiceAsset = st.voiceAsset,
                musicAsset = st.musicAsset,
                sfxFiles = sfxCache.mapValues { it.value.first },
                bitmapProvider = ::getBitmapForAsset,
                onUploadProgress = { pct, msg ->
                    _uiState.update { s ->
                        s.copy(cloud = s.cloud.copy(jobStatus = "uploading", progress = pct, message = msg))
                    }
                }
            ).onSuccess { jobId ->
                _uiState.update {
                    it.copy(
                        cloud = it.cloud.copy(
                            activeJobId = jobId,
                            jobStatus = "queued",
                            progress = 1,
                            message = "Queued on render server..."
                        )
                    )
                }
                startCloudPolling(jobId)
            }.onFailure { err ->
                _uiState.update {
                    it.copy(
                        cloud = it.cloud.copy(
                            jobStatus = "failed",
                            error = err.message ?: "Failed to start server render.",
                            message = err.message ?: "Upload failed"
                        )
                    )
                }
            }
        }
    }

    private fun startCloudPolling(jobId: String) {
        cloudPollJob?.cancel()
        cloudPollJob = viewModelScope.launch {
            var consecutiveErrors = 0
            while (isActive) {
                delay(2200L)
                val c = _uiState.value.cloud
                cloudClient.pollJob(c.serverUrl, c.authToken, jobId).onSuccess { job ->
                    consecutiveErrors = 0
                    _uiState.update {
                        it.copy(
                            cloud = it.cloud.copy(
                                activeJobId = job.id,
                                jobStatus = job.status,
                                progress = job.progress,
                                message = job.message,
                                etaSeconds = job.etaSeconds,
                                downloadReady = job.status == "done",
                                error = if (job.status == "failed") job.message.ifBlank { "Server render failed." } else ""
                            )
                        )
                    }
                    if (job.status == "done" || job.status == "failed" || job.status == "cancelled") {
                        refreshCloudHistory()
                        cancel()
                    }
                }.onFailure { err ->
                    consecutiveErrors++
                    val msg = err.message ?: "Lost connection to render server."
                    if (msg.contains("404") || msg.contains("Not found", ignoreCase = true) || consecutiveErrors >= 5) {
                        _uiState.update {
                            it.copy(
                                cloud = it.cloud.copy(
                                    jobStatus = "failed",
                                    error = msg,
                                    message = msg
                                )
                            )
                        }
                        cancel()
                    }
                }
            }
        }
    }

    fun retryCloudJob(jobId: String) {
        val c = _uiState.value.cloud
        viewModelScope.launch {
            cloudClient.retryJob(c.serverUrl, c.authToken, jobId).onSuccess {
                _uiState.update {
                    it.copy(cloud = it.cloud.copy(activeJobId = jobId, jobStatus = "queued", progress = 1, error = ""))
                }
                startCloudPolling(jobId)
            }.onFailure { err ->
                showToast("Retry failed: ${err.message}")
            }
        }
    }

    fun deleteCloudJob(jobId: String) {
        val c = _uiState.value.cloud
        viewModelScope.launch {
            cloudClient.deleteJob(c.serverUrl, c.authToken, jobId).onSuccess {
                if (_uiState.value.cloud.activeJobId == jobId) {
                    cloudPollJob?.cancel()
                    _uiState.update {
                        it.copy(cloud = it.cloud.copy(activeJobId = "", jobStatus = "", progress = 0, downloadReady = false))
                    }
                }
                refreshCloudHistory()
            }
        }
    }

    fun downloadCloudMp4(jobId: String, titleHint: String) {
        val c = _uiState.value.cloud
        val dir = File(appContext.filesDir, "exports").apply { mkdirs() }
        val safeName = "${titleHint.replace(Regex("[^\\w\\-]"), "_").ifBlank { "documentary" }}_${jobId.take(6)}.mp4"
        val dest = File(dir, safeName)
        viewModelScope.launch {
            _uiState.update { it.copy(busyMessage = "Downloading MP4 from server...") }
            cloudClient.downloadResultMp4(c.serverUrl, c.authToken, jobId, dest) { pct ->
                _uiState.update { s -> s.copy(busyMessage = "Downloading MP4 ($pct%)...") }
            }.onSuccess { f ->
                saveVideoToPublicDownloads(f)
                _uiState.update {
                    it.copy(
                        busyMessage = null,
                        cloud = it.cloud.copy(localDownloadedPath = f.absolutePath)
                    )
                }
                showToast("Downloaded to Downloads/${f.name}")
            }.onFailure { err ->
                _uiState.update { it.copy(busyMessage = null) }
                showToast("Download failed: ${err.message}")
            }
        }
    }

    private fun saveVideoToPublicDownloads(file: File) {
        runCatching {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val values = ContentValues().apply {
                    put(MediaStore.Downloads.DISPLAY_NAME, file.name)
                    put(MediaStore.Downloads.MIME_TYPE, "video/mp4")
                    put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/DocStudio")
                }
                val resolver = appContext.contentResolver
                val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                if (uri != null) {
                    resolver.openOutputStream(uri)?.use { out ->
                        file.inputStream().use { it.copyTo(out) }
                    }
                }
            }
        }
    }

    fun shareFile(filePath: String) {
        val f = File(filePath)
        if (!f.exists()) return
        val uri = FileProvider.getUriForFile(appContext, "${appContext.packageName}.fileprovider", f)
        val intent = Intent(Intent.ACTION_SEND).apply {
            type = "video/mp4"
            putExtra(Intent.EXTRA_STREAM, uri)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        appContext.startActivity(Intent.createChooser(intent, "Share Documentary MP4").apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        })
    }

    fun showToast(msg: String) {
        _uiState.update { it.copy(statusToast = msg) }
    }

    fun clearToast() {
        _uiState.update { it.copy(statusToast = null) }
    }

    override fun onCleared() {
        super.onCleared()
        livePlayer.stop()
    }
}
