import { afterEach, describe, expect, it, vi } from 'vitest';
import {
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
