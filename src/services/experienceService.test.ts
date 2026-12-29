import { describe, expect, it } from 'vitest';
import {
  calculateExperienceProgress,
  calculateQuestionXp,
  formatXpProgressDetail,
  isGradableChoiceQuestion,
  MAX_QUESTION_XP,
} from './experienceService';
import { createLearningRecord } from './learningEngine';
import { CHOICE_QUESTION_TYPE, ESSAY_QUESTION_TYPE } from './questionBankFields';
import type { LearningRecord } from '../types/LearningRecord';
import type { Question } from '../types/question';

describe('experienceService (XP achievement track)', () => {
  it('counts only gradable choice questions as XP-bearing', () => {
    expect(isGradableChoiceQuestion(createQuestion('q1', CHOICE_QUESTION_TYPE, 'A'))).toBe(true);
    expect(isGradableChoiceQuestion(createQuestion('q2', CHOICE_QUESTION_TYPE, ''))).toBe(false);
    expect(isGradableChoiceQuestion(createQuestion('q3', ESSAY_QUESTION_TYPE, ''))).toBe(false);
  });

  it('derives per-question XP from correctCount with the cap of 4 (anti-farming)', () => {
    expect(calculateQuestionXp(undefined)).toBe(0);
    expect(calculateQuestionXp(createRecord('q1', { correctCount: 0, wrongCount: 5 }))).toBe(0);
    expect(calculateQuestionXp(createRecord('q1', { correctCount: 1, wrongCount: 2 }))).toBe(1);
    expect(calculateQuestionXp(createRecord('q1', { correctCount: 3, wrongCount: 0 }))).toBe(3);
    expect(calculateQuestionXp(createRecord('q1', { correctCount: 4, wrongCount: 0 }))).toBe(MAX_QUESTION_XP);
    expect(calculateQuestionXp(createRecord('q1', { correctCount: 9, wrongCount: 0 }))).toBe(MAX_QUESTION_XP);
  });

  it('gives no XP for wrong answers and never subtracts XP', () => {
    const questions = [createQuestion('q1', CHOICE_QUESTION_TYPE, 'A')];
    const allWrong = calculateExperienceProgress(questions, [createRecord('q1', { correctCount: 0, wrongCount: 9 })]);
    expect(allWrong.earnedXp).toBe(0);
    expect(allWrong.progressPercent).toBe(0);
    expect(allWrong.level).toBe(0);

    // 答錯多次後再答對，XP 只認答對次數，不被先前的錯誤扣減。
    const recovered = calculateExperienceProgress(questions, [
      createRecord('q1', { correctCount: 2, wrongCount: 9, totalWrongCount: 9 }),
    ]);
    expect(recovered.earnedXp).toBe(2);
  });

  it('back-calculates XP from realistic legacy record shapes', () => {
    const questions = [
      createQuestion('fresh', CHOICE_QUESTION_TYPE, 'A'),
      createQuestion('mastered', CHOICE_QUESTION_TYPE, 'B'),
      createQuestion('eliminated', CHOICE_QUESTION_TYPE, 'C'),
      createQuestion('essay', ESSAY_QUESTION_TYPE, ''),
      createQuestion('ungradable', CHOICE_QUESTION_TYPE, ''),
    ];
    const records = [
      // mastered：答對超過上限 → 只計 4
      createRecord('mastered', { correctCount: 6, wrongCount: 1, totalWrongCount: 1 }),
      // eliminated：錯題消除過的題——wrongCount 已被清零、totalWrongCount 留有歷史，XP 仍由 correctCount 回算
      createRecord('eliminated', { correctCount: 1, wrongCount: 0, totalWrongCount: 3 }),
      // essay：非選題紀錄混入 → 不計入
      createRecord('essay', { correctCount: 3, wrongCount: 0 }),
      // ungradable：無標準答案的選擇題 → 不計入
      createRecord('ungradable', { correctCount: 2, wrongCount: 0 }),
      // fresh：無紀錄 → 0
    ];

    const progress = calculateExperienceProgress(questions, records);

    expect(progress.totalXp).toBe(3 * MAX_QUESTION_XP);
    expect(progress.earnedXp).toBe(4 + 1);
    expect(progress.progressPercent).toBeCloseTo((5 / 12) * 100, 10);
    expect(progress.level).toBe(42);
  });

  it('computes overall progress against the whole gradable choice bank', () => {
    const questions = [createQuestion('q1', CHOICE_QUESTION_TYPE, 'A'), createQuestion('q2', CHOICE_QUESTION_TYPE, 'D')];
    const records = [createRecord('q1', { correctCount: 4 }), createRecord('q2', { correctCount: 2 })];

    const progress = calculateExperienceProgress(questions, records);

    expect(progress).toEqual({ earnedXp: 6, totalXp: 8, progressPercent: 75, level: 75 });
  });

  it('returns zero progress when the bank has no gradable choice questions', () => {
    const progress = calculateExperienceProgress([createQuestion('e1', ESSAY_QUESTION_TYPE, '')], []);

    expect(progress).toEqual({ earnedXp: 0, totalXp: 0, progressPercent: 0, level: 0 });
  });

  it('drops in percent (but not in earned XP) when the question bank grows', () => {
    const before = calculateExperienceProgress(
      [createQuestion('q1', CHOICE_QUESTION_TYPE, 'A')],
      [createRecord('q1', { correctCount: 2 })],
    );
    const after = calculateExperienceProgress(
      [createQuestion('q1', CHOICE_QUESTION_TYPE, 'A'), createQuestion('q2', CHOICE_QUESTION_TYPE, 'A')],
      [createRecord('q1', { correctCount: 2 })],
    );

    expect(before.progressPercent).toBe(50);
    expect(after.progressPercent).toBe(25);
    expect(after.earnedXp).toBe(before.earnedXp);
  });

  it('formats the detail line like the ruling example (thousands separators, two decimals)', () => {
    const detail = formatXpProgressDetail({
      earnedXp: 1486,
      totalXp: 12000,
      progressPercent: (1486 / 12000) * 100,
    });

    expect(detail).toBe('1,486 / 12,000 XP ｜ 12.38%');
    expect(formatXpProgressDetail({ earnedXp: 0, totalXp: 12000, progressPercent: 0 })).toBe('0 / 12,000 XP ｜ 0.00%');
  });

  it('rounds the level from the progress percent', () => {
    const progress = calculateExperienceProgress(
      [createQuestion('q1', CHOICE_QUESTION_TYPE, 'A')],
      [createRecord('q1', { correctCount: 1 })],
    );

    expect(progress.progressPercent).toBe(25);
    expect(progress.level).toBe(25);
  });
});

function createQuestion(id: string, type: Question['type'], correctAnswer: string): Question {
  return {
    id,
    year: '114',
    category: '中等學校',
    subject: '教育理念與實務',
    questionNumber: '1',
    type,
    score: 2,
    group: '',
    learningTheme: '教育哲學',
    knowledgeNode: '教育哲學',
    stem: '題幹',
    correctAnswer,
  };
}

function createRecord(
  questionId: string,
  overrides: Partial<LearningRecord> = {},
): LearningRecord {
  return {
    ...createLearningRecord(questionId),
    ...overrides,
  };
}
