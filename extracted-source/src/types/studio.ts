export type TransitionId =
  | 'cross'
  | 'fade'
  | 'dissolveWarm'
  | 'wipeLeft'
  | 'wipeRight'
  | 'wipeUp'
  | 'iris'
  | 'zoomIn'
  | 'zoomOut'
  | 'left'
  | 'right'
  | 'up'
  | 'blur'
  | 'none';

export type TransitionChoice = TransitionId | 'mix';
export type ZoomMotion =
  | 'alt'
  | 'in'
  | 'out'
  | 'panLeft'
  | 'panRight'
  | 'panUp'
  | 'panDown'
  | 'kenBurns'
  | 'pushIn'
  | 'pullBack'
  | 'shake'
  | 'none';
export type ClipCameraMode = ZoomMotion | 'custom';
export type TimingMode = 'spread' | 'line';
export type MatchSource = '' | 'ai' | 'number' | 'you';
export type ExportFps = 24 | 25 | 30 | 60;

export type TrackKind = 'video' | 'voice' | 'music' | 'sfx' | 'subtitles' | 'graphics';

export interface CameraKeyframe {
  id: string;
  /** Normalized position within the clip (0 = start, 1 = end) */
  t: number;
  /** Zoom scale multiplier (1.0 = fit, 1.35 = 35% zoomed in) */
  zoom: number;
  /** Focus anchor X in normalized frame coordinates (0 = left, 0.5 = center, 1 = right) */
  x: number;
  /** Focus anchor Y in normalized frame coordinates (0 = top, 0.5 = center, 1 = bottom) */
  y: number;
}

export interface ImageAdjustments {
  cropX: number; // -0.5 .. 0.5
  cropY: number; // -0.5 .. 0.5
  scale: number; // 0.5 .. 2.5
  rotationDeg: number; // -180 .. 180
  opacity: number; // 0 .. 1
  brightness: number; // 50 .. 150 (%)
  contrast: number; // 50 .. 150 (%)
  saturation: number; // 0 .. 200 (%)
  temperature: number; // -50 .. 50
  sharpness: number; // 0 .. 100
  blur: number; // 0 .. 20 (px)
  vignette: number; // 0 .. 100 (%)
}

export interface Cue {
  id: string;
  startMs: number;
  endMs: number;
  text: string;
}

export interface ParsedPrompt {
  n: number;
  text: string;
}

export interface ImageAsset {
  id: string;
  bm: ImageBitmap;
  name: string;
  file: Blob;
  thumb: string;
  prompt: number | null;
  cue: number | null;
  conf: number | null;
  reason: string;
  by: MatchSource;
}

export interface AudioAsset {
  id: string;
  name: string;
  file: Blob;
  buf: AudioBuffer;
  durationMs: number;
  peaks: number[];
}

export interface VideoClip {
  id: string;
  imgId: string;
  startMs: number;
  endMs: number;
  in: TransitionId;
  out: TransitionId;
  manualIn?: boolean;
  manualOut?: boolean;
  manualTiming?: boolean;
  cameraMode?: ClipCameraMode;
  cameraKeyframes?: CameraKeyframe[];
  cameraShake?: number;
  cameraReason?: string;
  manualCamera?: boolean;
  adjustments?: ImageAdjustments;
}

export interface VolumeKeyframe {
  id: string;
  /** Normalized position within clip (0 = start, 1 = end) */
  t: number;
  /** Gain multiplier (0 = silent, 1 = 100%, 1.8 = 180%) */
  volume: number;
}

export interface AudioClip {
  id: string;
  assetId: string;
  name: string;
  startMs: number;
  endMs: number;
  offsetMs: number;
  volume: number;
  fadeInMs?: number;
  fadeOutMs?: number;
  normalize?: boolean;
  volumeKeyframes?: VolumeKeyframe[];
  manualTiming?: boolean;
}

export interface SfxClip {
  id: string;
  sfxName: string;
  startMs: number;
  endMs: number;
  volume: number;
  fadeInMs?: number;
  fadeOutMs?: number;
  playbackRate?: number;
  loop?: boolean;
  volumeKeyframes?: VolumeKeyframe[];
  autoKey?: string;
  manual?: boolean;
}

export interface SfxMetadata {
  sourceKind: 'builtin' | 'upload' | 'freesound';
  license: string;
  author: string;
  sourceUrl?: string;
  attribution: string;
  freesoundId?: number;
}

export interface AudioDuckingSettings {
  enabled: boolean;
  /** Target music gain multiplier during narration (e.g. 0.14 = 14%, recommended 10–18%) */
  duringNarration: number;
  /** Target music gain multiplier during narration pauses (e.g. 0.32 = 32%, recommended 25–40%) */
  inPauses: number;
  /** Transition down time into speech in ms */
  attackMs: number;
  /** Transition up time into pauses in ms */
  releaseMs: number;
  /** Voiceover detection threshold in dBFS (e.g. -36) */
  thresholdDb: number;
}

export type SubtitlePosition = 'bottom' | 'middle' | 'top';
export type SubtitleAnimation = 'none' | 'fade' | 'pop' | 'slideUp';
export type SubtitleWordHighlight = 'none' | 'highlight' | 'karaoke';

export interface SubtitleStyle {
  fontFamily: string;
  /** Font size in reference 720p pixels (scales cleanly to 1080p/4K/portrait) */
  fontSize: number;
  fontWeight: '600' | '700' | '800';
  color: string;
  highlightColor: string;
  outlineColor: string;
  outlineWidth: number;
  shadowColor: string;
  shadowBlur: number;
  shadowOffsetY: number;
  backgroundColor: string;
  backgroundOpacity: number;
  backgroundRadius: number;
  position: SubtitlePosition;
  marginY: number;
  animation: SubtitleAnimation;
  wordHighlight: SubtitleWordHighlight;
}

export interface AudioHeadroomReport {
  peakLinear: number;
  peakDb: number;
  clipping: boolean;
  clippedRegions: Array<{ startMs: number; endMs: number; peakDb: number }>;
  duckActivePercent: number;
}

export interface FreesoundResult {
  id: number;
  name: string;
  durationSec: number;
  author: string;
  licenseName: string;
  licenseUrl: string;
  pageUrl: string;
  attribution: string;
}

export interface TrackMuteState {
  voice: boolean;
  music: boolean;
  sfx: boolean;
  subtitles: boolean;
  graphics?: boolean;
}

export type StickmanPose =
  | 'idle'
  | 'walk'
  | 'run'
  | 'sit'
  | 'jump'
  | 'point'
  | 'wave'
  | 'present'
  | 'think'
  | 'celebrate'
  | 'worry'
  | 'type';

export type StickmanExpression =
  | 'neutral'
  | 'happy'
  | 'worried'
  | 'surprised'
  | 'determined'
  | 'sad';

export type StickmanPropType =
  | 'wallet'
  | 'money_flying'
  | 'chart_falling'
  | 'chart_rising'
  | 'laptop'
  | 'briefcase'
  | 'megaphone'
  | 'lightbulb'
  | 'clock'
  | 'magnifying_glass'
  | 'contract'
  | 'shield';

export type MotionBackgroundKind =
  | 'transparent'
  | 'whiteboard'
  | 'blueprint'
  | 'slate'
  | 'studio'
  | 'warmPaper'
  | 'office'
  | 'stage';

export type MotionAnimKind = 'none' | 'fade' | 'pop' | 'slideUp' | 'draw';
export type MotionCameraMove = 'none' | 'zoomIn' | 'zoomOut' | 'panLeft' | 'panRight';

export interface StickmanCharacter {
  id: string;
  label?: string;
  pose: StickmanPose;
  expression: StickmanExpression;
  /** Normalized frame X (0..1) */
  x: number;
  /** Normalized frame Y (0..1) */
  y: number;
  scale: number;
  facing: 'left' | 'right';
  color: string;
  strokeWidth?: number;
  hasTie?: boolean;
  hasHat?: boolean;
  speechText?: string;
}

export interface StickmanPropItem {
  id: string;
  type: StickmanPropType;
  x: number;
  y: number;
  scale: number;
  label?: string;
}

export interface StickmanSceneConfig {
  background: MotionBackgroundKind;
  cameraMove: MotionCameraMove;
  characters: StickmanCharacter[];
  props: StickmanPropItem[];
  sceneLabel?: string;
}

export interface MotionChartConfig {
  variant: 'bar' | 'line';
  heading: string;
  unit: string;
  accentColor: string;
  background: MotionBackgroundKind;
  items: Array<{ label: string; value: number }>;
}

export interface MotionCounterConfig {
  heading: string;
  startValue: number;
  endValue: number;
  prefix: string;
  suffix: string;
  decimals: number;
  subtext: string;
  accentColor: string;
  background: MotionBackgroundKind;
}

export interface MotionMapRouteConfig {
  heading: string;
  note: string;
  accentColor: string;
  background: MotionBackgroundKind;
  waypoints: Array<{ x: number; y: number; label: string }>;
}

export interface MotionTimelineBarConfig {
  heading: string;
  accentColor: string;
  background: MotionBackgroundKind;
  events: Array<{ dateLabel: string; label: string }>;
}

export interface MotionLowerThirdConfig {
  headline: string;
  subheadline: string;
  accentColor: string;
  align: 'left' | 'right';
}

export interface MotionChapterTitleConfig {
  kicker: string;
  heading: string;
  subtitle: string;
  accentColor: string;
  background: MotionBackgroundKind;
}

export interface MotionArrowLabelConfig {
  label: string;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  color: string;
  strokeWidth: number;
}

export type MotionGraphicKind =
  | 'stickman'
  | 'chart'
  | 'counter'
  | 'mapRoute'
  | 'timelineBar'
  | 'lowerThird'
  | 'chapterTitle'
  | 'arrowLabel';

export interface MotionGraphicClip {
  id: string;
  kind: MotionGraphicKind;
  title: string;
  startMs: number;
  endMs: number;
  opacity: number;
  enterAnim: MotionAnimKind;
  exitAnim: MotionAnimKind;
  unverified?: boolean;
  unverifiedReason?: string;
  stickman?: StickmanSceneConfig;
  chart?: MotionChartConfig;
  counter?: MotionCounterConfig;
  mapRoute?: MotionMapRouteConfig;
  timelineBar?: MotionTimelineBarConfig;
  lowerThird?: MotionLowerThirdConfig;
  chapterTitle?: MotionChapterTitleConfig;
  arrowLabel?: MotionArrowLabelConfig;
}

export interface ProjectStyle {
  motion: ZoomMotion;
  allIn: TransitionChoice;
  allOut: TransitionChoice;
  allSfx: string;
  vol: number;
  mode: TimingMode;
  shape: string;
  fps: ExportFps;
  showSubs: boolean;
  fill: boolean;
  ducking?: AudioDuckingSettings;
  subtitleStyle?: SubtitleStyle;
}

export interface TimelineSelection {
  track: TrackKind;
  id: string;
}

export interface TimelineSnapshot {
  videoClips: VideoClip[];
  voiceClips: AudioClip[];
  musicClips: AudioClip[];
  sfxClips: SfxClip[];
  cues: Cue[];
  motionClips?: MotionGraphicClip[];
  suppressedAutoSfxKeys: string[];
  hasManualVideoTiming: boolean;
  mutes: TrackMuteState;
}

export interface TimelineClip {
  id: string;
  tMs: number;
  endMs: number;
  img: ImageAsset;
  in: TransitionId;
  out: TransitionId;
  sfx: string;
  cameraMode?: ClipCameraMode;
  cameraKeyframes?: CameraKeyframe[];
  cameraShake?: number;
  adjustments?: ImageAdjustments;
}

export interface PlanEntry {
  tMs: number;
  imgId: string;
}

export interface AudioChoice {
  name: string;
  file: Blob;
  buf: AudioBuffer;
}

export interface SrtChoice {
  name: string;
  cues: Cue[];
}

export interface TextChoice {
  name: string;
  text: string;
}

export interface ImportReportData {
  picsCount: number;
  auds: AudioChoice[];
  srts: SrtChoice[];
  texts: TextChoice[];
  notes: string[];
  selectedAudioIdx: number;
  selectedMusicIdx: number;
  selectedSrtIdx: number;
  selectedTextIdx: number;
}

export interface Mp4InspectionReport {
  sizeBytes: number;
  formatDurationMs: number;
  video: {
    codec: string;
    profile: string;
    width: number;
    height: number;
    fpsStr: string;
    fps: number;
    frameCount: number;
    startTimeMs: number;
    durationMs: number;
    bitrateKbps: number;
  };
  audio: {
    codec: string;
    sampleRate: number;
    channels: number;
    startTimeMs: number;
    durationMs: number;
    bitrateKbps: number;
  } | null;
  avStartOffsetMs: number;
  avDurationDiffMs: number;
  syncStatus: 'exact' | 'warning';
}

export interface ExportResult {
  blob: Blob;
  name: string;
  ext: string;
  encoderUsed: 'webcodecs' | 'ffmpeg';
  fps: ExportFps;
  width: number;
  height: number;
  masterClockMs: number;
  expectedVideoMs: number;
  frameCount: number;
  frameRoundingDiffMs: number;
  audioPeakDb?: number;
  audioClipping?: boolean;
  inspection: Mp4InspectionReport | null;
  inspectionError?: string;
}

export interface AiBatchState {
  running: boolean;
  phase: 'idle' | 'images' | 'prompts' | 'done' | 'stopped' | 'error';
  processedImages: number;
  totalImages: number;
  currentBatch: number;
  totalBatches: number;
  message: string;
  isError: boolean;
}
