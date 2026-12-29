import { describe, expect, it } from 'vitest';
import {
  calculateExperienceLevel,
  calculateExperienceProgress,
  calculateLevelThresholdXp,
  calculateQuestionXp,
  isGradableChoiceQuestion,
  MAX_EXPERIENCE_LEVEL,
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
    expect(allWrong.level).toBe(0);
    expect(allWrong.levelProgressPercent).toBe(0);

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
    // 曲線等級：floor(100 × √(5/12)) = 64；本級進度 =(5 − T(64)) ÷ (T(65) − T(64))。
    expect(progress.level).toBe(64);
    expect(progress.levelProgressPercent).toBeCloseTo(((5 - 4.9152) / (5.07 - 4.9152)) * 100, 6);
  });

  it('computes the curve level against the whole gradable choice bank', () => {
    const questions = [createQuestion('q1', CHOICE_QUESTION_TYPE, 'A'), createQuestion('q2', CHOICE_QUESTION_TYPE, 'D')];
    const records = [createRecord('q1', { correctCount: 4 }), createRecord('q2', { correctCount: 2 })];

    const progress = calculateExperienceProgress(questions, records);

    expect(progress.earnedXp).toBe(6);
    expect(progress.totalXp).toBe(8);
    // floor(100 × √(6/8)) = 86；本級進度 =(6 − 5.9168) ÷ (6.0552 − 5.9168)。
    expect(progress.level).toBe(86);
    expect(progress.levelProgressPercent).toBeCloseTo(((6 - 5.9168) / (6.0552 - 5.9168)) * 100, 6);
  });

  it('returns zero progress when the bank has no gradable choice questions', () => {
    const progress = calculateExperienceProgress([createQuestion('e1', ESSAY_QUESTION_TYPE, '')], []);

    expect(progress).toEqual({ earnedXp: 0, totalXp: 0, level: 0, levelProgressPercent: 0 });
  });

  it('keeps earned XP (curve level may dip) when the question bank grows', () => {
    const before = calculateExperienceProgress(
      [createQuestion('q1', CHOICE_QUESTION_TYPE, 'A')],
      [createRecord('q1', { correctCount: 2 })],
    );
    const after = calculateExperienceProgress(
      [createQuestion('q1', CHOICE_QUESTION_TYPE, 'A'), createQuestion('q2', CHOICE_QUESTION_TYPE, 'A')],
      [createRecord('q1', { correctCount: 2 })],
    );

    // 曲線：2/4 → floor(100×√0.5) = 70；2/8 → floor(100×√0.25) = 50。已解鎖不退由觀景窗 max 機制守住。
    expect(before.level).toBe(70);
    expect(after.level).toBe(50);
    expect(after.earnedXp).toBe(before.earnedXp);
  });
});

describe('quadratic level curve （遞增曲線）', () => {
  it('defines thresholds as total × (n/100)² and strictly increasing', () => {
    expect(calculateLevelThresholdXp(0, 10_000)).toBe(0);
    expect(calculateLevelThresholdXp(1, 10_000)).toBe(1);
    expect(calculateLevelThresholdXp(50, 10_000)).toBe(2_500);
    expect(calculateLevelThresholdXp(MAX_EXPERIENCE_LEVEL, 10_000)).toBe(10_000);

    let previous = -1;
    for (let level = 0; level <= MAX_EXPERIENCE_LEVEL; level += 1) {
      const threshold = calculateLevelThresholdXp(level, 10_000);
      expect(threshold).toBeGreaterThan(previous);
      previous = threshold;
    }
  });

  it('reaches level 1 with a single XP in a 10,000 pool and level 100 only when full', () => {
    expect(calculateExperienceLevel(0, 10_000)).toBe(0);
    expect(calculateExperienceLevel(1, 10_000)).toBe(1);
    expect(calculateExperienceLevel(9_999, 10_000)).toBe(99);
    expect(calculateExperienceLevel(10_000, 10_000)).toBe(100);
  });

  it('matches the reference thresholds of the live 11,288 pool', () => {
    const total = 11_288;
    expect(calculateExperienceLevel(1, total)).toBe(0);
    expect(calculateExperienceLevel(2, total)).toBe(1);
    expect(calculateExperienceLevel(28, total)).toBe(4);
    expect(calculateExperienceLevel(29, total)).toBe(5);
    expect(calculateExperienceLevel(112, total)).toBe(9);
    expect(calculateExperienceLevel(113, total)).toBe(10);
    expect(calculateExperienceLevel(2_821, total)).toBe(49);
    expect(calculateExperienceLevel(2_822, total)).toBe(50);
    expect(calculateExperienceLevel(9_143, total)).toBe(89);
    expect(calculateExperienceLevel(9_144, total)).toBe(90);
    expect(calculateExperienceLevel(11_287, total)).toBe(99);
    expect(calculateExperienceLevel(11_288, total)).toBe(100);
  });

  it('returns level 0 (never NaN) when the pool is empty', () => {
    expect(calculateExperienceLevel(0, 0)).toBe(0);
    expect(calculateExperienceLevel(10, 0)).toBe(0);
    expect(Number.isNaN(calculateExperienceLevel(10, 0))).toBe(false);
  });

  it('measures within-level progress toward the next level', () => {
    const questions = Array.from({ length: 2_500 }, (_, index) =>
      createQuestion(`q${index}`, CHOICE_QUESTION_TYPE, 'A'),
    );
    const atThreshold = calculateExperienceProgress(questions, [
      ...Array.from({ length: 625 }, (_, index) => createRecord(`q${index}`, { correctCount: 4 })),
    ]);
    // 625 題 × 4 = 2,500 XP = T(50)：恰在門檻上，等級 50、本級進度 0。
    expect(atThreshold.earnedXp).toBe(2_500);
    expect(atThreshold.level).toBe(50);
    expect(atThreshold.levelProgressPercent).toBe(0);

    const oneMore = calculateExperienceProgress(questions, [
      ...Array.from({ length: 625 }, (_, index) => createRecord(`q${index}`, { correctCount: 4 })),
      createRecord('q625', { correctCount: 1 }),
    ]);
    // 2,501 XP：本級進度 = 1 ÷ (T(51) − T(50)) = 1/101。
    expect(oneMore.level).toBe(50);
    expect(oneMore.levelProgressPercent).toBeCloseTo(100 / 101, 6);

    const full = calculateExperienceProgress(questions, [
      ...Array.from({ length: 2_500 }, (_, index) => createRecord(`q${index}`, { correctCount: 4 })),
    ]);
    expect(full.level).toBe(100);
    expect(full.levelProgressPercent).toBe(100);
  });

  it('shows visible bar movement from the very first XP (early levels are cheap)', () => {
    const questions = Array.from({ length: 2_822 }, (_, index) =>
      createQuestion(`q${index}`, CHOICE_QUESTION_TYPE, 'A'),
    );
    const first = calculateExperienceProgress(questions, [createRecord('q0', { correctCount: 1 })]);

    expect(first.totalXp).toBe(11_288);
    expect(first.level).toBe(0);
    // 第 1 點 XP 就走完 Lv.0 的 1 ÷ 1.1288 ≈ 88.6%。
    expect(first.levelProgressPercent).toBeGreaterThan(80);
  });

  it('regression: 802 XP in the live-size bank is Lv. 26 under the curve (was Lv. 7 linear)', () => {
    const questions = Array.from({ length: 2_822 }, (_, index) =>
      createQuestion(`q${index}`, CHOICE_QUESTION_TYPE, 'A'),
    );
    const records = [
      ...Array.from({ length: 200 }, (_, index) => createRecord(`q${index}`, { correctCount: 4 })),
      createRecord('q200', { correctCount: 2 }),
    ];

    const progress = calculateExperienceProgress(questions, records);

    expect(progress.earnedXp).toBe(802);
    expect(progress.totalXp).toBe(11_288);
    expect(progress.level).toBe(26);
    expect(progress.levelProgressPercent).toBeCloseTo(65.07, 1);
    expect(calculateExperienceLevel(802, 11_288)).toBe(26);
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
