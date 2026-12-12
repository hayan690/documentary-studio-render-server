package com.example.docstudio.model

import kotlinx.serialization.Serializable

enum class TransitionId(val id: String, val label: String) {
    CROSS("cross", "Crossfade"),
    FADE("fade", "Fade to black"),
    DISSOLVE_WARM("dissolveWarm", "Warm dissolve"),
    WIPE_LEFT("wipeLeft", "Wipe left"),
    WIPE_RIGHT("wipeRight", "Wipe right"),
    WIPE_UP("wipeUp", "Wipe up"),
    IRIS("iris", "Iris reveal"),
    ZOOM_IN("zoomIn", "Zoom transition in"),
    ZOOM_OUT("zoomOut", "Zoom transition out"),
    LEFT("left", "Slide left"),
    RIGHT("right", "Slide right"),
    UP("up", "Slide up"),
    BLUR("blur", "Blur dissolve"),
    NONE("none", "Hard cut");

    companion object {
        fun fromId(id: String?): TransitionId = entries.find { it.id == id } ?: CROSS
    }
}

enum class ZoomMotion(val id: String, val label: String) {
    ALT("alt", "Gentle in/out alternate"),
    IN("in", "Slow zoom in"),
    OUT("out", "Slow zoom out"),
    PAN_LEFT("panLeft", "Pan left"),
    PAN_RIGHT("panRight", "Pan right"),
    PAN_UP("panUp", "Pan up"),
    PAN_DOWN("panDown", "Pan down"),
    KEN_BURNS("kenBurns", "Classic Ken Burns"),
    PUSH_IN("pushIn", "Dramatic push in"),
    PULL_BACK("pullBack", "Pull back reveal"),
    SHAKE("shake", "Handheld subtle shake"),
    NONE("none", "Static (no motion)");

    companion object {
        fun fromId(id: String?): ZoomMotion = entries.find { it.id == id } ?: ALT
    }
}

@Serializable
data class CameraKeyframe(
    val id: String,
    val t: Float, // 0..1 within clip
    val zoom: Float, // 0.8..2.5
    val x: Float, // 0..1
    val y: Float // 0..1
)

@Serializable
data class ImageAdjustments(
    val cropX: Float = 0f,
    val cropY: Float = 0f,
    val scale: Float = 1f,
    val rotationDeg: Float = 0f,
    val opacity: Float = 1f,
    val brightness: Float = 100f,
    val contrast: Float = 100f,
    val saturation: Float = 100f,
    val temperature: Float = 0f,
    val sharpness: Float = 0f,
    val blur: Float = 0f,
    val vignette: Float = 0f
) {
    fun hasCustom(): Boolean =
        cropX != 0f || cropY != 0f || scale != 1f || rotationDeg != 0f || opacity != 1f ||
            brightness != 100f || contrast != 100f || saturation != 100f ||
            temperature != 0f || sharpness != 0f || blur != 0f || vignette != 0f
}

@Serializable
data class VolumeKeyframe(
    val id: String,
    val t: Float, // 0..1
    val volume: Float // 0..1.8
)

enum class MatchMethod { NONE, NUMBER, AI, MANUAL }

@Serializable
data class ImageAsset(
    val id: String,
    val name: String,
    val filePath: String = "",
    val thumbPath: String = "",
    val sha256: String = "",
    val width: Int = 1920,
    val height: Int = 1080,
    val prompt: Int? = null,
    val cue: Int? = null,
    val conf: Float? = null,
    val reason: String = "Unmatched",
    val by: String = "none", // none | number | ai | manual
    val sampleIndex: Int? = null // non-null for built-in sample cards
)

@Serializable
data class AudioAsset(
    val id: String,
    val name: String,
    val filePath: String = "",
    val sha256: String = "",
    val durationMs: Long = 0L,
    val sampleRate: Int = 44100,
    val builtInMusicId: String? = null,
    val peaks: List<Float> = emptyList()
)

@Serializable
data class VideoClip(
    val id: String,
    val imgId: String,
    val startMs: Long,
    val endMs: Long,
    val `in`: String = "cross",
    val out: String = "cross",
    val manualIn: Boolean = false,
    val manualOut: Boolean = false,
    val manualTiming: Boolean = false,
    val cameraMode: String? = null, // null = project default, "custom", or ZoomMotion.id
    val cameraKeyframes: List<CameraKeyframe>? = null,
    val cameraShake: Float = 0f,
    val cameraReason: String? = null,
    val manualCamera: Boolean = false,
    val adjustments: ImageAdjustments? = null
)

@Serializable
data class AudioClip(
    val id: String,
    val name: String,
    val startMs: Long,
    val endMs: Long,
    val offsetMs: Long = 0L,
    val volume: Float = 1f,
    val fadeInMs: Long = 0L,
    val fadeOutMs: Long = 0L,
    val normalize: Boolean = false,
    val volumeKeyframes: List<VolumeKeyframe>? = null,
    val manualTiming: Boolean = false
)

@Serializable
data class SfxClip(
    val id: String,
    val sfxName: String,
    val startMs: Long,
    val endMs: Long,
    val volume: Float = 0.3f,
    val fadeInMs: Long = 0L,
    val fadeOutMs: Long = 0L,
    val playbackRate: Float = 1f,
    val loop: Boolean = false,
    val volumeKeyframes: List<VolumeKeyframe>? = null,
    val autoKey: String? = null,
    val manual: Boolean = false
)

@Serializable
data class Cue(
    val id: String,
    val startMs: Long,
    val endMs: Long,
    val text: String
)

enum class MotionGraphicKind(val id: String, val label: String) {
    STICKMAN("stickman", "Stickman Scene"),
    CHART("chart", "Animated Chart"),
    COUNTER("counter", "Animated Counter"),
    MAP_ROUTE("mapRoute", "Schematic Route Map"),
    TIMELINE_BAR("timelineBar", "Milestone Timeline"),
    LOWER_THIRD("lowerThird", "Lower Third Title"),
    CHAPTER_TITLE("chapterTitle", "Chapter Title Card"),
    ARROW_LABEL("arrowLabel", "Callout Arrow & Label");

    companion object {
        fun fromId(id: String): MotionGraphicKind = entries.find { it.id == id } ?: STICKMAN
    }
}

enum class StickmanPose(val id: String, val label: String) {
    WORRIED("worried", "Worried / Slumped"),
    STRESSED("stressed", "Stressed / Hands on head"),
    POINTING("pointing", "Pointing"),
    PRESENTING("presenting", "Presenting"),
    CELEBRATING("celebrating", "Celebrating / Arms up"),
    WALKING("walking", "Walking"),
    RUNNING("running", "Running"),
    SITTING("sitting", "Sitting at desk"),
    HOLDING_WALLET("holdingWallet", "Holding empty wallet"),
    SHRUG("shrug", "Shrugging / Confused"),
    TYPING("typing", "Typing on laptop"),
    STANDING("standing", "Standing neutral");

    companion object {
        fun fromId(id: String): StickmanPose = entries.find { it.id == id } ?: STANDING
    }
}

enum class StickmanExpression(val id: String, val label: String) {
    NEUTRAL("neutral", "Neutral"),
    WORRIED("worried", "Worried"),
    HAPPY("happy", "Happy"),
    SHOCKED("shocked", "Shocked"),
    THINKING("thinking", "Thinking"),
    ANGRY("angry", "Frustrated");

    companion object {
        fun fromId(id: String): StickmanExpression = entries.find { it.id == id } ?: NEUTRAL
    }
}

enum class StickmanPropType(val id: String, val label: String) {
    WALLET("wallet", "Empty Wallet"),
    DOLLAR_FLY("dollarFly", "Flying Dollar Bills"),
    COIN_STACK("coinStack", "Coin Stack"),
    CHART_UP("chartUp", "Rising Chart"),
    CHART_DOWN("chartDown", "Falling Chart"),
    LIGHTBULB("lightbulb", "Idea Lightbulb"),
    LAPTOP("laptop", "Laptop / Screen"),
    CLOCK("clock", "Clock / Urgency"),
    BRIEFCASE("briefcase", "Briefcase"),
    MEGAPHONE("megaphone", "Megaphone"),
    QUESTION_MARK("questionMark", "Question Marks"),
    WARNING_SIGN("warningSign", "Warning Triangle");

    companion object {
        fun fromId(id: String): StickmanPropType = entries.find { it.id == id } ?: LIGHTBULB
    }
}

enum class MotionBackgroundKind(val id: String, val label: String) {
    TRANSPARENT("transparent", "Transparent Overlay"),
    DARK_SLATE("darkSlate", "Dark Documentary Slate"),
    BLUEPRINT_GRID("blueprintGrid", "Blueprint Grid"),
    WARM_PAPER("warmPaper", "Warm Paper Texture"),
    MIDNIGHT_GRADIENT("midnightGradient", "Midnight Gradient"),
    CHALKBOARD("chalkboard", "Chalkboard");

    companion object {
        fun fromId(id: String): MotionBackgroundKind = entries.find { it.id == id } ?: TRANSPARENT
    }
}

enum class MotionAnimKind(val id: String, val label: String) {
    FADE("fade", "Fade"),
    POP("pop", "Pop scale"),
    SLIDE_UP("slideUp", "Slide up"),
    DRAW("draw", "Draw / Reveal"),
    NONE("none", "Instant");

    companion object {
        fun fromId(id: String): MotionAnimKind = entries.find { it.id == id } ?: FADE
    }
}

@Serializable
data class StickmanCharacter(
    val id: String,
    val pose: String = "standing",
    val expression: String = "neutral",
    val x: Float = 0.5f,
    val y: Float = 0.66f,
    val scale: Float = 1f,
    val facing: String = "right",
    val color: String = "#FFFFFF",
    val hasTie: Boolean = false,
    val hasHat: Boolean = false,
    val speechText: String = ""
)

@Serializable
data class StickmanProp(
    val id: String,
    val type: String = "lightbulb",
    val x: Float = 0.68f,
    val y: Float = 0.42f,
    val scale: Float = 1f
)

@Serializable
data class StickmanSceneConfig(
    val background: String = "darkSlate",
    val cameraMove: String = "none",
    val characters: List<StickmanCharacter> = emptyList(),
    val props: List<StickmanProp> = emptyList()
)

@Serializable
data class ChartDataItem(
    val label: String,
    val value: Float
)

@Serializable
data class ChartGraphicConfig(
    val variant: String = "bar", // bar | line
    val heading: String = "Annual Metric Comparison",
    val unit: String = "%",
    val background: String = "darkSlate",
    val accentColor: String = "#FFB224",
    val items: List<ChartDataItem> = listOf(
        ChartDataItem("Year 1", 28f),
        ChartDataItem("Year 2", 46f),
        ChartDataItem("Year 3", 74f),
        ChartDataItem("Year 4", 92f)
    )
)

@Serializable
data class CounterGraphicConfig(
    val heading: String = "Estimated Impact",
    val startValue: Float = 0f,
    val endValue: Float = 1250f,
    val prefix: String = "$",
    val suffix: String = "M",
    val decimals: Int = 0,
    val subtext: String = "Source: Confirm figures before publishing",
    val background: String = "darkSlate",
    val accentColor: String = "#FFB224"
)

@Serializable
data class MapRouteWaypoint(
    val x: Float,
    val y: Float,
    val label: String
)

@Serializable
data class MapRouteGraphicConfig(
    val heading: String = "Route Schematic (Unverified Sketch)",
    val background: String = "blueprintGrid",
    val accentColor: String = "#FFB224",
    val note: String = "Schematic diagram only — verify geography",
    val waypoints: List<MapRouteWaypoint> = listOf(
        MapRouteWaypoint(0.20f, 0.66f, "Origin"),
        MapRouteWaypoint(0.50f, 0.38f, "Transit Hub"),
        MapRouteWaypoint(0.80f, 0.56f, "Destination")
    )
)

@Serializable
data class TimelineEventItem(
    val dateLabel: String,
    val label: String
)

@Serializable
data class TimelineBarGraphicConfig(
    val heading: String = "Key Milestones",
    val background: String = "darkSlate",
    val accentColor: String = "#FFB224",
    val events: List<TimelineEventItem> = listOf(
        TimelineEventItem("Phase 1", "Early Signals"),
        TimelineEventItem("Phase 2", "Rapid Growth"),
        TimelineEventItem("Phase 3", "Turning Point")
    )
)

@Serializable
data class LowerThirdGraphicConfig(
    val headline: String = "Dr. Jordan Hayes",
    val subheadline: String = "Economic Historian",
    val accentColor: String = "#FFB224",
    val align: String = "left"
)

@Serializable
data class ChapterTitleGraphicConfig(
    val kicker: String = "CHAPTER 01",
    val heading: String = "The Hidden Cost",
    val subtitle: String = "How a quiet shift reshaped the market",
    val background: String = "midnightGradient",
    val accentColor: String = "#FFB224"
)

@Serializable
data class ArrowLabelGraphicConfig(
    val fromX: Float = 0.28f,
    val fromY: Float = 0.30f,
    val toX: Float = 0.58f,
    val toY: Float = 0.58f,
    val label: String = "Key detail",
    val color: String = "#FFB224",
    val strokeWidth: Float = 5f
)

@Serializable
data class MotionGraphicClip(
    val id: String,
    val kind: String, // MotionGraphicKind.id
    val label: String,
    val startMs: Long,
    val endMs: Long,
    val enterAnim: String = "fade",
    val exitAnim: String = "fade",
    val opacity: Float = 1f,
    val unverified: Boolean = false,
    val stickman: StickmanSceneConfig? = null,
    val chart: ChartGraphicConfig? = null,
    val counter: CounterGraphicConfig? = null,
    val mapRoute: MapRouteGraphicConfig? = null,
    val timelineBar: TimelineBarGraphicConfig? = null,
    val lowerThird: LowerThirdGraphicConfig? = null,
    val chapterTitle: ChapterTitleGraphicConfig? = null,
    val arrowLabel: ArrowLabelGraphicConfig? = null
)

@Serializable
data class TrackMuteState(
    val voice: Boolean = false,
    val music: Boolean = false,
    val sfx: Boolean = false,
    val subtitles: Boolean = false,
    val graphics: Boolean = false
)

@Serializable
data class TimelineSnapshot(
    val videoClips: List<VideoClip> = emptyList(),
    val voiceClips: List<AudioClip> = emptyList(),
    val musicClips: List<AudioClip> = emptyList(),
    val sfxClips: List<SfxClip> = emptyList(),
    val cues: List<Cue> = emptyList(),
    val motionClips: List<MotionGraphicClip> = emptyList(),
    val suppressedAutoSfxKeys: List<String> = emptyList(),
    val hasManualVideoTiming: Boolean = false,
    val mutes: TrackMuteState = TrackMuteState()
)

@Serializable
data class SubtitleStyle(
    val fontFamily: String = "Plus Jakarta Sans",
    val fontWeight: Int = 700,
    val fontSizePct: Float = 4.6f,
    val textColor: String = "#FFFFFF",
    val outlineColor: String = "#000000",
    val outlineWidth: Float = 5f,
    val shadowBlur: Float = 8f,
    val boxEnabled: Boolean = true,
    val boxColor: String = "#000000",
    val boxOpacity: Float = 0.65f,
    val boxRadius: Float = 8f,
    val position: String = "bottom", // top | middle | bottom
    val animation: String = "fade", // none | fade | pop | slideUp
    val wordHighlightMode: String = "none", // none | highlight | karaoke
    val highlightColor: String = "#FFB224"
)

@Serializable
data class AudioDuckingSettings(
    val enabled: Boolean = true,
    val duringNarration: Float = 0.25f,
    val inPauses: Float = 0.72f,
    val attackMs: Long = 180L,
    val releaseMs: Long = 450L,
    val thresholdDb: Float = -34f
)

@Serializable
data class ProjectStyle(
    val allIn: String = "cross",
    val allOut: String = "cross",
    val allSfx: String = "Soft click",
    val vol: Float = 0.3f,
    val mode: String = "spread", // spread | line
    val motion: String = "alt",
    val size: String = "1280x720",
    val fps: Int = 30,
    val fill: Boolean = true,
    val subs: Boolean = true,
    val subtitleStyle: SubtitleStyle = SubtitleStyle(),
    val ducking: AudioDuckingSettings = AudioDuckingSettings()
)

@Serializable
data class SfxMetadata(
    val source: String = "builtin", // builtin | upload | freesound
    val title: String = "",
    val author: String = "",
    val license: String = "",
    val url: String = "",
    val note: String = ""
)

@Serializable
data class AudioHeadroomReport(
    val estimatedPeakLinear: Float = 0f,
    val estimatedPeakDb: Float = -60f,
    val isClippingRisk: Boolean = false,
    val recommendedVoiceScale: Float = 1f,
    val recommendedMusicScale: Float = 1f,
    val recommendedSfxScale: Float = 1f,
    val summary: String = "Mix headroom looks clean."
)

enum class TrackType { VIDEO, SUBTITLES, VOICE, MUSIC, SFX, GRAPHICS }

data class TimelineSelection(
    val track: TrackType,
    val id: String
)

data class PromptItem(
    val n: Int,
    val text: String
)

data class ImportReportData(
    val picsCount: Int,
    val audNames: List<String>,
    val srtNames: List<String>,
    val textNames: List<String>,
    val selectedAudioIdx: Int,
    val selectedMusicIdx: Int,
    val selectedSrtIdx: Int,
    val selectedTextIdx: Int,
    val notes: List<String>
)

@Serializable
data class CloudJobSummary(
    val id: String,
    val status: String = "queued", // queued | rendering | done | failed | cancelled
    val progress: Int = 0,
    val message: String = "",
    val projectTitle: String = "Documentary",
    val width: Int = 1280,
    val height: Int = 720,
    val fps: Int = 30,
    val durationMs: Long = 0L,
    val size: Long = 0L,
    val createdAt: Long = 0L,
    val completedAt: Long = 0L,
    val etaSeconds: Int? = null
)

data class CloudState(
    val serverUrl: String = "https://documentary-studio-render-server-production.up.railway.app",
    val authToken: String = "",
    val activeJobId: String = "",
    val jobStatus: String = "", // "", "uploading", "queued", "rendering", "done", "failed"
    val progress: Int = 0,
    val message: String = "",
    val etaSeconds: Int? = null,
    val downloadReady: Boolean = false,
    val localDownloadedPath: String? = null,
    val error: String = "",
    val history: List<CloudJobSummary> = emptyList(),
    val checkingHealth: Boolean = false,
    val healthOk: Boolean? = null,
    val healthMessage: String = ""
)

data class VideoSizeOption(val value: String, val label: String)

val AVAILABLE_VIDEO_SIZES = listOf(
    VideoSizeOption("1280x720", "HD 720p (16:9)"),
    VideoSizeOption("1920x1080", "Full HD 1080p (16:9)"),
    VideoSizeOption("2560x1440", "QHD 1440p (16:9)"),
    VideoSizeOption("3840x2160", "4K UHD (16:9)"),
    VideoSizeOption("1080x1920", "Vertical 9:16 (Reels/Shorts)"),
    VideoSizeOption("1080x1080", "Square 1:1")
)
