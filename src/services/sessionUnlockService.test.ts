// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearSessionUnlockAll,
  isSessionUnlockAllActive,
  tryActivateSessionUnlockAll,
} from './sessionUnlockService';

describe('sessionUnlockService', () => {
  beforeEach(() => {
    clearSessionUnlockAll();
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it('activates only on the exact phrase (after trim)', () => {
    expect(tryActivateSessionUnlockAll('I have the power')).toBe(true);
    expect(isSessionUnlockAllActive()).toBe(true);
  });

  it('trims surrounding whitespace before matching', () => {
    expect(tryActivateSessionUnlockAll('  I have the power  ')).toBe(true);
    expect(isSessionUnlockAllActive()).toBe(true);
  });

  it('does not activate on other input', () => {
    expect(tryActivateSessionUnlockAll('Jarvis')).toBe(false);
    expect(tryActivateSessionUnlockAll('I have the powe')).toBe(false);
    expect(tryActivateSessionUnlockAll('i have the power')).toBe(false);
    expect(isSessionUnlockAllActive()).toBe(false);
  });

  it('clears on demand', () => {
    tryActivateSessionUnlockAll('I have the power');
    clearSessionUnlockAll();
    expect(isSessionUnlockAllActive()).toBe(false);
  });

  it('clears on pagehide so a bfcache/snapshot restore cannot revive it', () => {
    tryActivateSessionUnlockAll('I have the power');
    expect(isSessionUnlockAllActive()).toBe(true);
    window.dispatchEvent(new Event('pagehide'));
    expect(isSessionUnlockAllActive()).toBe(false);
  });

  it('clears when the document becomes hidden so leaving the app ends the session', () => {
    tryActivateSessionUnlockAll('I have the power');
    expect(isSessionUnlockAllActive()).toBe(true);
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    try {
      document.dispatchEvent(new Event('visibilitychange'));
      expect(isSessionUnlockAllActive()).toBe(false);
    } finally {
      Reflect.deleteProperty(document, 'hidden');
    }
  });

  it('stays active while the document remains visible', () => {
    tryActivateSessionUnlockAll('I have the power');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(isSessionUnlockAllActive()).toBe(true);
  });

  it('never writes anything to localStorage or sessionStorage', () => {
    tryActivateSessionUnlockAll('I have the power');
    window.dispatchEvent(new Event('pagehide'));
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
  });
});
