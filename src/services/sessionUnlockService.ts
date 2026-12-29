// Session 級全解鎖（隱藏口令）：只存在模組記憶體，不寫入任何 storage、
// 不進備份資料；頁面關閉或重整即消失，回到真實等級。
// 觸發點在 Settings 顯示名稱的儲存 handler，生效點在 SunriseViewport 的有效等級計算。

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
