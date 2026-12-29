import type { LearningRecord } from '../types/LearningRecord';
import type { Question } from '../types/question';
import { CHOICE_QUESTION_TYPE } from './questionBankFields';
import { normalizeChoiceKey } from './questionEngine';

/**
 * 學習經驗值（XP）——學習成就軌（雙軌制裁示）：
 * - 單題 XP = min(累計答對次數, 4)，完全由 correctCount 衍生，不另存。
 * - 答錯不給 XP、也不扣 XP；首次接觸 +0；滿 4 後答對不再增加（防刷）。
 * - 整體進度 = 全體累積 XP ÷（可評分選擇題總數 × 4）× 100%。
 * - 非選擇題、無標準答案的選擇題不計入分子與分母。
 * 與動態熟悉度（±1 階梯）分開：熟悉度續供今日焦點／今日建議／弱點判定，XP 供知識頁等級與觀景窗解鎖。
 */
export const MAX_QUESTION_XP = 4;

export interface ExperienceProgress {
  earnedXp: number;
  totalXp: number;
  progressPercent: number;
  level: number;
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
  const progressPercent = totalXp > 0 ? (earnedXp / totalXp) * 100 : 0;

  return {
    earnedXp,
    totalXp,
    progressPercent,
    level: Math.max(0, Math.min(100, Math.round(progressPercent))),
  };
}

export function formatXpCount(value: number): string {
  return Math.round(value).toLocaleString('en-US');
}

export function formatXpProgressDetail(
  progress: Pick<ExperienceProgress, 'earnedXp' | 'totalXp' | 'progressPercent'>,
): string {
  return `${formatXpCount(progress.earnedXp)} / ${formatXpCount(progress.totalXp)} XP ｜ ${progress.progressPercent.toFixed(2)}%`;
}
