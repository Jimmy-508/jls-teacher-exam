// Session 級全解鎖（隱藏口令）：只存在模組記憶體，不寫入任何 storage、
// 不進備份資料；頁面關閉或重整即消失，回到真實等級。
// 觸發點在 Settings 顯示名稱的儲存 handler，生效點在 SunriseViewport 的有效等級計算。
//
// 生命週期綁 pagehide：bfcache／分頁復原等「頁面快照還原」路徑會把整個 JS 環境
// 連同模組狀態一起冷凍復原，光靠記憶體旗標會在還原後繼續有效（2026-12-29 實測）。
// pagehide 在真正卸載與進入 bfcache 時都會觸發，先清旗標，還原後即回到真實等級；
// SunriseViewport 另在 pageshow(persisted) 時強制重算有效等級，換掉已渲染的 iframe。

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

// 頁面一旦被卸載或被收進 bfcache，session 即結束：旗標先死，
// 之後就算頁面被快照還原，也只會讀到未啟動狀態。
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', clearSessionUnlockAll);
}
