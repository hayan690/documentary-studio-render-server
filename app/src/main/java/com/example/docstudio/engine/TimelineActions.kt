package com.example.docstudio.engine

import com.example.docstudio.model.*
import java.util.concurrent.atomic.AtomicInteger
import kotlin.math.max
import kotlin.math.min

object TimelineActions {
    private val idCounter = AtomicInteger(100)

    fun nextClipId(prefix: String): String = "${prefix}_${idCounter.incrementAndGet()}"

    val MIX_TRANSITIONS = listOf(
        "cross", "fade", "dissolveWarm", "wipeLeft", "wipeRight", "iris", "zoomIn", "left", "blur"
    )

    val DEFAULT_BUILT_IN_SFX_NAMES = listOf(
        "Soft click", "Whoosh", "Pop", "Click", "Boom", "Ding", "Riser",
        "Swoosh up", "Swoosh down", "Long whoosh", "Camera shutter", "Tick",
        "Thud", "Cinematic hit", "Sub drop", "Tension riser", "Glitch",
        "Sparkle", "Typewriter key", "Heartbeat", "Bell", "Notification",
        "Paper slide", "Low rumble", "Time stop"
    )

    fun getMasterClockDurationMs(
        voiceAsset: AudioAsset?,
        musicAsset: AudioAsset?,
        snapshot: TimelineSnapshot
    ): Long {
        if (voiceAsset != null && voiceAsset.durationMs > 0L) {
            return voiceAsset.durationMs
        }
        val maxVoiceClip = snapshot.voiceClips.maxOfOrNull { it.endMs } ?: 0L
        if (maxVoiceClip > 0L) return maxVoiceClip
        val maxCue = snapshot.cues.maxOfOrNull { it.endMs } ?: 0L
        val maxVideo = snapshot.videoClips.maxOfOrNull { it.endMs } ?: 0L
        val maxMusic = snapshot.musicClips.maxOfOrNull { it.endMs } ?: (musicAsset?.durationMs ?: 0L)
        val maxGfx = snapshot.motionClips.maxOfOrNull { it.endMs } ?: 0L
        return max(1000L, listOf(maxCue, maxVideo, maxMusic, maxGfx).maxOrNull() ?: 9000L)
    }

    fun computeStartTimesMs(
        images: List<ImageAsset>,
        cues: List<Cue>,
        totalMs: Long,
        mode: String
    ): List<Long> {
        if (images.isEmpty()) return emptyList()
        val n = images.size
        val safeTotal = max(n * 400L, totalMs)
        if (mode == "line" && cues.isNotEmpty()) {
            val rawStarts = images.mapIndexed { idx, img ->
                val cueIdx = ((img.cue ?: (idx + 1)) - 1).coerceIn(0, cues.lastIndex)
                cues[cueIdx].startMs
            }
            val monotonic = mutableListOf<Long>()
            var prev = -1L
            for (s in rawStarts) {
                val clamped = max(prev + 250L, min(safeTotal - 250L, s))
                monotonic.add(clamped)
                prev = clamped
            }
            if (monotonic.isNotEmpty()) monotonic[0] = 0L
            return monotonic
        }
        // "spread" mode evenly distributes across total duration
        val spanPerImg = safeTotal.toDouble() / n.toDouble()
        return (0 until n).map { i -> (i * spanPerImg).toLong() }
    }

    fun pickTransition(choice: String, index: Int): String {
        if (choice == "mix") {
            return MIX_TRANSITIONS[index % MIX_TRANSITIONS.size]
        }
        return choice
    }

    fun pickAutoSfx(choice: String, index: Int): String {
        if (choice == "mix") {
            val pool = listOf("Soft click", "Whoosh", "Pop", "Camera shutter", "Paper slide")
            return pool[index % pool.size]
        }
        return choice
    }

    fun buildAutoVideoClips(
        images: List<ImageAsset>,
        cues: List<Cue>,
        totalMs: Long,
        style: ProjectStyle
    ): List<VideoClip> {
        if (images.isEmpty()) return emptyList()
        val starts = computeStartTimesMs(images, cues, totalMs, style.mode)
        return images.mapIndexed { idx, img ->
            val start = starts[idx]
            val end = if (idx < images.lastIndex) max(start + 150L, starts[idx + 1]) else max(start + 400L, totalMs)
            VideoClip(
                id = nextClipId("vid"),
                imgId = img.id,
                startMs = start,
                endMs = end,
                `in` = pickTransition(style.allIn, idx),
                out = pickTransition(style.allOut, idx)
            )
        }
    }

    fun syncAutoSfxForCuts(
        snapshot: TimelineSnapshot,
        allSfxChoice: String,
        vol: Float,
        availableSfxDurationsMs: Map<String, Long>
    ): List<SfxClip> {
        val manualOrEdited = snapshot.sfxClips.filter { it.manual || it.autoKey == null }
        if (allSfxChoice.isBlank()) return manualOrEdited

        val suppressed = snapshot.suppressedAutoSfxKeys.toSet()
        val autoClips = mutableListOf<SfxClip>()
        val clips = snapshot.videoClips
        for (i in 1 until clips.size) {
            val cutMs = clips[i].startMs
            val key = "cut_${clips[i].id}_$cutMs"
            if (key in suppressed) continue
            val sfxName = pickAutoSfx(allSfxChoice, i)
            val naturalDur = availableSfxDurationsMs[sfxName] ?: 450L
            autoClips.add(
                SfxClip(
                    id = nextClipId("sfx"),
                    sfxName = sfxName,
                    startMs = max(0L, cutMs - 40L),
                    endMs = max(0L, cutMs - 40L) + naturalDur.coerceIn(150L, 2500L),
                    volume = vol,
                    autoKey = key,
                    manual = false
                )
            )
        }
        return (manualOrEdited + autoClips).sortedBy { it.startMs }
    }

    fun applyGlobalStylePreservingEdits(
        snapshot: TimelineSnapshot,
        images: List<ImageAsset>,
        totalMs: Long,
        style: ProjectStyle,
        availableSfxDurationsMs: Map<String, Long>
    ): TimelineSnapshot {
        val rebuilt = if (snapshot.hasManualVideoTiming && snapshot.videoClips.isNotEmpty()) {
            snapshot.videoClips.mapIndexed { idx, existing ->
                existing.copy(
                    `in` = if (existing.manualIn) existing.`in` else pickTransition(style.allIn, idx),
                    out = if (existing.manualOut) existing.out else pickTransition(style.allOut, idx)
                )
            }
        } else {
            val existingByImg = snapshot.videoClips.associateBy { it.imgId }
            val fresh = buildAutoVideoClips(images, snapshot.cues, totalMs, style)
            fresh.mapIndexed { idx, c ->
                val prev = existingByImg[c.imgId]
                if (prev != null) {
                    c.copy(
                        id = prev.id,
                        `in` = if (prev.manualIn) prev.`in` else pickTransition(style.allIn, idx),
                        out = if (prev.manualOut) prev.out else pickTransition(style.allOut, idx),
                        manualIn = prev.manualIn,
                        manualOut = prev.manualOut,
                        cameraMode = prev.cameraMode,
                        cameraKeyframes = prev.cameraKeyframes,
                        cameraShake = prev.cameraShake,
                        cameraReason = prev.cameraReason,
                        manualCamera = prev.manualCamera,
                        adjustments = prev.adjustments
                    )
                } else c
            }
        }

        val nextSnap = snapshot.copy(videoClips = rebuilt)
        val syncedSfx = syncAutoSfxForCuts(nextSnap, style.allSfx, style.vol, availableSfxDurationsMs)
        return nextSnap.copy(sfxClips = syncedSfx)
    }

    fun moveClip(
        snapshot: TimelineSnapshot,
        track: TrackType,
        id: String,
        newStartMs: Long
    ): TimelineSnapshot {
        val clampedStart = max(0L, newStartMs)
        return when (track) {
            TrackType.VIDEO -> {
                val next = snapshot.videoClips.map { c ->
                    if (c.id == id) {
                        val dur = max(100L, c.endMs - c.startMs)
                        c.copy(startMs = clampedStart, endMs = clampedStart + dur, manualTiming = true)
                    } else c
                }.sortedBy { it.startMs }
                snapshot.copy(videoClips = next, hasManualVideoTiming = true)
            }
            TrackType.SUBTITLES -> {
                val next = snapshot.cues.map { c ->
                    if (c.id == id) {
                        val dur = max(200L, c.endMs - c.startMs)
                        c.copy(startMs = clampedStart, endMs = clampedStart + dur)
                    } else c
                }.sortedBy { it.startMs }
                snapshot.copy(cues = next)
            }
            TrackType.VOICE -> {
                val next = snapshot.voiceClips.map { c ->
                    if (c.id == id) {
                        val dur = max(100L, c.endMs - c.startMs)
                        c.copy(startMs = clampedStart, endMs = clampedStart + dur, manualTiming = true)
                    } else c
                }.sortedBy { it.startMs }
                snapshot.copy(voiceClips = next)
            }
            TrackType.MUSIC -> {
                val next = snapshot.musicClips.map { c ->
                    if (c.id == id) {
                        val dur = max(100L, c.endMs - c.startMs)
                        c.copy(startMs = clampedStart, endMs = clampedStart + dur, manualTiming = true)
                    } else c
                }.sortedBy { it.startMs }
                snapshot.copy(musicClips = next)
            }
            TrackType.SFX -> {
                val next = snapshot.sfxClips.map { c ->
                    if (c.id == id) {
                        val dur = max(80L, c.endMs - c.startMs)
                        c.copy(
                            startMs = clampedStart,
                            endMs = clampedStart + dur,
                            manual = true,
                            autoKey = null
                        )
                    } else c
                }.sortedBy { it.startMs }
                snapshot.copy(sfxClips = next)
            }
            TrackType.GRAPHICS -> {
                val next = snapshot.motionClips.map { c ->
                    if (c.id == id) {
                        val dur = max(300L, c.endMs - c.startMs)
                        c.copy(startMs = clampedStart, endMs = clampedStart + dur)
                    } else c
                }.sortedBy { it.startMs }
                snapshot.copy(motionClips = next)
            }
        }
    }

    fun splitAtPlayhead(
        snapshot: TimelineSnapshot,
        selection: TimelineSelection?,
        playheadMs: Long
    ): Pair<TimelineSnapshot, TimelineSelection?> {
        if (selection == null) return snapshot to null
        val t = playheadMs
        return when (selection.track) {
            TrackType.VIDEO -> {
                val clip = snapshot.videoClips.find { it.id == selection.id } ?: return snapshot to selection
                if (t <= clip.startMs + 80L || t >= clip.endMs - 80L) return snapshot to selection
                val left = clip.copy(endMs = t, manualTiming = true)
                val rightId = nextClipId("vid")
                val right = clip.copy(id = rightId, startMs = t, manualTiming = true)
                val next = snapshot.videoClips.flatMap { if (it.id == clip.id) listOf(left, right) else listOf(it) }
                snapshot.copy(videoClips = next, hasManualVideoTiming = true) to TimelineSelection(TrackType.VIDEO, rightId)
            }
            TrackType.SUBTITLES -> {
                val cue = snapshot.cues.find { it.id == selection.id } ?: return snapshot to selection
                if (t <= cue.startMs + 100L || t >= cue.endMs - 100L) return snapshot to selection
                val words = cue.text.trim().split(Regex("""\s+""")).filter { it.isNotEmpty() }
                val ratio = ((t - cue.startMs).toFloat() / max(1L, cue.endMs - cue.startMs).toFloat()).coerceIn(0.15f, 0.85f)
                val splitIdx = (words.size * ratio).toInt().coerceIn(1, max(1, words.size - 1))
                val leftText = if (words.size > 1) words.take(splitIdx).joinToString(" ") else cue.text
                val rightText = if (words.size > 1) words.drop(splitIdx).joinToString(" ") else cue.text
                val left = cue.copy(endMs = t, text = leftText)
                val rightId = nextClipId("cue")
                val right = cue.copy(id = rightId, startMs = t, text = rightText)
                val next = snapshot.cues.flatMap { if (it.id == cue.id) listOf(left, right) else listOf(it) }
                snapshot.copy(cues = next) to TimelineSelection(TrackType.SUBTITLES, rightId)
            }
            TrackType.VOICE -> {
                val clip = snapshot.voiceClips.find { it.id == selection.id } ?: return snapshot to selection
                if (t <= clip.startMs + 80L || t >= clip.endMs - 80L) return snapshot to selection
                val left = clip.copy(endMs = t, manualTiming = true)
                val rightId = nextClipId("voc")
                val right = clip.copy(
                    id = rightId,
                    startMs = t,
                    offsetMs = clip.offsetMs + (t - clip.startMs),
                    manualTiming = true
                )
                val next = snapshot.voiceClips.flatMap { if (it.id == clip.id) listOf(left, right) else listOf(it) }
                snapshot.copy(voiceClips = next) to TimelineSelection(TrackType.VOICE, rightId)
            }
            TrackType.MUSIC -> {
                val clip = snapshot.musicClips.find { it.id == selection.id } ?: return snapshot to selection
                if (t <= clip.startMs + 80L || t >= clip.endMs - 80L) return snapshot to selection
                val left = clip.copy(endMs = t, manualTiming = true)
                val rightId = nextClipId("mus")
                val right = clip.copy(
                    id = rightId,
                    startMs = t,
                    offsetMs = clip.offsetMs + (t - clip.startMs),
                    manualTiming = true
                )
                val next = snapshot.musicClips.flatMap { if (it.id == clip.id) listOf(left, right) else listOf(it) }
                snapshot.copy(musicClips = next) to TimelineSelection(TrackType.MUSIC, rightId)
            }
            TrackType.SFX -> {
                val clip = snapshot.sfxClips.find { it.id == selection.id } ?: return snapshot to selection
                if (t <= clip.startMs + 60L || t >= clip.endMs - 60L) return snapshot to selection
                val left = clip.copy(endMs = t, manual = true, autoKey = null)
                val rightId = nextClipId("sfx")
                val right = clip.copy(id = rightId, startMs = t, manual = true, autoKey = null)
                val next = snapshot.sfxClips.flatMap { if (it.id == clip.id) listOf(left, right) else listOf(it) }
                snapshot.copy(sfxClips = next) to TimelineSelection(TrackType.SFX, rightId)
            }
            TrackType.GRAPHICS -> {
                val clip = snapshot.motionClips.find { it.id == selection.id } ?: return snapshot to selection
                if (t <= clip.startMs + 150L || t >= clip.endMs - 150L) return snapshot to selection
                val left = clip.copy(endMs = t)
                val rightId = nextClipId("gfx")
                val right = clip.copy(id = rightId, startMs = t)
                val next = snapshot.motionClips.flatMap { if (it.id == clip.id) listOf(left, right) else listOf(it) }
                snapshot.copy(motionClips = next) to TimelineSelection(TrackType.GRAPHICS, rightId)
            }
        }
    }

    fun duplicateSelection(
        snapshot: TimelineSnapshot,
        selection: TimelineSelection?
    ): Pair<TimelineSnapshot, TimelineSelection?> {
        if (selection == null) return snapshot to null
        return when (selection.track) {
            TrackType.VIDEO -> {
                val c = snapshot.videoClips.find { it.id == selection.id } ?: return snapshot to selection
                val dur = max(200L, c.endMs - c.startMs)
                val nid = nextClipId("vid")
                val copy = c.copy(id = nid, startMs = c.endMs, endMs = c.endMs + dur, manualTiming = true)
                snapshot.copy(
                    videoClips = (snapshot.videoClips + copy).sortedBy { it.startMs },
                    hasManualVideoTiming = true
                ) to TimelineSelection(TrackType.VIDEO, nid)
            }
            TrackType.SUBTITLES -> {
                val c = snapshot.cues.find { it.id == selection.id } ?: return snapshot to selection
                val dur = max(200L, c.endMs - c.startMs)
                val nid = nextClipId("cue")
                val copy = c.copy(id = nid, startMs = c.endMs, endMs = c.endMs + dur)
                snapshot.copy(
                    cues = (snapshot.cues + copy).sortedBy { it.startMs }
                ) to TimelineSelection(TrackType.SUBTITLES, nid)
            }
            TrackType.VOICE -> {
                val c = snapshot.voiceClips.find { it.id == selection.id } ?: return snapshot to selection
                val dur = max(200L, c.endMs - c.startMs)
                val nid = nextClipId("voc")
                val copy = c.copy(id = nid, startMs = c.endMs, endMs = c.endMs + dur, manualTiming = true)
                snapshot.copy(
                    voiceClips = (snapshot.voiceClips + copy).sortedBy { it.startMs }
                ) to TimelineSelection(TrackType.VOICE, nid)
            }
            TrackType.MUSIC -> {
                val c = snapshot.musicClips.find { it.id == selection.id } ?: return snapshot to selection
                val dur = max(200L, c.endMs - c.startMs)
                val nid = nextClipId("mus")
                val copy = c.copy(id = nid, startMs = c.endMs, endMs = c.endMs + dur, manualTiming = true)
                snapshot.copy(
                    musicClips = (snapshot.musicClips + copy).sortedBy { it.startMs }
                ) to TimelineSelection(TrackType.MUSIC, nid)
            }
            TrackType.SFX -> {
                val c = snapshot.sfxClips.find { it.id == selection.id } ?: return snapshot to selection
                val dur = max(150L, c.endMs - c.startMs)
                val nid = nextClipId("sfx")
                val copy = c.copy(
                    id = nid,
                    startMs = c.endMs,
                    endMs = c.endMs + dur,
                    manual = true,
                    autoKey = null
                )
                snapshot.copy(
                    sfxClips = (snapshot.sfxClips + copy).sortedBy { it.startMs }
                ) to TimelineSelection(TrackType.SFX, nid)
            }
            TrackType.GRAPHICS -> {
                val c = snapshot.motionClips.find { it.id == selection.id } ?: return snapshot to selection
                val dur = max(400L, c.endMs - c.startMs)
                val nid = nextClipId("gfx")
                val copy = c.copy(id = nid, startMs = c.endMs, endMs = c.endMs + dur)
                snapshot.copy(
                    motionClips = (snapshot.motionClips + copy).sortedBy { it.startMs }
                ) to TimelineSelection(TrackType.GRAPHICS, nid)
            }
        }
    }

    fun deleteSelection(
        snapshot: TimelineSnapshot,
        selection: TimelineSelection?
    ): TimelineSnapshot {
        if (selection == null) return snapshot
        return when (selection.track) {
            TrackType.VIDEO -> snapshot.copy(
                videoClips = snapshot.videoClips.filterNot { it.id == selection.id },
                hasManualVideoTiming = true
            )
            TrackType.SUBTITLES -> snapshot.copy(
                cues = snapshot.cues.filterNot { it.id == selection.id }
            )
            TrackType.VOICE -> snapshot.copy(
                voiceClips = snapshot.voiceClips.filterNot { it.id == selection.id }
            )
            TrackType.MUSIC -> snapshot.copy(
                musicClips = snapshot.musicClips.filterNot { it.id == selection.id }
            )
            TrackType.SFX -> {
                val target = snapshot.sfxClips.find { it.id == selection.id }
                val suppressed = if (target?.autoKey != null) {
                    (snapshot.suppressedAutoSfxKeys + target.autoKey).distinct()
                } else snapshot.suppressedAutoSfxKeys
                snapshot.copy(
                    sfxClips = snapshot.sfxClips.filterNot { it.id == selection.id },
                    suppressedAutoSfxKeys = suppressed
                )
            }
            TrackType.GRAPHICS -> snapshot.copy(
                motionClips = snapshot.motionClips.filterNot { it.id == selection.id }
            )
        }
    }

    fun createSampleProject(): Triple<List<ImageAsset>, List<Cue>, List<VideoClip>> {
        val imgs = listOf(
            ImageAsset(
                id = "sample_img_1",
                name = "Sample 1.png",
                prompt = 1,
                cue = 1,
                conf = 1f,
                reason = "Sample slide",
                by = "manual",
                sampleIndex = 0
            ),
            ImageAsset(
                id = "sample_img_2",
                name = "Sample 2.png",
                prompt = 2,
                cue = 2,
                conf = 1f,
                reason = "Sample slide",
                by = "manual",
                sampleIndex = 1
            ),
            ImageAsset(
                id = "sample_img_3",
                name = "Sample 3.png",
                prompt = 3,
                cue = 3,
                conf = 1f,
                reason = "Sample slide",
                by = "manual",
                sampleIndex = 2
            )
        )
        val cues = listOf(
            Cue(id = "sample_cue_1", startMs = 0L, endMs = 3000L, text = "Drop your folder to see your own story here."),
            Cue(id = "sample_cue_2", startMs = 3000L, endMs = 6000L, text = "Pick a style or drag clips on the timeline."),
            Cue(id = "sample_cue_3", startMs = 6000L, endMs = 9000L, text = "Then press Export to create your documentary.")
        )
        val clips = listOf(
            VideoClip(id = "sample_vid_1", imgId = "sample_img_1", startMs = 0L, endMs = 3000L, `in` = "cross", out = "cross"),
            VideoClip(id = "sample_vid_2", imgId = "sample_img_2", startMs = 3000L, endMs = 6000L, `in` = "cross", out = "cross"),
            VideoClip(id = "sample_vid_3", imgId = "sample_img_3", startMs = 6000L, endMs = 9000L, `in` = "cross", out = "cross")
        )
        return Triple(imgs, cues, clips)
    }

    fun createDefaultMotionClip(
        kind: String,
        startMs: Long,
        endMs: Long,
        preset: String = "default"
    ): MotionGraphicClip {
        val safeEnd = max(startMs + 800L, endMs)
        return when (kind) {
            "stickman" -> {
                if (preset == "losingMoney") {
                    MotionGraphicClip(
                        id = nextClipId("gfx"),
                        kind = "stickman",
                        label = "Worried Businessman (Losing Money)",
                        startMs = startMs,
                        endMs = safeEnd,
                        stickman = StickmanSceneConfig(
                            background = "darkSlate",
                            cameraMove = "zoomIn",
                            characters = listOf(
                                StickmanCharacter(
                                    id = nextClipId("char"),
                                    pose = "holdingWallet",
                                    expression = "worried",
                                    x = 0.40f,
                                    y = 0.68f,
                                    scale = 1.05f,
                                    facing = "right",
                                    color = "#FFFFFF",
                                    hasTie = true,
                                    speechText = "Oh no..."
                                )
                            ),
                            props = listOf(
                                StickmanProp(id = nextClipId("prop"), type = "wallet", x = 0.54f, y = 0.56f, scale = 1f),
                                StickmanProp(id = nextClipId("prop"), type = "dollarFly", x = 0.62f, y = 0.42f, scale = 1.05f),
                                StickmanProp(id = nextClipId("prop"), type = "chartDown", x = 0.78f, y = 0.46f, scale = 1f)
                            )
                        )
                    )
                } else {
                    MotionGraphicClip(
                        id = nextClipId("gfx"),
                        kind = "stickman",
                        label = "Presenter Stickman",
                        startMs = startMs,
                        endMs = safeEnd,
                        stickman = StickmanSceneConfig(
                            background = "transparent",
                            cameraMove = "none",
                            characters = listOf(
                                StickmanCharacter(
                                    id = nextClipId("char"),
                                    pose = "presenting",
                                    expression = "happy",
                                    x = 0.34f,
                                    y = 0.70f,
                                    scale = 1.0f,
                                    facing = "right",
                                    color = "#FFFFFF",
                                    hasTie = true
                                )
                            ),
                            props = listOf(
                                StickmanProp(id = nextClipId("prop"), type = "lightbulb", x = 0.65f, y = 0.38f, scale = 1.1f)
                            )
                        )
                    )
                }
            }
            "chart" -> MotionGraphicClip(
                id = nextClipId("gfx"),
                kind = "chart",
                label = "Animated Bar Chart",
                startMs = startMs,
                endMs = safeEnd,
                unverified = true,
                chart = ChartGraphicConfig()
            )
            "counter" -> MotionGraphicClip(
                id = nextClipId("gfx"),
                kind = "counter",
                label = "Animated Number Counter",
                startMs = startMs,
                endMs = safeEnd,
                unverified = true,
                counter = CounterGraphicConfig()
            )
            "mapRoute" -> MotionGraphicClip(
                id = nextClipId("gfx"),
                kind = "mapRoute",
                label = "Schematic Route Map",
                startMs = startMs,
                endMs = safeEnd,
                unverified = true,
                mapRoute = MapRouteGraphicConfig()
            )
            "timelineBar" -> MotionGraphicClip(
                id = nextClipId("gfx"),
                kind = "timelineBar",
                label = "Milestone Timeline",
                startMs = startMs,
                endMs = safeEnd,
                unverified = true,
                timelineBar = TimelineBarGraphicConfig()
            )
            "lowerThird" -> MotionGraphicClip(
                id = nextClipId("gfx"),
                kind = "lowerThird",
                label = "Lower Third Title",
                startMs = startMs,
                endMs = safeEnd,
                lowerThird = LowerThirdGraphicConfig()
            )
            "chapterTitle" -> MotionGraphicClip(
                id = nextClipId("gfx"),
                kind = "chapterTitle",
                label = "Chapter Title Card",
                startMs = startMs,
                endMs = safeEnd,
                chapterTitle = ChapterTitleGraphicConfig()
            )
            else -> MotionGraphicClip(
                id = nextClipId("gfx"),
                kind = "arrowLabel",
                label = "Callout Arrow & Label",
                startMs = startMs,
                endMs = safeEnd,
                arrowLabel = ArrowLabelGraphicConfig()
            )
        }
    }
}
