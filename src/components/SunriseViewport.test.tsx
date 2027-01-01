// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearSessionFirework,
  clearSessionUnlockAll,
  tryActivateSessionFirework,
  tryActivateSessionUnlockAll,
} from '../services/sessionUnlockService';
import SunriseViewport from './SunriseViewport';

const UNLOCKED_KEY = 'jls-sunrise-unlocked-level';
const INTRO_DATE_KEY = 'jls-intro-date';

function localToday(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

describe('SunriseViewport session unlock lifecycle (regression)', () => {
  let root: Root;
  let container: HTMLDivElement;
  let unlockedKeyWrites: string[];
  let setItemSpy: ReturnType<typeof vi.spyOn>;

  function iframeLevel(): string | null {
    const iframe = container.querySelector('.sunrise-viewport iframe');
    const src = iframe?.getAttribute('src');
    return src ? new URL(src).searchParams.get('level') : null;
  }

  function iframeFireworks(): string | null {
    const iframe = container.querySelector('.sunrise-viewport iframe');
    const src = iframe?.getAttribute('src');
    return src ? new URL(src).searchParams.get('fireworks') : null;
  }

  async function renderViewport(level = 0) {
    await act(async () => {
      root.render(<SunriseViewport level={level} />);
    });
  }

  async function setDocumentHidden(hidden: boolean) {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
  }

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    localStorage.clear();
    sessionStorage.clear();
    clearSessionUnlockAll();
    clearSessionFirework();
    // 今天已播過開場影片，避免 jsdom 無法播放影片干擾流程。
    localStorage.setItem(INTRO_DATE_KEY, localToday());
    unlockedKeyWrites = [];
    const originalSetItem = Storage.prototype.setItem;
    setItemSpy = vi
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(function (this: Storage, key: string, value: string) {
        if (key === UNLOCKED_KEY) unlockedKeyWrites.push(String(value));
        return originalSetItem.call(this, key, value);
      });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    setItemSpy.mockRestore();
    Reflect.deleteProperty(document, 'hidden');
    clearSessionUnlockAll();
    clearSessionFirework();
    localStorage.clear();
    sessionStorage.clear();
  });

  it('cheat raises only the effective level; the stored level is never written with it', async () => {
    await renderViewport();
    expect(iframeLevel()).toBe('0');
    expect(localStorage.getItem(UNLOCKED_KEY)).toBe('0');

    expect(tryActivateSessionUnlockAll('I have the power')).toBe(true);
    await renderViewport();
    expect(iframeLevel()).toBe('10');

    // 完整使用流程：反覆掛載/卸載觀景窗，storage 只准出現真實等級。
    await act(async () => root.unmount());
    root = createRoot(container);
    await renderViewport();
    expect(iframeLevel()).toBe('10');
    expect(unlockedKeyWrites.length).toBeGreaterThan(0);
    expect(unlockedKeyWrites.every((value) => value === '0')).toBe(true);
    expect(localStorage.getItem(UNLOCKED_KEY)).toBe('0');
  });

  it('keeps the highest unlocked level when the XP level drops (question bank grew)', async () => {
    await renderViewport(50);
    expect(iframeLevel()).toBe('50');
    expect(localStorage.getItem(UNLOCKED_KEY)).toBe('50');

    // 題庫匯入變大 → XP 進度（等級）下降，但已解鎖等級不得跟著退。
    await renderViewport(12);
    expect(iframeLevel()).toBe('50');
    expect(localStorage.getItem(UNLOCKED_KEY)).toBe('50');
    expect(unlockedKeyWrites.every((value) => value === '50')).toBe(true);
  });

  it('leaving the app (document hidden) ends the unlock even without an unload', async () => {
    await renderViewport();
    expect(tryActivateSessionUnlockAll('I have the power')).toBe(true);
    await renderViewport();
    expect(iframeLevel()).toBe('10');

    await setDocumentHidden(true);
    await setDocumentHidden(false);

    expect(iframeLevel()).toBe('0');
    expect(localStorage.getItem(UNLOCKED_KEY)).toBe('0');
    expect(unlockedKeyWrites.every((value) => value === '0')).toBe(true);
  });

  it('firework phrase raises the effective level and adds the fireworks signal to the embed src', async () => {
    await renderViewport();
    expect(iframeLevel()).toBe('0');
    expect(iframeFireworks()).toBeNull();

    expect(tryActivateSessionFirework('firework')).toBe(true);
    await renderViewport();
    expect(iframeLevel()).toBe('10');
    expect(iframeFireworks()).toBe('1');

    // 煙火模式不得把有效等級寫進持久化解鎖紀錄。
    expect(localStorage.getItem(UNLOCKED_KEY)).toBe('0');
    expect(unlockedKeyWrites.every((value) => value === '0')).toBe(true);
  });

  it('leaving the app ends firework mode: level and embed signal revert together', async () => {
    await renderViewport();
    expect(tryActivateSessionFirework('firework')).toBe(true);
    await renderViewport();
    expect(iframeLevel()).toBe('10');
    expect(iframeFireworks()).toBe('1');

    await setDocumentHidden(true);
    await setDocumentHidden(false);

    expect(iframeLevel()).toBe('0');
    expect(iframeFireworks()).toBeNull();
    expect(localStorage.getItem(UNLOCKED_KEY)).toBe('0');
  });
});
