import type { LearningRecord } from '../types/LearningRecord';
import type { Question } from '../types/question';
import { CHOICE_QUESTION_TYPE } from './questionBankFields';

/**
 * 熟悉度平均的統一一口徑（A 案裁示）：
 * 只有「已作答的選擇題」才計入平均熟悉度。
 * - 已作答的選擇題（含全部答錯、熟悉度為 0 者）→ 計入
 * - 尚未作答的選擇題（有紀錄但 correctCount + wrongCount = 0）→ 不計入
 * - 非選題（作答不寫入熟悉度）→ 不計入
 * 無任何合格紀錄時，平均視為「尚未評估」，不是熟悉度為零。
 */
export function isQualifiedFamiliarityRecord(
  question: Question | undefined,
  record: LearningRecord | undefined,
): boolean {
  if (!question || !record) {
    return false;
  }

  if (question.type !== CHOICE_QUESTION_TYPE) {
    return false;
  }

  return record.correctCount + record.wrongCount > 0;
}

export function calculateAverageFamiliarity(familiarityTotal: number, qualifiedRecordCount: number): number {
  return qualifiedRecordCount > 0 ? Number((familiarityTotal / qualifiedRecordCount).toFixed(2)) : 0;
}
