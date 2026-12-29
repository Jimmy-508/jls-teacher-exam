import type { LearningRecord } from '../types/LearningRecord';
import type { Question } from '../types/question';
import { CHOICE_QUESTION_TYPE } from './questionBankFields';
import { normalizeChoiceKey } from './questionEngine';

/**
 * 經驗值（XP）——學習成就軌（雙軌制裁示）：
 * - 單題 XP = min(累計答對次數, 4)，完全由 correctCount 衍生，不另存。
 * - 答錯不給 XP、也不扣 XP；首次接觸 +0；滿 4 後答對不再增加（防刷）。
 * - 等級採遞增曲線（平方曲線，真遊戲式：前期一點經驗就升級、後期愈來愈貴）：
 *   門檻 T(n) = 總經驗池 × (n/100)²；等級 = XP 能達到的最高 n，
 *   等價於 floor(100 × √(XP ÷ 總池）)，總池為 0 時等級 0。
 * - 進度條顯示「往下一級」的本級內進度 =(XP − T(Lv)) ÷ (T(Lv+1) − T(Lv))。
 * - 非選擇題、無標準答案的選擇題不計入分子與分母。
 * 與動態熟悉度（±1 階梯）分開：熟悉度續供今日焦點／今日建議／弱點判定，XP 供知識頁等級與觀景窗解鎖。
 */
export const MAX_QUESTION_XP = 4;
export const MAX_EXPERIENCE_LEVEL = 100;

export interface ExperienceProgress {
  earnedXp: number;
  totalXp: number;
  level: number;
  /** 本級內進度 0–100（往下一級）；Lv.100 時為 100。 */
  levelProgressPercent: number;
}

export function isGradableChoiceQuestion(question: Question): boolean {
  return question.type === CHOICE_QUESTION_TYPE && normalizeChoiceKey(question.correctAnswer) !== null;
}

export function calculateQuestionXp(record: LearningRecord | undefined): number {
  if (!record) {
    return 0;
  }

  const correctCount = Number.isFinite(record.correctCount) ? Math.max(0, record.correctCount) : 0;
  return Math.min(correctCount, MAX_QUESTION_XP);
}

/** 升到第 n 級所需的累積 XP 門檻：T(n) = 總池 × (n/100)²。 */
export function calculateLevelThresholdXp(level: number, totalXp: number): number {
  const clampedLevel = Math.max(0, Math.min(MAX_EXPERIENCE_LEVEL, Math.floor(level)));

  if (totalXp <= 0 || clampedLevel === 0) {
    return 0;
  }

  // 先乘整數再除，避免 (n/100)² 的浮點誤差讓整數門檻（如總池 10,000 的 T(1)=1）失真。
  return (totalXp * clampedLevel * clampedLevel) / (MAX_EXPERIENCE_LEVEL * MAX_EXPERIENCE_LEVEL);
}

/** 遞增曲線等級：XP 能達到的最高 n（T(n) ≤ XP < T(n+1)）；總池為 0 時為 0。 */
export function calculateExperienceLevel(earnedXp: number, totalXp: number): number {
  if (totalXp <= 0 || earnedXp <= 0) {
    return 0;
  }

  if (earnedXp >= totalXp) {
    return MAX_EXPERIENCE_LEVEL;
  }

  let level = Math.floor(MAX_EXPERIENCE_LEVEL * Math.sqrt(earnedXp / totalXp));
  level = Math.max(0, Math.min(MAX_EXPERIENCE_LEVEL - 1, level));

  // 以門檻定義校正浮點邊界：等級就是「XP 達得到的最高 n」。
  while (level < MAX_EXPERIENCE_LEVEL && earnedXp >= calculateLevelThresholdXp(level + 1, totalXp)) {
    level += 1;
  }
  while (level > 0 && earnedXp < calculateLevelThresholdXp(level, totalXp)) {
    level -= 1;
  }

  return level;
}

function calculateLevelProgressPercent(earnedXp: number, totalXp: number, level: number): number {
  if (totalXp <= 0) {
    return 0;
  }

  if (level >= MAX_EXPERIENCE_LEVEL) {
    return 100;
  }

  const currentThreshold = calculateLevelThresholdXp(level, totalXp);
  const nextThreshold = calculateLevelThresholdXp(level + 1, totalXp);
  const span = nextThreshold - currentThreshold;

  if (span <= 0) {
    return 0;
  }

  const percent = ((earnedXp - currentThreshold) / span) * 100;
  return Math.max(0, Math.min(100, percent));
}

export function calculateExperienceProgress(
  questions: readonly Question[],
  records: readonly LearningRecord[],
): ExperienceProgress {
  const recordsByQuestionId = new Map(records.map((record) => [record.questionId, record]));
  const gradableQuestions = questions.filter(isGradableChoiceQuestion);
  const totalXp = gradableQuestions.length * MAX_QUESTION_XP;
  const earnedXp = gradableQuestions.reduce(
    (sum, question) => sum + calculateQuestionXp(recordsByQuestionId.get(question.id)),
    0,
  );
  const level = calculateExperienceLevel(earnedXp, totalXp);

  return {
    earnedXp,
    totalXp,
    level,
    levelProgressPercent: calculateLevelProgressPercent(earnedXp, totalXp, level),
  };
}
