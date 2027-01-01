// Session 級全解鎖（隱藏口令）：只存在模組記憶體，不寫入任何 storage、
// 不進備份資料；session 結束即消失，回到真實等級。
// 觸發點在 Settings 顯示名稱的儲存 handler，生效點在 SunriseViewport 的有效等級計算。
//
// 「session」的邊界取最嚴格定義：頁面開著、且 JLS 在使用者眼前（前景）才算數。
// 以下任一發生，旗標立即失效：
// - pagehide：真正卸載，或進入 bfcache／分頁快照（快照還原會把整個 JS 環境連同
//   模組狀態冷凍復原，光靠記憶體旗標會在還原後繼續有效，2026-12-29 實測）。
// - visibilitychange→hidden：切到別的 App／分頁、鎖屏、最小化——頁面沒卸載、
//   pagehide 不會觸發，但使用者的 session 已離開 JLS；若不清除，從背景回來
//   （iOS PWA 恢復、凍結分頁喚醒）仍會全開（2026-12-29 第二次實測補上）。
// SunriseViewport 在 pageshow(persisted) 與回到前景時強制重算有效等級，
// 換掉已渲染的 iframe。

const UNLOCK_ALL_PHRASE = 'I have the power';

let unlockAllActive = false;

// 輸入（trim 後）恰好等於口令才啟動；回傳是否觸發。
export function tryActivateSessionUnlockAll(input: string): boolean {
  if (input.trim() === UNLOCK_ALL_PHRASE) {
    unlockAllActive = true;
    return true;
  }
  return false;
}

export function isSessionUnlockAllActive(): boolean {
  return unlockAllActive;
}

export function clearSessionUnlockAll(): void {
  unlockAllActive = false;
}

// 第二組隱藏口令「firework」：session 級煙火模式。機制與全解鎖完全一致——
// 只存在模組記憶體、不寫入任何 storage；差別只在生效點：SunriseViewport
// 除了比照全解鎖給予有效等級 10，還會在 embed 網址帶上煙火模式訊號。
const FIREWORK_PHRASE = 'firework';

let fireworkActive = false;

// 輸入（trim 後）恰好等於口令才啟動；比對慣例與全解鎖口令一致（大小寫敏感）。
export function tryActivateSessionFirework(input: string): boolean {
  if (input.trim() === FIREWORK_PHRASE) {
    fireworkActive = true;
    return true;
  }
  return false;
}

export function isSessionFireworkActive(): boolean {
  return fireworkActive;
}

export function clearSessionFirework(): void {
  fireworkActive = false;
}

function clearAllSessionFlags(): void {
  clearSessionUnlockAll();
  clearSessionFirework();
}

// 頁面一旦被卸載或被收進 bfcache，session 即結束：旗標先死，
// 之後就算頁面被快照還原，也只會讀到未啟動狀態。
// 文件被遮蔽（離開 JLS 到背景）同樣視為 session 結束。
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', clearAllSessionFlags);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clearAllSessionFlags();
  });
}
