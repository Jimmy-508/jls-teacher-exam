import { describe, expect, it } from 'vitest';
import { buildKnowledgeNodes as buildKnowledgeNodesFromInsight } from './insightEngine';
import { buildKnowledgeNodes, calculateWrongRate, detectWeakKnowledgeNodes } from './knowledgeService';
import { calculateLearningProfile } from './learningEngine';
import { buildLearningThemes, calculateThemeErrorRate, detectWeakLearningThemes } from './learningThemeService';
import { CHOICE_QUESTION_TYPE, ESSAY_QUESTION_TYPE } from './questionBankFields';
import type { LearningRecord } from '../types/LearningRecord';
import type { Question } from '../types/question';

// A 案裁示：平均熟悉度只計「已作答的選擇題」。
// 已答錯（熟悉度 0）計入；未作答的選擇題、非選題不計入；
// 無合格紀錄 = 尚未評估（familiarityRecordCount = 0），不是熟悉度為零。
describe('familiarity average consistency (A-case definition)', () => {
  it('counts only answered choice questions in a mixed theme', () => {
    const questions = [
      createQuestion('q1', CHOICE_QUESTION_TYPE),
      createQuestion('q2', CHOICE_QUESTION_TYPE),
      createQuestion('q3', CHOICE_QUESTION_TYPE),
      createQuestion('q4', ESSAY_QUESTION_TYPE),
      createQuestion('q5', ESSAY_QUESTION_TYPE),
    ];
    const records = [
      createRecord('q1', 2, 0, 3), // 已作答選擇題，熟悉度 3
      createRecord('q2', 0, 2, 0), // 全部答錯的選擇題，熟悉度 0 → 仍計入
      createRecord('q3', 0, 0, 0), // 有紀錄但未作答的選擇題 → 不計入
      createRecord('q4', 0, 0, 0), // 非選題紀錄 → 不計入
      // q5 非選題，無紀錄
    ];

    const theme = buildLearningThemes(questions, records)[0];

    expect(theme.familiarityRecordCount).toBe(2);
    expect(theme.averageFamiliarity).toBe(1.5);
  });

  it('treats a theme with no qualified records as not yet assessed', () => {
    const questions = [createQuestion('q1', CHOICE_QUESTION_TYPE), createQuestion('q2', ESSAY_QUESTION_TYPE)];
    const records = [createRecord('q1', 0, 0, 0), createRecord('q2', 0, 0, 0)];

    const theme = buildLearningThemes(questions, records)[0];

    expect(theme.familiarityRecordCount).toBe(0);
    expect(theme.averageFamiliarity).toBe(0);
  });

  it('distinguishes all-wrong (assessed, average 0) from not yet assessed', () => {
    const questions = [createQuestion('q1', CHOICE_QUESTION_TYPE), createQuestion('q2', CHOICE_QUESTION_TYPE)];
    const records = [createRecord('q1', 0, 1, 0), createRecord('q2', 0, 3, 0)];

    const theme = buildLearningThemes(questions, records)[0];

    expect(theme.familiarityRecordCount).toBe(2);
    expect(theme.averageFamiliarity).toBe(0);
  });

  it('matches the ruling example: 10 choice questions at familiarity 3 plus 10 practiced essays stay at 3', () => {
    const questions: Question[] = [];
    const records: LearningRecord[] = [];

    for (let index = 1; index <= 10; index += 1) {
      questions.push(createQuestion('c' + index, CHOICE_QUESTION_TYPE));
      records.push(createRecord('c' + index, 3, 0, 3));
    }
    for (let index = 1; index <= 10; index += 1) {
      questions.push(createQuestion('e' + index, ESSAY_QUESTION_TYPE));
      records.push(createRecord('e' + index, 0, 0, 0));
    }

    const theme = buildLearningThemes(questions, records)[0];

    expect(theme.familiarityRecordCount).toBe(10);
    expect(theme.averageFamiliarity).toBe(3);
  });

  it('keeps themes, knowledge nodes, insights, and the learning profile on the same definition', () => {
    const questions = [
      createQuestion('q1', CHOICE_QUESTION_TYPE),
      createQuestion('q2', CHOICE_QUESTION_TYPE),
      createQuestion('q3', CHOICE_QUESTION_TYPE),
      createQuestion('q4', ESSAY_QUESTION_TYPE),
    ];
    const records = [
      createRecord('q1', 2, 0, 3),
      createRecord('q2', 0, 2, 0),
      createRecord('q3', 0, 0, 0),
      createRecord('q4', 0, 0, 0),
    ];

    const theme = buildLearningThemes(questions, records)[0];
    const nodeFromService = buildKnowledgeNodes(questions, records)[0];
    const nodeFromInsight = buildKnowledgeNodesFromInsight(questions, records)[0];
    const profile = calculateLearningProfile(records, undefined, questions);

    expect(theme.averageFamiliarity).toBe(1.5);
    expect(nodeFromService.averageFamiliarity).toBe(theme.averageFamiliarity);
    expect(nodeFromInsight.averageFamiliarity).toBe(theme.averageFamiliarity);
    expect(profile.averageFamiliarity).toBe(theme.averageFamiliarity);
    expect(nodeFromService.familiarityRecordCount).toBe(2);
    expect(nodeFromInsight.familiarityRecordCount).toBe(2);
  });
});

describe('weak detection after the closing fixes', () => {
  it('flags an all-wrong theme even when diluted by many unanswered and essay questions', () => {
    const questions: Question[] = [];
    const records: LearningRecord[] = [];

    for (let index = 1; index <= 5; index += 1) {
      questions.push(createQuestion('c' + index, CHOICE_QUESTION_TYPE));
      records.push(createRecord('c' + index, 0, 1, 0));
    }
    for (let index = 1; index <= 15; index += 1) {
      questions.push(createQuestion('e' + index, ESSAY_QUESTION_TYPE));
    }

    const theme = buildLearningThemes(questions, records)[0];

    expect(theme.wrongCount).toBe(5);
    expect(theme.answeredCount).toBe(5);
    expect(calculateThemeErrorRate(theme)).toBe(1);
    expect(detectWeakLearningThemes([theme])).toHaveLength(1);
  });

  it('flags an all-wrong knowledge node with the same definition in both node builders', () => {
    const questions: Question[] = [];
    const records: LearningRecord[] = [];

    for (let index = 1; index <= 5; index += 1) {
      questions.push(createQuestion('c' + index, CHOICE_QUESTION_TYPE));
      records.push(createRecord('c' + index, 0, 1, 0));
    }
    for (let index = 1; index <= 15; index += 1) {
      questions.push(createQuestion('e' + index, ESSAY_QUESTION_TYPE));
    }

    const nodeFromService = buildKnowledgeNodes(questions, records)[0];
    const nodeFromInsight = buildKnowledgeNodesFromInsight(questions, records)[0];

    expect(calculateWrongRate(nodeFromService)).toBe(1);
    expect(calculateWrongRate(nodeFromInsight)).toBe(1);
    expect(detectWeakKnowledgeNodes([nodeFromService])).toHaveLength(1);
    expect(detectWeakKnowledgeNodes([nodeFromInsight])).toHaveLength(1);
  });

  it('does not flag themes or nodes with no qualified answers at all', () => {
    const questions = [createQuestion('q1', CHOICE_QUESTION_TYPE), createQuestion('q2', ESSAY_QUESTION_TYPE)];
    const records = [createRecord('q1', 0, 0, 0), createRecord('q2', 0, 0, 0)];

    const theme = buildLearningThemes(questions, records)[0];
    const node = buildKnowledgeNodes(questions, records)[0];

    expect(calculateThemeErrorRate(theme)).toBe(0);
    expect(calculateWrongRate(node)).toBe(0);
    expect(detectWeakLearningThemes([theme])).toHaveLength(0);
    expect(detectWeakKnowledgeNodes([node])).toHaveLength(0);
  });

  it('counts repeated answers of one question once, with its current familiarity', () => {
    const questions = [createQuestion('q1', CHOICE_QUESTION_TYPE)];
    const records = [createRecord('q1', 3, 1, 2)];

    const theme = buildLearningThemes(questions, records)[0];

    expect(theme.familiarityRecordCount).toBe(1);
    expect(theme.averageFamiliarity).toBe(2);
    expect(theme.answeredCount).toBe(4);
    expect(calculateThemeErrorRate(theme)).toBe(0.25);
  });

  it('keeps the previous average for answered-choice-only data and never lowers it for mixed data', () => {
    const answeredOnlyQuestions = [createQuestion('q1', CHOICE_QUESTION_TYPE), createQuestion('q2', CHOICE_QUESTION_TYPE)];
    const answeredOnlyRecords = [createRecord('q1', 2, 0, 3), createRecord('q2', 0, 1, 1)];
    const previousAverage = (3 + 1) / 2;

    expect(buildLearningThemes(answeredOnlyQuestions, answeredOnlyRecords)[0].averageFamiliarity).toBe(previousAverage);

    const mixedQuestions = [
      ...answeredOnlyQuestions,
      createQuestion('q3', CHOICE_QUESTION_TYPE),
      createQuestion('q4', ESSAY_QUESTION_TYPE),
    ];
    const mixedRecords = [...answeredOnlyRecords, createRecord('q3', 0, 0, 0), createRecord('q4', 0, 0, 0)];
    const dilutedPreviousAverage = (3 + 1 + 0 + 0) / 4;

    expect(buildLearningThemes(mixedQuestions, mixedRecords)[0].averageFamiliarity).toBeGreaterThan(dilutedPreviousAverage);
  });

  it('excludes unanswered and essay records from the profile average even without question metadata', () => {
    const records = [createRecord('q1', 2, 0, 3), createRecord('q2', 0, 0, 0), createRecord('q3', 0, 0, 0)];

    expect(calculateLearningProfile(records).averageFamiliarity).toBe(3);
  });
});

function createQuestion(id: string, type: Question['type']): Question {
  return {
    id,
    year: '113',
    category: '國小',
    subject: '教育理念與實務',
    questionNumber: id,
    type,
    score: 2,
    group: '主題甲',
    learningTheme: '主題甲',
    knowledgeNode: '節點甲',
    stem: '題幹',
    optionA: 'A',
    optionB: 'B',
    optionC: 'C',
    optionD: 'D',
    correctAnswer: 'A',
  };
}

function createRecord(questionId: string, correctCount: number, wrongCount: number, familiarity: number): LearningRecord {
  return {
    id: questionId,
    learningTheme: '',
    knowledgeNode: '',
    mastery: familiarity * 25,
    masteredCount: 0,
    missingCount: 0,
    recentMissing: [],
    updatedAt: '2026-07-06T00:00:00.000Z',
    questionId,
    lastAnswer: 'A',
    lastCorrect: wrongCount === 0,
    correctCount,
    wrongCount,
    familiarity,
    reviewCount: correctCount + wrongCount,
    viewedAI: false,
  };
}
