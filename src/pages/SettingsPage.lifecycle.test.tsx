// @vitest-environment jsdom
import { act, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { initializeAppearanceSettings } from '../services/appearanceService';
import { USER_SETTINGS_STORAGE_KEY } from '../services/userSettingsService';
import SettingsPage from './SettingsPage';

vi.mock('../components/PwaInstallCard', () => ({ default: () => null }));
vi.mock('../services/pwaService', () => ({ applyPwaUpdate: vi.fn(), checkForPwaUpdate: vi.fn() }));

describe('SettingsPage appearance preview lifecycle', () => {
  let root: Root;
  let container: HTMLDivElement;
  let dispose: () => void;
  let prefersDark: boolean;
  let listeners: Set<(event: MediaQueryListEvent) => void>;
  const saved = { displayName: 'Jimmy', colorTheme: 'starry-blue', feedbackColorScheme: 'standard', displayMode: 'light' };

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    localStorage.clear();
    localStorage.setItem(USER_SETTINGS_STORAGE_KEY, JSON.stringify(saved));
    prefersDark = false;
    listeners = new Set();
    vi.stubGlobal('matchMedia', () => ({
      get matches() { return prefersDark; },
      addEventListener: (_type: string, listener: (event: MediaQueryListEvent) => void) => listeners.add(listener),
      removeEventListener: (_type: string, listener: (event: MediaQueryListEvent) => void) => listeners.delete(listener),
    }));
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    dispose = initializeAppearanceSettings(saved as Parameters<typeof initializeAppearanceSettings>[0]);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    dispose();
    container.remove();
    vi.unstubAllGlobals();
  });

  async function mount() {
    await act(async () => root.render(<StrictMode><SettingsPage /></StrictMode>));
    await click('.appearance-theme-card__summary');
  }
  async function click(selector: string) {
    const button = container.querySelector<HTMLButtonElement>(selector);
    expect(button, selector).not.toBeNull();
    await act(async () => button!.click());
  }
  async function clickText(text: string) {
    const button = Array.from(container.querySelectorAll('button')).find((item) => item.textContent?.trim() === text);
    expect(button, text).not.toBeUndefined();
    await act(async () => button!.click());
  }
  function stored() { return JSON.parse(localStorage.getItem(USER_SETTINGS_STORAGE_KEY)!); }
  async function leave() { await act(async () => root.render(<div>Another page</div>)); }

  it('renders display mode before ten themes and two feedback choices', async () => {
    await mount();
    const group = container.querySelector('.display-mode-selector')!;
    expect(group.querySelectorAll('button')).toHaveLength(3);
    expect(group.querySelectorAll('svg')).toHaveLength(3);
    expect(group.querySelector('[data-display-mode="light"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(container.querySelectorAll('.appearance-option')).toHaveLength(12);
    const html = container.innerHTML;
    expect(html.indexOf('display-mode-selector')).toBeLessThan(html.indexOf('appearance-color-theme-heading'));
    expect(html.indexOf('appearance-color-theme-heading')).toBeLessThan(html.indexOf('appearance-feedback-heading'));
  });

  it('previews all dimensions and restores saved values on leaving without saving', async () => {
    await mount();
    await click('[data-display-mode="dark"]');
    await click('#appearance-color-theme-heading + div button:nth-child(8)');
    await click('#appearance-feedback-heading + div button:last-child');
    expect(document.documentElement.dataset).toMatchObject({ jlsMode: 'dark', jlsTheme: 'aurora', jlsFeedback: 'colorblind-blue-orange' });
    expect(stored()).toEqual(saved);
    await leave();
    expect(document.documentElement.dataset).toMatchObject({ jlsMode: 'light', jlsTheme: 'starry-blue', jlsFeedback: 'standard' });
  });

  it('persists all three appearance fields only through save and restores them after remounting', async () => {
    await mount();
    await click('[data-display-mode="dark"]');
    await click('#appearance-color-theme-heading + div button:nth-child(8)');
    await clickText('儲存外觀設定');
    expect(stored()).toMatchObject({ displayName: 'Jimmy', displayMode: 'dark', colorTheme: 'aurora' });
    await leave();
    expect(document.documentElement.dataset.jlsMode).toBe('dark');
    await mount();
    expect(container.querySelector('[data-display-mode="dark"]')?.getAttribute('aria-pressed')).toBe('true');
  });

  it('resets drafts and preview, keeps storage until save, and restores the three defaults after saving', async () => {
    localStorage.setItem(USER_SETTINGS_STORAGE_KEY, JSON.stringify({ ...saved, displayMode: 'dark', colorTheme: 'aurora', feedbackColorScheme: 'colorblind-blue-orange' }));
    await mount();
    await clickText('恢復預設外觀');
    expect(document.documentElement.dataset).toMatchObject({ jlsMode: 'light', jlsTheme: 'classic-green', jlsFeedback: 'standard' });
    expect(stored().displayMode).toBe('dark');
    await leave();
    expect(document.documentElement.dataset).toMatchObject({ jlsMode: 'dark', jlsTheme: 'aurora' });
    await mount();
    await clickText('恢復預設外觀');
    await clickText('儲存外觀設定');
    expect(stored()).toMatchObject({ displayMode: 'light', colorTheme: 'classic-green', feedbackColorScheme: 'standard' });
  });

  it('saves display name without saving an unsaved dark preview', async () => {
    await mount();
    await click('[data-display-mode="dark"]');
    const input = container.querySelector<HTMLInputElement>('input[type="text"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'Sophia');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await clickText('儲存顯示名稱');
    expect(stored()).toMatchObject({ ...saved, displayName: 'Sophia' });
    await leave();
    expect(document.documentElement.dataset.jlsMode).toBe('light');
  });

  it('follows system changes in the active preview, then restores the saved manual preference', async () => {
    await mount();
    await click('[data-display-mode="system"]');
    prefersDark = true;
    await act(async () => listeners.forEach((listener) => listener({ matches: true } as MediaQueryListEvent)));
    expect(document.documentElement.dataset.jlsMode).toBe('dark');
    expect(stored()).toEqual(saved);
    await leave();
    expect(document.documentElement.dataset.jlsMode).toBe('light');
    expect(listeners.size).toBe(1);
  });

  it('safely opens settings with corrupt legacy JSON without overwriting it', async () => {
    localStorage.setItem(USER_SETTINGS_STORAGE_KEY, '{bad json');
    await mount();
    expect(document.documentElement.dataset.jlsMode).toBe('light');
    expect(localStorage.getItem(USER_SETTINGS_STORAGE_KEY)).toBe('{bad json');
  });

  it.each([['cosmic-black', 9], ['dubai-gold', 10]] as const)('previews, saves, restores and resets %s independently of mode and feedback', async (colorTheme, position) => {
    await mount();
    const selector = `#appearance-color-theme-heading + div button:nth-child(${position})`;
    await click(selector);
    expect(document.documentElement.dataset).toMatchObject({ jlsTheme: colorTheme, jlsMode: 'light', jlsFeedback: 'standard' });
    expect(stored()).toEqual(saved);
    await leave();
    expect(document.documentElement.dataset.jlsTheme).toBe('starry-blue');
    await mount();
    await click(selector);
    await click('[data-display-mode="system"]');
    await click('#appearance-feedback-heading + div button:last-child');
    prefersDark = true;
    await act(async () => listeners.forEach(listener => listener({ matches: true } as MediaQueryListEvent)));
    expect(document.documentElement.dataset).toMatchObject({ jlsTheme: colorTheme, jlsMode: 'dark', jlsFeedback: 'colorblind-blue-orange' });
    await clickText('儲存外觀設定');
    expect(stored()).toMatchObject({ colorTheme, displayMode: 'system', feedbackColorScheme: 'colorblind-blue-orange' });
    await leave();
    await mount();
    expect(container.querySelector(selector)?.getAttribute('aria-pressed')).toBe('true');
    prefersDark = false;
    await act(async () => listeners.forEach(listener => listener({ matches: false } as MediaQueryListEvent)));
    expect(document.documentElement.dataset).toMatchObject({ jlsTheme: colorTheme, jlsMode: 'light' });
    await clickText('恢復預設外觀');
    expect(stored().colorTheme).toBe(colorTheme);
    await leave();
    expect(document.documentElement.dataset.jlsTheme).toBe(colorTheme);
    await mount();
    await clickText('恢復預設外觀');
    await clickText('儲存外觀設定');
    expect(stored()).toMatchObject({ colorTheme: 'classic-green', displayMode: 'light', feedbackColorScheme: 'standard' });
    expect(listeners.size).toBe(1);
  });
});
