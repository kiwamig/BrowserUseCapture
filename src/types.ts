export type TelopPosition = 'bottom' | 'top';

export type TitleCorner = 'top-right' | 'top-left' | 'bottom-right' | 'bottom-left';

export interface OccupiedRect {
  x: number;
  y: number;
  width: number;
  height: number;
  /** Higher weight means stronger avoidance (e.g. target interactive element = 5, header/button = 2, text = 1) */
  weight?: number;
}

export interface SafeLayoutPlan {
  telopPosition: TelopPosition;
  titleCorner: TitleCorner;
  telopOverlapScore: number;
  titleOverlapScore: number;
}

export type BuiltinThemeName = 'modern' | 'youtube' | 'minimal' | 'dark';

export interface TelopTheme {
  name: string;
  description: string;
  position: TelopPosition;
  fontFamily: string;
  fontSizePx: number;
  subtextFontSizePx: number;
  textColor: string;
  subtextColor: string;
  textStroke?: string;
  backgroundColor: string;
  border: string;
  borderRadiusPx: number;
  boxShadow: string;
  backdropFilter?: string;
  badgeBgColor: string;
  badgeTextColor: string;
  highlightColor: string;
  padding: string;
  maxWidthPercent: number;
  marginEdgePx: number;
}

export type StepActionType =
  | 'goto'
  | 'click'
  | 'type'
  | 'press'
  | 'scroll'
  | 'hover'
  | 'wait'
  | 'telop';

export interface ScenarioStep {
  action: StepActionType;
  /** Target CSS/Playwright selector (e.g. "button:has-text('Post')", "#email") */
  selector?: string;
  /** URL for goto */
  url?: string;
  /** Text to type (for 'type') or text fallback for clicking */
  text?: string;
  /** Key name for 'press' (e.g. "Enter", "Tab") */
  key?: string;
  /** Scroll delta X */
  deltaX?: number;
  /** Scroll delta Y */
  deltaY?: number;
  /** Wait duration in milliseconds (for 'wait' or 'telop') */
  ms?: number;
  /** Typing delay per character in ms (default: 45) */
  delayMs?: number;
  /** Clear existing input before typing (default: true) */
  clear?: boolean;
  /** Optional explanation telop text shown during this step (omit for raw capture mode) */
  telop?: string;
  /** Optional small badge label (default: "STEP N") */
  badge?: string;
  /** Optional secondary caption line */
  subtext?: string;
  /** Pause before performing the action in ms (default: 400) */
  pauseBeforeMs?: number;
  /** Pause after performing the action so viewers can read the telop (default: 1400) */
  pauseAfterMs?: number;
  /** Highlight target element with animated box & cursor (default: true) */
  highlight?: boolean;
}

export interface ViewportSize {
  width: number;
  height: number;
}

export interface Scenario {
  title: string;
  description?: string;
  /** Output & browser language (default: "ja", e.g. "ja", "en", "English", "한국어", etc.) */
  language?: string;
  viewport?: ViewportSize;
  theme?: string;
  /** Show live telop overlay inside the browser while recording (default: false; telops are composited via FFmpeg) */
  liveTelop?: boolean;
  /** Connect to an existing Chrome instance via CDP (e.g. "http://127.0.0.1:9222") */
  cdpUrl?: string;
  /** Run browser headlessly (default: false so user can watch) */
  headless?: boolean;
  /** Automatically reject cookie consent banners on page load (default: true) */
  autoRejectCookies?: boolean;
  /** Output directory (default: "./output") */
  outputDir?: string;
  /** Output MP4 filename without directory (optional) */
  outputFile?: string;
  steps: ScenarioStep[];
}

export interface TimelineEntry {
  index: number;
  badge: string;
  telop: string;
  subtext?: string;
  action: StepActionType;
  startSec: number;
  endSec: number;
  clickPoint?: { x: number; y: number };
  /** Captured bounding boxes of visible page UI elements for post-capture safe overlay placement */
  occupiedRects?: OccupiedRect[];
}

export interface TimelineData {
  version: '1.0';
  title: string;
  description?: string;
  language?: string;
  viewport: ViewportSize;
  theme: string;
  liveTelop: boolean;
  durationSec: number;
  createdAt: string;
  entries: TimelineEntry[];
}

export interface RecordingSessionResult {
  sessionDir: string;
  rawVideoPath: string;
  timelinePath: string;
  timeline: TimelineData;
}

export interface TtsOptions {
  enabled: boolean;
  provider?: 'irodori-local' | 'irodori-api';
  /** Local path to Irodori-TTS repository (default: env IRODORI_TTS_DIR or ./.local/Irodori-TTS) */
  irodoriDir?: string;
  /** Hugging Face checkpoint id (default: Aratako/Irodori-TTS-v5-Small) */
  checkpoint?: string;
  /** Voice description caption (e.g. "明るく聞き取りやすい日本語の女性ナレーター") */
  voiceCaption?: string;
  /** Speaking style caption (e.g. "丁寧で分かりやすい解説口調") */
  styleCaption?: string;
  /** Optional reference WAV path for voice cloning */
  refWav?: string;
  /** Target narration language (default: "ja") */
  language?: string;
  /** Random seed for reproducible voice generation (default: 42) */
  seed?: number;
  /** Lock speaker identity across all steps by reusing the first generated anchor audio as ref_wav (default: true) */
  lockSpeaker?: boolean;
  /** Keep idle CUDA weights in system RAM (recommended for 8GB VRAM GPUs) */
  lowVram?: boolean;
  /** OpenAI-compatible Irodori-TTS-Server endpoint (for provider 'irodori-api') */
  apiBaseUrl?: string;
}

export interface RenderOptions {
  timelinePath: string;
  rawVideoPath?: string;
  outputPath?: string;
  theme?: string;
  /** Keep title/telop overlay even if liveTelop was recorded */
  forceOverlay?: boolean;
  /** Composite explanation telop overlays onto the output MP4 (default: true; set false for raw Browser Use capture) */
  includeTelop?: boolean;
  /** Automatically analyze all recorded steps to place title & telop UI in a fixed non-overlapping safe zone (default: true) */
  autoAvoidUi?: boolean;
  /** Video CRF quality (lower = higher quality, default: 20) */
  crf?: number;
  /** FPS for output video (default: 30) */
  fps?: number;
  /** Optional TTS narration settings (e.g. Irodori-TTS) */
  tts?: TtsOptions;
}

export interface InteractiveElementInfo {
  index: number;
  tag: string;
  role: string;
  text: string;
  placeholder?: string;
  ariaLabel?: string;
  selector: string;
  box: { x: number; y: number; width: number; height: number };
}

export interface PageSnapshot {
  url: string;
  title: string;
  elements: InteractiveElementInfo[];
  screenshotPath?: string;
}
