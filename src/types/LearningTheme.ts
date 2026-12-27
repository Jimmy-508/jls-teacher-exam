export interface LearningTheme {
  id: string;
  subject: string;
  name: string;
  questionIds: string[];
  knowledgeNodeIds: string[];
  questionCount: number;
  choiceQuestionCount: number;
  essayQuestionCount: number;
  wrongCount: number;
  answeredCount: number;
  averageFamiliarity: number;
  familiarityRecordCount: number;
  lastReviewedAt?: string;
}
