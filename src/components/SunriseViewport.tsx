import { useEffect, useMemo, useRef, useState } from 'react';
import { familiarityToLevel } from './FamiliarityLevelBar';

const UNLOCKED_KEY = 'jls-sunrise-unlocked-level';
const SUNRISE_URL = 'https://jimmy-508.github.io/J-Cosmos/embed.html';

function readUnlockedLevel(currentLevel: number): number {
  try {
    const stored = Number(window.localStorage.getItem(UNLOCKED_KEY) ?? 0);
    const unlocked = Math.max(Number.isFinite(stored) ? stored : 0, currentLevel);
    window.localStorage.setItem(UNLOCKED_KEY, String(unlocked));
    return unlocked;
  } catch {
    return currentLevel;
  }
}

function themeAuroraColor(): string {
  try {
    const value = getComputedStyle(document.documentElement)
      .getPropertyValue('--color-primary')
      .trim()
      .replace('#', '');
    return /^[0-9a-fA-F]{6}$/.test(value) ? value : '1c6758';
  } catch {
    return '1c6758';
  }
}

export default function SunriseViewport({ averageFamiliarity }: { averageFamiliarity: number }) {
  const level = familiarityToLevel(averageFamiliarity);
  const [unlockedLevel, setUnlockedLevel] = useState(level);
  const [failed, setFailed] = useState(false);
  const [overlay, setOverlay] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    setUnlockedLevel(readUnlockedLevel(level));
  }, [level]);

  const src = useMemo(
    () => `${SUNRISE_URL}?level=${unlockedLevel}&aurora=${themeAuroraColor()}`,
    [unlockedLevel],
  );

  useEffect(() => {
    const wrapper = wrapperRef.current;
    if (!wrapper || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.some((entry) => entry.isIntersecting);
        frameRef.current?.contentWindow?.postMessage(
          { type: visible ? 'resume' : 'pause' },
          '*',
        );
      },
      { threshold: 0.05 },
    );
    observer.observe(wrapper);
    return () => observer.disconnect();
  }, []);

  if (failed) return null;

  function notifyFullscreen(value: boolean) {
    frameRef.current?.contentWindow?.postMessage(
      { type: 'sunrise-fullscreen', value },
      '*',
    );
  }

  useEffect(() => {
    function onMessage(event: MessageEvent) {
      if (event.data?.type === 'sunrise-exit-fullscreen') {
        setOverlay(false);
        if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
      }
    }
    function onFullscreenChange() {
      const active = Boolean(document.fullscreenElement);
      notifyFullscreen(active);
      document.body.classList.toggle('sunrise-fullscreen', active);
    }
    function wakeNav() {
      document.body.classList.add('sunrise-nav-wake');
      window.setTimeout(() => document.body.classList.remove('sunrise-nav-wake'), 3500);
    }
    window.addEventListener('pointerdown', wakeNav);
    window.addEventListener('message', onMessage);
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => {
      window.removeEventListener('message', onMessage);
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      window.removeEventListener('pointerdown', wakeNav);
      document.body.classList.remove('sunrise-fullscreen', 'sunrise-nav-wake');
    };
  }, []);

  useEffect(() => {
    notifyFullscreen(overlay);
    document.body.classList.toggle('sunrise-fullscreen', overlay);
  }, [overlay]);

  async function enterFullscreen() {
    const wrapper = wrapperRef.current;
    if (!wrapper) return;
    try {
      if (wrapper.requestFullscreen) {
        await wrapper.requestFullscreen();
        return;
      }
      throw new Error('fullscreen unsupported');
    } catch {
      setOverlay(true);
    }
  }

  return (
    <div
      ref={wrapperRef}
      className={`sunrise-viewport${overlay ? ' sunrise-viewport--overlay' : ''}`}
    >
      <iframe
        ref={frameRef}
        title="日出觀景窗"
        src={src}
        loading="lazy"
        allow="fullscreen"
        onError={() => setFailed(true)}
      />
      {overlay ? (
        <button
          type="button"
          className="sunrise-viewport__exit"
          aria-label="離開全螢幕"
          onClick={() => setOverlay(false)}
        >
          ✕
        </button>
      ) : (
        <button
          type="button"
          className="sunrise-viewport__fullscreen"
          aria-label="全螢幕觀景"
          onClick={enterFullscreen}
        >
          ⛶
        </button>
      )}
    </div>
  );
}
