import { describe, expect, it } from 'vitest';
import {
  calculateFamiliarity,
  calculateQuestionStatus,
  createPracticeSession,
  createLearningRecord,
  ensureTotalWrongCount,
  updateLearningRecord,
  updatePracticeSessionAnswer,
} from './learningEngine';
import type { PracticeAnswer } from '../types/question';

describe('learningEngine', () => {
  it('keeps familiarity inside 0 to 4', () => {
    expect(calculateFamiliarity(0, false)).toBe(0);
    expect(calculateFamiliarity(4, true)).toBe(4);
    expect(calculateFamiliarity(2, true)).toBe(3);
    expect(calculateFamiliarity(2, false)).toBe(1);
  });

  it('updates learning record after answering', () => {
    const answer: PracticeAnswer = {
      questionId: 'q1',
      selectedAnswer: 'A',
      correctAnswer: 'A',
      isCorrect: true,
    };
    const record = updateLearningRecord(createLearningRecord('q1'), answer);

    expect(record.correctCount).toBe(1);
    expect(record.wrongCount).toBe(0);
    expect(record.familiarity).toBe(1);
    expect(record.reviewCount).toBe(1);
    expect(record.attempts).toEqual([
      expect.objectContaining({
        selectedAnswer: 'A',
        isCorrect: true,
      }),
    ]);
  });

  it('keeps recent attempt history after multiple answers', () => {
    const firstRecord = updateLearningRecord(createLearningRecord('q1'), {
      questionId: 'q1',
      selectedAnswer: 'A',
      correctAnswer: 'B',
      isCorrect: false,
    });
    const secondRecord = updateLearningRecord(firstRecord, {
      questionId: 'q1',
      selectedAnswer: 'B',
      correctAnswer: 'B',
      isCorrect: true,
    });

    expect(secondRecord.attempts?.map((attempt) => attempt.selectedAnswer)).toEqual(['A', 'B']);
    expect(secondRecord.attempts?.map((attempt) => attempt.isCorrect)).toEqual([false, true]);
  });

  it('records ungradable answers without changing score or wrong counters', () => {
    const previousRecord = {
      ...createLearningRecord('q1'),
      correctCount: 2,
      wrongCount: 3,
      familiarity: 2,
      lastCorrect: true,
      reviewCount: 5,
    };

    const record = updateLearningRecord(previousRecord, {
      questionId: 'q1',
      selectedAnswer: 'A',
      correctAnswer: '',
      isCorrect: false,
      isGradable: false,
    });

    expect(record.correctCount).toBe(2);
    expect(record.wrongCount).toBe(3);
    expect(record.familiarity).toBe(2);
    expect(record.lastCorrect).toBe(true);
    expect(record.reviewCount).toBe(6);
    expect(record.lastAnswer).toBe('A');
    expect(record.attempts?.[record.attempts.length - 1]).toEqual(
      expect.objectContaining({
        selectedAnswer: 'A',
        isCorrect: false,
        isGradable: false,
      }),
    );
  });

  it('excludes ungradable answers from practice session scoring', () => {
    const session = createPracticeSession(['q1']);
    const updatedSession = updatePracticeSessionAnswer(session, {
      questionId: 'q1',
      selectedAnswer: 'A',
      correctAnswer: '',
      isCorrect: false,
      isGradable: false,
    });

    expect(updatedSession.correctCount).toBe(0);
    expect(updatedSession.wrongCount).toBe(0);
    expect(updatedSession.accuracy).toBe(0);
    expect(updatedSession.status).toBe('completed');
    expect(updatedSession.answers[0].isGradable).toBe(false);
  });

  it('accumulates totalWrongCount on gradable wrong answers only', () => {
    const wrongAnswer: PracticeAnswer = {
      questionId: 'q1',
      selectedAnswer: 'A',
      correctAnswer: 'B',
      isCorrect: false,
    };
    const correctAnswer: PracticeAnswer = {
      questionId: 'q1',
      selectedAnswer: 'B',
      correctAnswer: 'B',
      isCorrect: true,
    };

    const afterWrong = updateLearningRecord(createLearningRecord('q1'), wrongAnswer);
    expect(afterWrong.totalWrongCount).toBe(1);
    expect(afterWrong.wrongCount).toBe(1);

    const afterCorrect = updateLearningRecord(afterWrong, correctAnswer);
    expect(afterCorrect.totalWrongCount).toBe(1);

    const afterSecondWrong = updateLearningRecord(afterCorrect, wrongAnswer);
    expect(afterSecondWrong.totalWrongCount).toBe(2);

    const afterUngradable = updateLearningRecord(afterSecondWrong, {
      questionId: 'q1',
      selectedAnswer: 'A',
      correctAnswer: '',
      isCorrect: false,
      isGradable: false,
    });
    expect(afterUngradable.totalWrongCount).toBe(2);
    expect(afterUngradable.wrongCount).toBe(2);
  });

  it('keeps totalWrongCount when wrongCount is later cleared by wrong-elimination bookkeeping', () => {
    // 錯題消除在 persistAnswer 層把 wrongCount 清零；totalWrongCount 是不同欄位，不受影響。
    const record = {
      ...createLearningRecord('q1'),
      correctCount: 1,
      wrongCount: 0,
      totalWrongCount: 3,
    };

    const next = updateLearningRecord(record, {
      questionId: 'q1',
      selectedAnswer: 'A',
      correctAnswer: 'B',
      isCorrect: false,
    });

    expect(next.wrongCount).toBe(1);
    expect(next.totalWrongCount).toBe(4);
  });

  it('initializes totalWrongCount from wrongCount for legacy records (migration, idempotent)', () => {
    const legacy = { ...createLearningRecord('q1'), correctCount: 1, wrongCount: 3 };
    delete (legacy as Partial<typeof legacy>).totalWrongCount;

    const migrated = ensureTotalWrongCount(legacy);
    expect(migrated.totalWrongCount).toBe(3);
    expect(ensureTotalWrongCount(migrated)).toBe(migrated);

    // 遷移也會在下一次作答寫入時自動發生。
    const answered = updateLearningRecord(legacy, {
      questionId: 'q1',
      selectedAnswer: 'A',
      correctAnswer: 'B',
      isCorrect: false,
    });
    expect(answered.totalWrongCount).toBe(4);

    const answeredCorrectly = updateLearningRecord(legacy, {
      questionId: 'q1',
      selectedAnswer: 'B',
      correctAnswer: 'B',
      isCorrect: true,
    });
    expect(answeredCorrectly.totalWrongCount).toBe(3);
  });

  it('creates new records with totalWrongCount 0', () => {
    expect(createLearningRecord('q1').totalWrongCount).toBe(0);
  });

  it('calculates question status', () => {
    expect(calculateQuestionStatus(undefined)).toBe('NeverSeen');
    expect(calculateQuestionStatus({ ...createLearningRecord('q1'), reviewCount: 1, familiarity: 4 })).toBe(
      'Mastered',
    );
  });
});
