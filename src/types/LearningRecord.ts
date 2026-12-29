import type { ChoiceKey } from './question';

export interface QuestionAttemptRecord {
  attemptedAt: string;
  selectedAnswer: ChoiceKey;
  isCorrect: boolean;
  isGradable?: boolean;
}

export interface LearningRecord {
  id: string;
  learningTheme: string;
  knowledgeNode: string;
  mastery: number;
  lastReviewedAt?: string;
  lastAnalyzedAt?: string;
  masteredCount: number;
  missingCount: number;
  recentMissing: string[];
  nextReviewDate?: string;
  updatedAt: string;

  questionId: string;
  lastAnswer?: ChoiceKey;
  lastCorrect: boolean;
  correctCount: number;
  wrongCount: number;
  /** 歷史累積錯誤次數（永久保留，錯題消除不清零）。舊紀錄可能尚無此欄位，讀取時以 ensureTotalWrongCount 正規化。 */
  totalWrongCount?: number;
  familiarity: number;
  reviewCount: number;
  firstSeen?: string;
  lastSeen?: string;
  lastReview?: string;
  viewedAI: boolean;
  attempts?: QuestionAttemptRecord[];
  questionIdentity?: {
    identityVersion: 1;
    logicalKey: string;
    contentHash: string;
  };
}
