export type ColorTheme =
  | 'classic-green'
  | 'starry-blue'
  | 'tech-purple'
  | 'warm-sand'
  | 'sakura-pink'
  | 'graphite'
  | 'rainbow-candy'
  | 'aurora'
  | 'cosmic-black'
  | 'dubai-gold';
export type FeedbackColorScheme = 'standard' | 'colorblind-blue-orange';
export type DisplayMode = 'light' | 'dark' | 'system';
export type ResolvedDisplayMode = Exclude<DisplayMode, 'system'>;

export const DEFAULT_COLOR_THEME: ColorTheme = 'classic-green';
export const DEFAULT_FEEDBACK_COLOR_SCHEME: FeedbackColorScheme = 'standard';
export const DEFAULT_DISPLAY_MODE: DisplayMode = 'light';

export interface AppearanceSettings {
  colorTheme: ColorTheme;
  feedbackColorScheme: FeedbackColorScheme;
  displayMode: DisplayMode;
}

export const DISPLAY_MODE_OPTIONS: Array<{ value: DisplayMode; label: string }> = [
  { value: 'light', label: '淺色' },
  { value: 'dark', label: '深色' },
  { value: 'system', label: '跟隨系統' },
];

export const COLOR_THEME_OPTIONS: Array<{
  value: ColorTheme;
  label: string;
  swatches: string[];
}> = [
  { value: 'classic-green', label: '\u7d93\u5178\u7da0', swatches: ['#1c6758', '#155347', '#eef3f1', '#f5f7fa'] },
  { value: 'starry-blue', label: '\u661f\u591c\u85cd', swatches: ['#1f4e79', '#173b5c', '#eaf3fb', '#f4f8fb'] },
  { value: 'tech-purple', label: '\u79d1\u6280\u7d2b', swatches: ['#5b4b8a', '#43356a', '#f1ecfb', '#f7f5fb'] },
  { value: 'warm-sand', label: '\u6696\u6c99\u91d1', swatches: ['#8a6f3d', '#6f562d', '#f7efd9', '#fbf7ef'] },
  { value: 'sakura-pink', label: '\u6afb\u82b1\u7c89', swatches: ['#a85c73', '#85475c', '#f8e9ef', '#fbf6f8'] },
  { value: 'graphite', label: '\u77f3\u58a8\u7070', swatches: ['#3f4852', '#2f3740', '#edf0f2', '#f6f7f8'] },
  {
    value: 'rainbow-candy',
    label: '\u5f69\u8679\u7cd6',
    swatches: ['#FF5A67', '#FFAE42', '#43C978', '#55A7FF'],
  },
  { value: 'aurora', label: '\u5317\u6975\u5149', swatches: ['#43D6C6', '#42B9E8', '#5D9CFA', '#9B7BF5'] },
  { value: 'cosmic-black', label: '宇宙黑', swatches: ['#000000', '#1C1C1E', '#8E8E93', '#D1D5DB'] },
  { value: 'dubai-gold', label: '杜拜金', swatches: ['#000000', '#1C1B18', '#B49250', '#E7CE94'] },
];

export const FEEDBACK_COLOR_SCHEME_OPTIONS: Array<{
  value: FeedbackColorScheme;
  label: string;
  swatches: string[];
}> = [
  { value: 'standard', label: '\u6a19\u6e96\u7d05\u7da0', swatches: ['#2f855a', '#f0fff4', '#c53030', '#fff5f5'] },
  { value: 'colorblind-blue-orange', label: '\u8272\u5f31\u53cb\u5584\u85cd\u6a58', swatches: ['#2563a6', '#eff6ff', '#c05621', '#fff7ed'] },
];

const COLOR_THEME_VALUES = new Set<ColorTheme>(COLOR_THEME_OPTIONS.map((option) => option.value));
const FEEDBACK_COLOR_SCHEME_VALUES = new Set<FeedbackColorScheme>(FEEDBACK_COLOR_SCHEME_OPTIONS.map((option) => option.value));

export function normalizeColorTheme(value: unknown): ColorTheme {
  return typeof value === 'string' && COLOR_THEME_VALUES.has(value as ColorTheme) ? (value as ColorTheme) : DEFAULT_COLOR_THEME;
}

export function normalizeFeedbackColorScheme(value: unknown): FeedbackColorScheme {
  return typeof value === 'string' && FEEDBACK_COLOR_SCHEME_VALUES.has(value as FeedbackColorScheme)
    ? (value as FeedbackColorScheme)
    : DEFAULT_FEEDBACK_COLOR_SCHEME;
}

export function normalizeAppearanceSettings(value: Partial<AppearanceSettings> | undefined): AppearanceSettings {
  return {
    colorTheme: normalizeColorTheme(value?.colorTheme),
    feedbackColorScheme: normalizeFeedbackColorScheme(value?.feedbackColorScheme),
    displayMode: normalizeDisplayMode(value?.displayMode),
  };
}

export function normalizeDisplayMode(value: unknown): DisplayMode {
  return value === 'dark' || value === 'system' || value === 'light' ? value : DEFAULT_DISPLAY_MODE;
}

function getSystemColorScheme(): MediaQueryList | undefined {
  try {
    return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)')
      : undefined;
  } catch {
    return undefined;
  }
}

export function resolveDisplayMode(mode: DisplayMode, prefersDark = getSystemColorScheme()?.matches ?? false): ResolvedDisplayMode {
  return mode === 'system' ? (prefersDark ? 'dark' : 'light') : mode;
}

let currentDisplayMode: DisplayMode = DEFAULT_DISPLAY_MODE;
let stopSystemListener: (() => void) | undefined;

function applyResolvedDisplayMode(prefersDark?: boolean): void {
  if (typeof document === 'undefined') return;
  const resolvedMode = resolveDisplayMode(currentDisplayMode, prefersDark);
  document.documentElement.dataset.jlsMode = resolvedMode;
  // This only changes browser chrome; the manifest and service worker stay intact.
  const pureBlackTheme = ['cosmic-black', 'dubai-gold'].includes(document.documentElement.dataset.jlsTheme ?? '');
  document.querySelector?.('meta[name="theme-color"]')?.setAttribute('content', resolvedMode === 'dark' ? (pureBlackTheme ? '#000000' : '#1b1f27') : '#1c6758');
}

export function applyAppearanceSettings(settings: Partial<AppearanceSettings> | undefined): void {
  if (typeof document === 'undefined') {
    return;
  }

  const normalizedSettings = normalizeAppearanceSettings(settings);
  currentDisplayMode = normalizedSettings.displayMode;
  document.documentElement.dataset.jlsTheme = normalizedSettings.colorTheme;
  document.documentElement.dataset.jlsFeedback = normalizedSettings.feedbackColorScheme;
  applyResolvedDisplayMode();
}

/** One app-wide listener follows the active preview, without saving or remounting React. */
export function initializeAppearanceSettings(settings: Partial<AppearanceSettings> | undefined): () => void {
  stopSystemListener?.();
  stopSystemListener = undefined;
  applyAppearanceSettings(settings);
  const query = getSystemColorScheme();
  if (!query) return () => undefined;

  const onChange = (event: MediaQueryListEvent) => {
    if (currentDisplayMode === 'system') applyResolvedDisplayMode(event.matches);
  };
  let detach: () => void;
  if (typeof query.addEventListener === 'function') {
    query.addEventListener('change', onChange);
    detach = () => query.removeEventListener('change', onChange);
  } else if (typeof query.addListener === 'function') {
    query.addListener(onChange);
    detach = () => query.removeListener(onChange);
  } else {
    return () => undefined;
  }
  stopSystemListener = detach;
  return () => {
    // An old HMR/StrictMode cleanup must not detach a newer subscription.
    if (stopSystemListener === detach) {
      detach();
      stopSystemListener = undefined;
    }
  };
}
