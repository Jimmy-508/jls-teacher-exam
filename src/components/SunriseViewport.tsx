import { useEffect, useMemo, useRef, useState } from 'react';
import {
  isSessionFireworkActive,
  isSessionUnlockAllActive,
} from '../services/sessionUnlockService';

const UNLOCKED_KEY = 'jls-sunrise-unlocked-level';
const SUNRISE_URL = 'https://jimmy-508.github.io/J-Cosmos/embed.html';

// 觀景窗開場影片（Lv10 限定、一天一次）：影片串流自 J-Space 已上線的檔案，
// 蓋在觀景窗上陪 J-Cosmos 載入，播完或跳過才淡出揭曉。機制同 J-Space 開場。
const INTRO_BASE = 'https://jimmy-508.github.io/J-Space/intro/';
// 觀景窗是橫條，照觀景窗的形狀選片，一律用橫向池（直式影片在橫條裡會被裁到只剩中間）。
const INTRO_WIDE = ['virgo-wide-sailormoon.mp4', 'virgo-wide-standard.mp4', 'ad-wide-35.mp4', 'ad-wide-30.mp4'];
const INTRO_DATE_KEY = 'jls-intro-date';

function localToday(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

// 回傳要播的影片網址；不該播時回傳 null。觸發當下就記下日期，播到一半離開也不重播。
function pickIntroVideo(unlockedLevel: number): string | null {
  if (unlockedLevel < 10) return null;
  try {
    if (window.localStorage.getItem(INTRO_DATE_KEY) === localToday()) return null;
    window.localStorage.setItem(INTRO_DATE_KEY, localToday());
  } catch {
    return null;
  }
  return INTRO_BASE + INTRO_WIDE[Math.floor(Math.random() * INTRO_WIDE.length)];
}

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

export default function SunriseViewport({ level }: { level: number }) {
  // 供值改為學習經驗值（XP）等級（0–100）；解鎖仍取歷史最高，只升不降。
  const currentLevel = Number.isFinite(level) ? Math.max(0, Math.min(100, Math.round(level))) : 0;
  const [unlockedLevel, setUnlockedLevel] = useState(currentLevel);
  // 有效等級的單一計算點：session 全解鎖或煙火模式啟動時視為 10，否則用真實解鎖等級。
  // 真實 unlockedLevel 的讀寫（readUnlockedLevel）不受影響，不寫入任何持久化紀錄。
  const fireworkActive = isSessionFireworkActive();
  const effectiveUnlockedLevel =
    isSessionUnlockAllActive() || fireworkActive ? 10 : unlockedLevel;
  const [, setRestoredTick] = useState(0);
  const [failed, setFailed] = useState(false);
  const [overlay, setOverlay] = useState(false);
  const [introSrc, setIntroSrc] = useState<string | null>(null);
  const [introLeaving, setIntroLeaving] = useState(false);
  const [introMuted, setIntroMuted] = useState(true);
  const [fsActive, setFsActive] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const introPickedRef = useRef(false);
  const introLeavingRef = useRef(false);
  const finishIntroRef = useRef<() => void>(() => undefined);

  useEffect(() => {
    setUnlockedLevel(readUnlockedLevel(currentLevel));
  }, [currentLevel]);

  // bfcache／快照還原（pageshow persisted）或從背景回到前景時，元件不會重新掛載，
  // 但 session 旗標已在 pagehide／文件被遮蔽時清除；強制重渲染一次，讓有效等級
  // 以真實等級重算、iframe src 跟著換回真實等級。
  useEffect(() => {
    function onPageShow(event: PageTransitionEvent) {
      if (event.persisted) setRestoredTick((tick) => tick + 1);
    }
    function onVisibilityChange() {
      if (!document.hidden) setRestoredTick((tick) => tick + 1);
    }
    window.addEventListener('pageshow', onPageShow);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('pageshow', onPageShow);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  // 等級確定後判斷一次開場影片；有抽到才佔用今天的次數。
  useEffect(() => {
    if (introPickedRef.current) return;
    const src = pickIntroVideo(effectiveUnlockedLevel);
    if (src) {
      introPickedRef.current = true;
      setIntroSrc(src);
    }
  }, [effectiveUnlockedLevel]);

  function finishIntro() {
    if (introLeavingRef.current) return;
    introLeavingRef.current = true;
    setIntroLeaving(true);
    window.setTimeout(() => {
      setIntroSrc(null);
      setIntroLeaving(false);
      introLeavingRef.current = false;
    }, 650);
  }

  useEffect(() => {
    finishIntroRef.current = finishIntro;
  });

  // 退場看門狗：被自動播放擋下、8 秒未開播、中途卡住超過 12 秒，一律直接揭曉。
  useEffect(() => {
    if (!introSrc) return;
    const video = videoRef.current;
    if (!video) return;
    video.muted = true;
    let stallTimer: number | undefined;
    const startTimer = window.setTimeout(() => {
      if (video.currentTime < 0.1) finishIntroRef.current();
    }, 8000);
    const onWaiting = () => {
      window.clearTimeout(stallTimer);
      stallTimer = window.setTimeout(() => finishIntroRef.current(), 12000);
    };
    const onPlaying = () => window.clearTimeout(stallTimer);
    video.addEventListener('waiting', onWaiting);
    video.addEventListener('playing', onPlaying);
    const playResult = video.play();
    if (playResult) playResult.catch(() => finishIntroRef.current());
    return () => {
      window.clearTimeout(startTimer);
      window.clearTimeout(stallTimer);
      video.removeEventListener('waiting', onWaiting);
      video.removeEventListener('playing', onPlaying);
    };
  }, [introSrc]);

  function toggleIntroSound() {
    const next = !introMuted;
    setIntroMuted(next);
    if (videoRef.current) videoRef.current.muted = next;
  }

  const src = useMemo(
    () =>
      `${SUNRISE_URL}?level=${effectiveUnlockedLevel}&aurora=${themeAuroraColor()}&hostchrome=1${fireworkActive ? '&fireworks=1' : ''}`,
    [effectiveUnlockedLevel, fireworkActive],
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
        const video = wrapper.querySelector('video');
        if (video) {
          if (visible) {
            void video.play().catch(() => undefined);
          } else {
            video.pause();
          }
        }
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
      setFsActive(active);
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
    setFsActive(overlay);
    document.body.classList.toggle('sunrise-fullscreen', overlay);
    notifyNav();
  }, [overlay]);

  // 影片全螢幕時的 ×：跟 J-Cosmos 的 × 一樣只退出全螢幕，影片回小窗繼續播。
  function exitIntroFullscreen() {
    setOverlay(false);
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
  }

  // 觀景窗右上角的單一控制：全螢幕（或 overlay 備援）時改為離開鈕。
  // embed 已用 hostchrome=1 隱藏自己的 ✕，同一位置只留這顆，避免雙圖示重疊。
  function exitViewportFullscreen() {
    setOverlay(false);
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
  }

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
      {introSrc && (
        <div className={`sunrise-intro${introLeaving ? ' sunrise-intro--leaving' : ''}`}>
          <video
            ref={videoRef}
            src={introSrc}
            autoPlay
            muted
            playsInline
            onEnded={finishIntro}
            onError={finishIntro}
          />
          <button
            type="button"
            className="sunrise-intro__btn sunrise-intro__btn--sound"
            aria-label={introMuted ? '開啟聲音' : '關閉聲音'}
            onClick={toggleIntroSound}
          >
            {introMuted ? (
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M11 5 6 9H3v6h3l5 4V5z" />
                <line x1="16" y1="9" x2="22" y2="15" />
                <line x1="22" y1="9" x2="16" y2="15" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M11 5 6 9H3v6h3l5 4V5z" />
                <path d="M15.5 8.5a5 5 0 0 1 0 7" />
                <path d="M18.6 5.4a9.2 9.2 0 0 1 0 13.2" />
              </svg>
            )}
          </button>
          {fsActive && (
            <button
              type="button"
              className="sunrise-intro__btn sunrise-intro__btn--close"
              aria-label="退出全螢幕"
              onClick={exitIntroFullscreen}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <line x1="6" y1="6" x2="18" y2="18" />
                <line x1="18" y1="6" x2="6" y2="18" />
              </svg>
            </button>
          )}
          <button
            type="button"
            className="sunrise-intro__btn sunrise-intro__btn--skip"
            aria-label="跳過"
            onClick={finishIntro}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M6 5l8 7-8 7V5z" />
              <line x1="18" y1="5" x2="18" y2="19" />
            </svg>
          </button>
        </div>
      )}
      {overlay || fsActive ? (
        <button
          type="button"
          className="sunrise-viewport__exit"
          aria-label="離開全螢幕"
          onClick={exitViewportFullscreen}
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
