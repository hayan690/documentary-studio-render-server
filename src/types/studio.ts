export type TransitionType =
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

export interface TransitionOption {
  id: TransitionType;
  label: string;
}

export const TRANSITION_OPTIONS: TransitionOption[] = [
  { id: 'cross', label: 'Crossfade' },
  { id: 'fade', label: 'Fade to black' },
  { id: 'dissolveWarm', label: 'Warm dissolve' },
  { id: 'wipeLeft', label: 'Wipe left' },
  { id: 'wipeRight', label: 'Wipe right' },
  { id: 'wipeUp', label: 'Wipe up' },
  { id: 'iris', label: 'Iris reveal' },
  { id: 'zoomIn', label: 'Zoom transition in' },
  { id: 'zoomOut', label: 'Zoom transition out' },
  { id: 'left', label: 'Slide left' },
  { id: 'right', label: 'Slide right' },
  { id: 'up', label: 'Slide up' },
  { id: 'blur', label: 'Blur dissolve' },
  { id: 'none', label: 'Hard cut' },
];

export type ZoomMotionType =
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

export interface ZoomMotionOption {
  id: ZoomMotionType;
  label: string;
}

export const ZOOM_MOTION_OPTIONS: ZoomMotionOption[] = [
  { id: 'alt', label: 'Gentle in/out alternate' },
  { id: 'in', label: 'Slow zoom in' },
  { id: 'out', label: 'Slow zoom out' },
  { id: 'panLeft', label: 'Pan left' },
  { id: 'panRight', label: 'Pan right' },
  { id: 'panUp', label: 'Pan up' },
  { id: 'panDown', label: 'Pan down' },
  { id: 'kenBurns', label: 'Classic Ken Burns' },
  { id: 'pushIn', label: 'Dramatic push in' },
  { id: 'pullBack', label: 'Pull back reveal' },
  { id: 'shake', label: 'Handheld subtle shake' },
  { id: 'none', label: 'Static (no motion)' },
];

export interface CameraKeyframe {
  id: string;
  t: number; // 0..1
  zoom: number; // 0.8..2.5
  x: number; // 0..1
  y: number; // 0..1
}

export interface ImageAdjustments {
  cropX: number;
  cropY: number;
  scale: number;
  rotationDeg: number;
  opacity: number;
  brightness: number;
  contrast: number;
  saturation: number;
  temperature: number;
  sharpness: number;
  blur: number;
  vignette: number;
}

export interface VolumeKeyframe {
  id: string;
  t: number; // 0..1
  volume: number; // 0..1.8
}

export type MatchMethod = 'none' | 'number' | 'ai' | 'manual';

export interface ImageAsset {
  id: string;
  name: string;
  dataUrl?: string;
  objectUrl?: string;
  filePath?: string;
  thumbPath?: string;
  sha256?: string;
  width: number;
  height: number;
  prompt?: number | null;
  cue?: number | null;
  conf?: number | null;
  reason?: string;
  by?: string;
  sampleIndex?: number | null;
  file?: File;
}

export interface AudioAsset {
  id: string;
  name: string;
  dataUrl?: string;
  filePath?: string;
  sha256?: string;
  durationMs: number;
  sampleRate: number;
  builtInMusicId?: string | null;
  peaks: number[];
  file?: File;
  audioBuffer?: AudioBuffer;
}

export interface VideoClip {
  id: string;
  imgId: string;
  startMs: number;
  endMs: number;
  in: string;
  out: string;
  manualIn?: boolean;
  manualOut?: boolean;
  manualTiming?: boolean;
  cameraMode?: string | null;
  cameraKeyframes?: CameraKeyframe[] | null;
  cameraShake?: number;
  cameraReason?: string | null;
  manualCamera?: boolean;
  adjustments?: ImageAdjustments | null;
}

export interface AudioClip {
  id: string;
  name: string;
  startMs: number;
  endMs: number;
  offsetMs: number;
  volume: number;
  fadeInMs: number;
  fadeOutMs: number;
  normalize: boolean;
  volumeKeyframes?: VolumeKeyframe[] | null;
  manualTiming?: boolean;
}

export interface SfxClip {
  id: string;
  sfxName: string;
  startMs: number;
  endMs: number;
  volume: number;
  fadeInMs: number;
  fadeOutMs: number;
  playbackRate: number;
  loop: boolean;
  volumeKeyframes?: VolumeKeyframe[] | null;
  autoKey?: string | null;
  manual?: boolean;
}

export interface Cue {
  id: string;
  startMs: number;
  endMs: number;
  text: string;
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

export interface StickmanCharacter {
  id: string;
  pose: string;
  expression: string;
  x: number;
  y: number;
  scale: number;
  facing: string;
  color: string;
  hasTie: boolean;
  hasHat: boolean;
  speechText: string;
}

export interface StickmanProp {
  id: string;
  type: string;
  x: number;
  y: number;
  scale: number;
}

export interface StickmanSceneConfig {
  background: string;
  cameraMove: string;
  characters: StickmanCharacter[];
  props: StickmanProp[];
}

export interface ChartDataItem {
  label: string;
  value: number;
}

export interface ChartGraphicConfig {
  variant: 'bar' | 'line';
  heading: string;
  unit: string;
  background: string;
  accentColor: string;
  items: ChartDataItem[];
}

export interface CounterGraphicConfig {
  heading: string;
  startValue: number;
  endValue: number;
  prefix: string;
  suffix: string;
  decimals: number;
  subtext: string;
  background: string;
  accentColor: string;
}

export interface MapRouteWaypoint {
  x: number;
  y: number;
  label: string;
}

export interface MapRouteGraphicConfig {
  heading: string;
  background: string;
  accentColor: string;
  note: string;
  waypoints: MapRouteWaypoint[];
}

export interface TimelineEventItem {
  dateLabel: string;
  label: string;
}

export interface TimelineBarGraphicConfig {
  heading: string;
  background: string;
  accentColor: string;
  events: TimelineEventItem[];
}

export interface LowerThirdGraphicConfig {
  headline: string;
  subheadline: string;
  accentColor: string;
  align: 'left' | 'right';
}

export interface ChapterTitleGraphicConfig {
  kicker: string;
  heading: string;
  subtitle: string;
  background: string;
  accentColor: string;
}

export interface ArrowLabelGraphicConfig {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  label: string;
  color: string;
  strokeWidth: number;
}

export interface MotionGraphicClip {
  id: string;
  kind: string;
  label: string;
  startMs: number;
  endMs: number;
  enterAnim: string;
  exitAnim: string;
  opacity: number;
  unverified?: boolean;
  stickman?: StickmanSceneConfig | null;
  chart?: ChartGraphicConfig | null;
  counter?: CounterGraphicConfig | null;
  mapRoute?: MapRouteGraphicConfig | null;
  timelineBar?: TimelineBarGraphicConfig | null;
  lowerThird?: LowerThirdGraphicConfig | null;
  chapterTitle?: ChapterTitleGraphicConfig | null;
  arrowLabel?: ArrowLabelGraphicConfig | null;
}

export interface TrackMuteState {
  voice: boolean;
  music: boolean;
  sfx: boolean;
  subtitles: boolean;
  graphics: boolean;
}

export interface TimelineSnapshot {
  videoClips: VideoClip[];
  voiceClips: AudioClip[];
  musicClips: AudioClip[];
  sfxClips: SfxClip[];
  cues: Cue[];
  motionClips: MotionGraphicClip[];
  suppressedAutoSfxKeys: string[];
  hasManualVideoTiming: boolean;
  mutes: TrackMuteState;
}

export interface SubtitleStyle {
  fontFamily: string;
  fontWeight: number;
  fontSizePct: number;
  textColor: string;
  outlineColor: string;
  outlineWidth: number;
  shadowBlur: number;
  boxEnabled: boolean;
  boxColor: string;
  boxOpacity: number;
  boxRadius: number;
  position: 'top' | 'middle' | 'bottom';
  animation: 'none' | 'fade' | 'pop' | 'slideUp';
  wordHighlightMode: 'none' | 'highlight' | 'karaoke';
  highlightColor: string;
}

export interface AudioDuckingSettings {
  enabled: boolean;
  duringNarration: number;
  inPauses: number;
  attackMs: number;
  releaseMs: number;
  thresholdDb: number;
}

export interface ProjectStyle {
  allIn: string;
  allOut: string;
  allSfx: string;
  vol: number;
  mode: 'spread' | 'line';
  motion: string;
  size: string;
  fps: number;
  fill: boolean;
  subs: boolean;
  subtitleStyle: SubtitleStyle;
  ducking: AudioDuckingSettings;
}

export interface SfxMetadata {
  source: string;
  title: string;
  author: string;
  license: string;
  url: string;
  note: string;
}

export interface AudioHeadroomReport {
  estimatedPeakLinear: number;
  estimatedPeakDb: number;
  isClippingRisk: boolean;
  recommendedVoiceScale: number;
  recommendedMusicScale: number;
  recommendedSfxScale: number;
  summary: string;
}

export type TrackType = 'VIDEO' | 'SUBTITLES' | 'VOICE' | 'MUSIC' | 'SFX' | 'GRAPHICS';

export interface TimelineSelection {
  track: TrackType;
  id: string;
}

export interface PromptItem {
  n: number;
  text: string;
}

export interface ImportReportData {
  picsCount: number;
  audNames: string[];
  srtNames: string[];
  textNames: string[];
  selectedAudioIdx: number;
  selectedMusicIdx: number;
  selectedSrtIdx: number;
  selectedTextIdx: number;
  notes: string[];
}

export interface CloudJobSummary {
  id: string;
  status: string; // queued | rendering | done | failed | cancelled
  progress: number;
  message: string;
  projectTitle: string;
  width: number;
  height: number;
  fps: number;
  durationMs: number;
  size: number;
  createdAt: number;
  completedAt: number;
  etaSeconds?: number | null;
}

export interface CloudState {
  serverUrl: string;
  authToken: string;
  activeJobId: string;
  jobStatus: string;
  progress: number;
  message: string;
  etaSeconds: number | null;
  downloadReady: boolean;
  localDownloadedPath: string | null;
  error: string;
  history: CloudJobSummary[];
  checkingHealth: boolean;
  healthOk: boolean | null;
  healthMessage: string;
}

export interface VideoSizeOption {
  value: string;
  label: string;
}

export const AVAILABLE_VIDEO_SIZES: VideoSizeOption[] = [
  { value: '1280x720', label: 'HD 720p (16:9)' },
  { value: '1920x1080', label: 'Full HD 1080p (16:9)' },
  { value: '2560x1440', label: 'QHD 1440p (16:9)' },
  { value: '3840x2160', label: '4K UHD (16:9)' },
  { value: '1080x1920', label: 'Vertical 9:16 (Reels/Shorts)' },
  { value: '1080x1080', label: 'Square 1:1' },
];

export interface PersistedProjectPayload {
  id: string;
  name: string;
  sample?: boolean;
  promptsText?: string;
  style: ProjectStyle;
  timeline: TimelineSnapshot;
  images: ImageAsset[];
  voice?: AudioAsset | null;
  music?: AudioAsset | null;
  customSfxFiles?: Record<string, string>;
  sfxMetadata?: Record<string, SfxMetadata>;
  updatedAt?: number;
}

export interface BackupEntity {
  id: string;
  projectId: string;
  label: string;
  reason: string; // auto | manual | crash-recovery
  payload: PersistedProjectPayload;
  clipCount: number;
  createdAt: number;
}

export interface LocalExportState {
  running: boolean;
  progress: number;
  message: string;
  outputPath?: string | null;
  blobUrl?: string | null;
  error: string;
}

export type ActiveSheetType =
  | 'MEDIA'
  | 'TRANSITION'
  | 'CAMERA'
  | 'TIMING'
  | 'AUDIO'
  | 'TEXT'
  | 'SOUNDS'
  | 'GRAPHICS'
  | 'STYLE'
  | 'MATCH'
  | 'EXPORT'
  | 'PROJECTS'
  | 'SETTINGS';
