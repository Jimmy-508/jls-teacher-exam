import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  COLOR_THEME_OPTIONS,
  DISPLAY_MODE_OPTIONS,
  FEEDBACK_COLOR_SCHEME_OPTIONS,
  DEFAULT_COLOR_THEME,
  DEFAULT_FEEDBACK_COLOR_SCHEME,
  DEFAULT_DISPLAY_MODE,
  applyAppearanceSettings,
  initializeAppearanceSettings,
  normalizeAppearanceSettings,
  normalizeDisplayMode,
  resolveDisplayMode,
  normalizeColorTheme,
  normalizeFeedbackColorScheme,
} from './appearanceService';

describe('appearanceService', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('uses the default classic green theme and standard feedback scheme', () => {
    expect(normalizeAppearanceSettings(undefined)).toEqual({
      colorTheme: DEFAULT_COLOR_THEME,
      feedbackColorScheme: DEFAULT_FEEDBACK_COLOR_SCHEME,
      displayMode: DEFAULT_DISPLAY_MODE,
    });
  });

  it('preserves the original order and appends the two neutral/metallic palettes', () => {
    expect(COLOR_THEME_OPTIONS.map(option => option.value)).toEqual([
      'classic-green', 'starry-blue', 'tech-purple', 'warm-sand', 'sakura-pink', 'graphite', 'rainbow-candy', 'aurora', 'cosmic-black', 'dubai-gold',
    ]);
    expect(COLOR_THEME_OPTIONS.slice(-2).map(option => option.swatches)).toEqual([
      ['#000000', '#1C1C1E', '#8E8E93', '#D1D5DB'], ['#000000', '#1C1B18', '#B49250', '#E7CE94'],
    ]);
    expect(COLOR_THEME_OPTIONS.length * DISPLAY_MODE_OPTIONS.length * FEEDBACK_COLOR_SCHEME_OPTIONS.length).toBe(60);
    for (const theme of COLOR_THEME_OPTIONS) for (const mode of DISPLAY_MODE_OPTIONS) for (const feedback of FEEDBACK_COLOR_SCHEME_OPTIONS) {
      const settings = { colorTheme: theme.value, displayMode: mode.value, feedbackColorScheme: feedback.value };
      expect(normalizeAppearanceSettings(settings)).toEqual(settings);
    }
  });

  it('keeps valid theme and feedback choices', () => {
    expect(normalizeColorTheme('starry-blue')).toBe('starry-blue');
    expect(normalizeColorTheme('rainbow-candy')).toBe('rainbow-candy');
    expect(normalizeColorTheme('aurora')).toBe('aurora');
    expect(normalizeFeedbackColorScheme('colorblind-blue-orange')).toBe('colorblind-blue-orange');
  });

  it('falls back safely for legacy or invalid values', () => {
    expect(normalizeColorTheme('unknown')).toBe(DEFAULT_COLOR_THEME);
    expect(normalizeFeedbackColorScheme('unknown')).toBe(DEFAULT_FEEDBACK_COLOR_SCHEME);
    expect(normalizeAppearanceSettings({})).toEqual({
      colorTheme: DEFAULT_COLOR_THEME,
      feedbackColorScheme: DEFAULT_FEEDBACK_COLOR_SCHEME,
      displayMode: DEFAULT_DISPLAY_MODE,
    });
  });

  it('applies normalized appearance settings to the document element', () => {
    const dataset: Record<string, string> = {};
    vi.stubGlobal('document', { documentElement: { dataset } });

    applyAppearanceSettings({ colorTheme: 'rainbow-candy', feedbackColorScheme: 'colorblind-blue-orange' });

    expect(dataset.jlsTheme).toBe('rainbow-candy');
    expect(dataset.jlsFeedback).toBe('colorblind-blue-orange');
    expect(dataset.jlsMode).toBe('light');
  });

  it('applies the aurora theme to the document element', () => {
    const dataset: Record<string, string> = {};
    vi.stubGlobal('document', { documentElement: { dataset } });

    applyAppearanceSettings({ colorTheme: 'aurora', feedbackColorScheme: 'standard' });

    expect(dataset.jlsTheme).toBe('aurora');
    expect(dataset.jlsFeedback).toBe('standard');
  });
});

describe('display mode lifecycle', () => {
  let dispose: (() => void) | undefined;
  afterEach(() => {
    dispose?.();
    dispose = undefined;
    vi.unstubAllGlobals();
  });

  function mockSystem(initialDark = false, legacy = false) {
    const listeners = new Set<(event: MediaQueryListEvent) => void>();
    const query = {
      matches: initialDark,
      addEventListener: legacy ? undefined : vi.fn((_type: string, listener: (event: MediaQueryListEvent) => void) => listeners.add(listener)),
      removeEventListener: legacy ? undefined : vi.fn((_type: string, listener: (event: MediaQueryListEvent) => void) => listeners.delete(listener)),
      addListener: vi.fn((listener: (event: MediaQueryListEvent) => void) => listeners.add(listener)),
      removeListener: vi.fn((listener: (event: MediaQueryListEvent) => void) => listeners.delete(listener)),
    };
    const dataset: Record<string, string> = {};
    const setAttribute = vi.fn();
    vi.stubGlobal('document', { documentElement: { dataset }, querySelector: () => ({ setAttribute }) });
    vi.stubGlobal('window', { matchMedia: vi.fn(() => query) });
    return { dataset, listeners, query, setAttribute, change(dark: boolean) {
      query.matches = dark;
      listeners.forEach((listener) => listener({ matches: dark } as MediaQueryListEvent));
    } };
  }

  it.each([undefined, null, '', 'invalid', 1, {}, true])('defaults invalid or legacy mode %s to light', (value) => {
    expect(normalizeDisplayMode(value)).toBe('light');
  });

  it.each(['light', 'dark', 'system'] as const)('keeps the %s preference and resolves it independently', (mode) => {
    expect(normalizeDisplayMode(mode)).toBe(mode);
    expect(resolveDisplayMode(mode, true)).toBe(mode === 'system' ? 'dark' : mode);
    expect(resolveDisplayMode(mode, false)).toBe(mode === 'system' ? 'light' : mode);
  });

  it('follows the active system preview without touching storage or other appearance dimensions', () => {
    const system = mockSystem();
    dispose = initializeAppearanceSettings({ colorTheme: 'aurora', feedbackColorScheme: 'colorblind-blue-orange', displayMode: 'system' });
    expect(system.dataset).toEqual({ jlsTheme: 'aurora', jlsFeedback: 'colorblind-blue-orange', jlsMode: 'light' });
    system.change(true);
    expect(system.dataset).toEqual({ jlsTheme: 'aurora', jlsFeedback: 'colorblind-blue-orange', jlsMode: 'dark' });
    expect(system.setAttribute).toHaveBeenLastCalledWith('content', '#1b1f27');
    system.change(false);
    expect(system.dataset.jlsMode).toBe('light');
    expect(system.setAttribute).toHaveBeenLastCalledWith('content', '#1c6758');
  });

  it.each(['cosmic-black', 'dubai-gold'] as const)('uses a black browser theme only in resolved dark %s', (colorTheme) => {
    const system = mockSystem();
    dispose = initializeAppearanceSettings({ colorTheme, displayMode: 'system', feedbackColorScheme: 'colorblind-blue-orange' });
    expect(system.dataset).toEqual({ jlsTheme: colorTheme, jlsMode: 'light', jlsFeedback: 'colorblind-blue-orange' });
    expect(system.setAttribute).toHaveBeenLastCalledWith('content', '#1c6758');
    system.change(true);
    expect(system.dataset.jlsMode).toBe('dark');
    expect(system.dataset.jlsTheme).toBe(colorTheme);
    expect(system.setAttribute).toHaveBeenLastCalledWith('content', '#000000');
    applyAppearanceSettings({ colorTheme: 'aurora', displayMode: 'dark' });
    expect(system.setAttribute).toHaveBeenLastCalledWith('content', '#1b1f27');
    applyAppearanceSettings({ colorTheme, displayMode: 'light' });
    system.change(true);
    expect(system.dataset.jlsMode).toBe('light');
  });

  it('keeps manual mode fixed, then follows an unsaved system preview and restores saved mode', () => {
    const system = mockSystem();
    dispose = initializeAppearanceSettings({ displayMode: 'dark' });
    system.change(false);
    expect(system.dataset.jlsMode).toBe('dark');
    applyAppearanceSettings({ displayMode: 'system' });
    expect(system.dataset.jlsMode).toBe('light');
    system.change(true);
    expect(system.dataset.jlsMode).toBe('dark');
    applyAppearanceSettings({ displayMode: 'light' });
    system.change(true);
    expect(system.dataset.jlsMode).toBe('light');
  });

  it('has one subscription and does not let an old cleanup detach a newer listener', () => {
    const system = mockSystem();
    const oldCleanup = initializeAppearanceSettings({ displayMode: 'system' });
    dispose = initializeAppearanceSettings({ displayMode: 'system' });
    expect(system.listeners.size).toBe(1);
    oldCleanup();
    expect(system.listeners.size).toBe(1);
    dispose();
    expect(system.listeners.size).toBe(0);
  });

  it('cleans up the legacy matchMedia listener', () => {
    const system = mockSystem(false, true);
    dispose = initializeAppearanceSettings({ displayMode: 'system' });
    system.change(true);
    expect(system.dataset.jlsMode).toBe('dark');
    dispose();
    expect(system.query.removeListener).toHaveBeenCalledTimes(1);
    expect(system.listeners.size).toBe(0);
  });

  it.each(['missing', 'throwing', 'no-events'])('falls back safely when matchMedia is %s', (kind) => {
    const system = mockSystem();
    vi.stubGlobal('window', kind === 'missing' ? {} : {
      matchMedia: () => { if (kind === 'throwing') throw new Error('unsupported'); return { matches: false }; },
    });
    dispose = initializeAppearanceSettings({ displayMode: 'system' });
    expect(system.dataset.jlsMode).toBe('light');
    expect(() => dispose?.()).not.toThrow();
  });
});
