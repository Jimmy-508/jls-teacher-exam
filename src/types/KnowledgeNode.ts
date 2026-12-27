export interface KnowledgeNode {
  id: string;
  name: string;
  questionIds: string[];
  questionCount: number;
  wrongCount: number;
  answeredCount: number;
  averageFamiliarity: number;
  familiarityRecordCount: number;
}
