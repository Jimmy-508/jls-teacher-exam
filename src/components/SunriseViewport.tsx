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

  // 標籤跟隨功能列：全螢幕且功能列喚醒時，把功能列高度傳給 embed，
  // 標籤即時滑到功能列上方；功能列滑出就滑回原位，不固定保留高度。
  function notifyNav() {
    const fullscreen = document.body.classList.contains('sunrise-fullscreen');
    const wake = document.body.classList.contains('sunrise-nav-wake');
    const nav = document.querySelector('.bottom-nav');
    const lift = fullscreen && wake && nav ? nav.getBoundingClientRect().height : 0;
    frameRef.current?.contentWindow?.postMessage({ type: 'sunrise-nav', lift }, '*');
  }

  useEffect(() => {
    function onMessage(event: MessageEvent) {
      if (event.data?.type === 'embed-ready') notifyNav();
      if (event.data?.type === 'sunrise-wake') wakeNav();
      if (event.data?.type === 'sunrise-exit-fullscreen') {
        setOverlay(false);
        if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
      }
    }
    function onFullscreenChange() {
      const active = Boolean(document.fullscreenElement);
      notifyFullscreen(active);
      document.body.classList.toggle('sunrise-fullscreen', active);
      notifyNav();
    }
    let wakeTimer: number | undefined;
    function wakeNav() {
      document.body.classList.add('sunrise-nav-wake');
      notifyNav();
      window.clearTimeout(wakeTimer);
      wakeTimer = window.setTimeout(() => {
        document.body.classList.remove('sunrise-nav-wake');
        notifyNav();
      }, 3500);
    }
    window.addEventListener('pointerdown', wakeNav);
    window.addEventListener('message', onMessage);
    window.addEventListener('resize', notifyNav);
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => {
      window.removeEventListener('message', onMessage);
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      window.removeEventListener('pointerdown', wakeNav);
      window.removeEventListener('resize', notifyNav);
      document.body.classList.remove('sunrise-fullscreen', 'sunrise-nav-wake');
    };
  }, []);

  useEffect(() => {
    notifyFullscreen(overlay);
    document.body.classList.toggle('sunrise-fullscreen', overlay);
    notifyNav();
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
      {!overlay && (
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
