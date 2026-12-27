// 問候語依本地時間判定時段（產品行為）；本檔案的測試時間以 +08:00 撰寫，
// 故固定測試程序時區為 Asia/Taipei，避免在 UTC 的 CI 機器上因時段不同而失敗。
// @ts-expect-error 本專案未包含 Node 型別；此行只在測試程序內固定時區。
process.env.TZ = 'Asia/Taipei';

import { describe, expect, it } from 'vitest';
import type { LearningRecord } from '../types/LearningRecord';
import type { LearningTheme } from '../types/LearningTheme';
import type { PracticeSession } from '../types/PracticeSession';
import type { Question } from '../types/question';
import { CHOICE_QUESTION_TYPE } from './questionBankFields';
import { createLearningRecord, updateLearningRecord } from './learningEngine';
import {
  buildTodayViewModel,
  getDailyMotto,
  getGreeting,
  getLearningJourney,
  getThemeLearningStats,
  getTodayFocus,
  getTodayRecommendation,
  selectLeastPracticedTheme,
  selectRelativelyHighWrongTheme,
} from './todayEngine';

const questions: Question[] = [
  createQuestion('q1', '教育理念與實務', '性別教育'),
  createQuestion('q2', '教育理念與實務', '性別教育'),
  createQuestion('q3', '課程教學與評量', '形成性評量'),
  createQuestion('q4', '學習者發展與適性輔導', '認知策略'),
];

const themes: LearningTheme[] = [
  createTheme('theme-a', '教育理念與實務', '性別教育', ['q1', 'q2'], 2),
  createTheme('theme-b', '課程教學與評量', '形成性評量', ['q3'], 1),
  createTheme('theme-c', '學習者發展與適性輔導', '認知策略', ['q4'], 3),
];

describe('todayEngine', () => {
  it('returns greeting by day period and falls back to Jarvis', () => {
    expect(getGreeting('Allen', new Date('2026-07-06T08:00:00+08:00'))).toBe('Good Morning, Allen.');
    expect(getGreeting('Allen', new Date('2026-07-06T13:00:00+08:00'))).toBe('Good Afternoon, Allen.');
    expect(getGreeting('Allen', new Date('2026-07-06T20:00:00+08:00'))).toBe('Good Evening, Allen.');
    expect(getGreeting('', new Date('2026-07-06T08:00:00+08:00'))).toBe('Good Morning, Jarvis.');
  });

  it('returns one Today focus from least practiced themes', () => {
    const records: LearningRecord[] = [
      createRecord('q1', 3, 0, 4),
      createRecord('q2', 3, 0, 4),
      createRecord('q3', 1, 0, 3),
    ];
    const focus = getTodayFocus(questions, records, themes, () => 0);

    expect(focus).not.toBeNull();
    expect(focus?.learningThemeName).toBe('認知策略');
    expect(focus?.reason).toBe('尚未練習');
  });

  it('uses lower familiarity and then higher wrong count when practice counts tie', () => {
    const tiedThemes = [
      createTheme('theme-a', '教育理念與實務', '主題甲', ['q1'], 3),
      createTheme('theme-b', '課程教學與評量', '主題乙', ['q3'], 1),
    ];
    const records: LearningRecord[] = [createRecord('q1', 1, 0, 3), createRecord('q3', 1, 0, 1)];
    const focus = getTodayFocus(questions, records, tiedThemes, () => 0);

    expect(focus?.learningThemeName).toBe('主題乙');
    expect(focus?.reason).toBe('目前練習次數最少');
  });

  it('can select another low-practice focus candidate with injected randomness', () => {
    const focus = getTodayFocus(questions, [], themes, () => 0.99);

    expect(focus?.learningThemeName).toBe('認知策略');
  });

  it('selects Today recommendation from relatively high wrong-count themes', () => {
    const recommendationThemes = [
      createTheme('theme-a', '教育理念與實務', '性別教育', ['q1'], 2),
      createTheme('theme-b', '課程教學與評量', '形成性評量', ['q3'], 2),
      createTheme('theme-c', '學習者發展與適性輔導', '認知策略', ['q4'], 2),
    ];
    const records: LearningRecord[] = [
      createRecord('q1', 0, 8, 2),
      createRecord('q3', 0, 7, 2),
      createRecord('q4', 0, 6, 2),
    ];

    const firstRecommendation = getTodayRecommendation(null, recommendationThemes, records, () => 0);
    const alternateRecommendation = getTodayRecommendation(null, recommendationThemes, records, () => 0.99);

    expect(firstRecommendation?.title).toBe('優先複習：性別教育');
    expect(firstRecommendation?.description).toBe('這是目前累積錯誤次數較高的學習主題，建議再練習一次。');
    expect(alternateRecommendation?.targetKnowledgeNode).toBe('認知策略');
  });

  it('selects a reasonable recommendation when every wrong count is zero', () => {
    const recommendation = getTodayRecommendation(null, themes, [], () => 0);

    expect(recommendation?.title).toBe('\u5efa\u8b70\u7df4\u7fd2\uff1a\u5f62\u6210\u6027\u8a55\u91cf');
    expect(recommendation?.description).toBe('\u9019\u500b\u4e3b\u984c\u7684\u7df4\u7fd2\u91cf\u6216\u719f\u6089\u5ea6\u4ecd\u6709\u88dc\u5f37\u7a7a\u9593\uff0c\u5efa\u8b70\u5b89\u6392\u4e00\u8f2a\u7df4\u7fd2\u3002');
    expect(recommendation?.targetQuestionIds).toEqual(['q3']);
  });

  it('allows recommendation to be the same theme as Today focus', () => {
    const records: LearningRecord[] = [
      createRecord('q1', 0, 2, 1),
      createRecord('q2', 0, 2, 1),
      createRecord('q3', 10, 1, 3),
    ];
    const focus = getTodayFocus(questions, records, themes, () => 0);
    const recommendation = getTodayRecommendation(focus, themes, records, () => 0);

    expect(focus?.learningThemeName).toBe('認知策略');
    expect(recommendation?.targetKnowledgeNode).toBe('性別教育');
  });

  it('exposes theme learning stats from question records', () => {
    const stats = getThemeLearningStats(themes[0], [createRecord('q1', 2, 3, 2), createRecord('q2', 4, 1, 3)]);

    expect(stats.practiceCount).toBe(10);
    expect(stats.wrongCount).toBe(4);
    expect(stats.averageFamiliarity).toBe(2);
  });

  it('counts ungradable attempts as practice so a theme is not trapped in the unpracticed pool', () => {
    const ungradableRecord: LearningRecord = {
      ...createRecord('q1', 0, 0, 0),
      attempts: [{ attemptedAt: '2026-07-06T00:00:00.000Z', selectedAnswer: 'A', isCorrect: false, isGradable: false }],
    };
    const stats = getThemeLearningStats(themes[0], [ungradableRecord, createRecord('q2', 0, 0, 0)]);

    expect(stats.practiceCount).toBe(1);
    expect(stats.wrongCount).toBe(0);
  });

  it('does not double count gradable attempts in practice count', () => {
    const gradableRecord: LearningRecord = {
      ...createRecord('q1', 2, 3, 2),
      attempts: [
        { attemptedAt: '2026-07-06T00:00:00.000Z', selectedAnswer: 'A', isCorrect: true, isGradable: true },
        { attemptedAt: '2026-07-06T00:01:00.000Z', selectedAnswer: 'B', isCorrect: false, isGradable: true },
      ],
    };
    const stats = getThemeLearningStats(themes[0], [gradableRecord, createRecord('q2', 4, 1, 3)]);

    expect(stats.practiceCount).toBe(10);
  });

  it('adds ungradable attempts on top of gradable answers for mixed records', () => {
    const mixedRecord: LearningRecord = {
      ...createRecord('q1', 1, 0, 3),
      attempts: [
        { attemptedAt: '2026-07-06T00:00:00.000Z', selectedAnswer: 'A', isCorrect: true, isGradable: true },
        { attemptedAt: '2026-07-06T00:01:00.000Z', selectedAnswer: 'B', isCorrect: false, isGradable: false },
        { attemptedAt: '2026-07-06T00:02:00.000Z', selectedAnswer: 'C', isCorrect: false, isGradable: false },
      ],
    };
    const stats = getThemeLearningStats(themes[0], [mixedRecord]);

    expect(stats.practiceCount).toBe(3);
  });

  it('never lets practice count regress when attempts are truncated at the storage cap', () => {
    let record = createLearningRecord('q1');

    for (let index = 0; index < 205; index += 1) {
      record = updateLearningRecord(record, {
        questionId: 'q1',
        selectedAnswer: 'A',
        correctAnswer: '',
        isCorrect: false,
        isGradable: false,
      });
    }

    const afterUngradable = getThemeLearningStats(themes[0], [record]).practiceCount;
    expect(record.attempts).toHaveLength(200);
    expect(afterUngradable).toBe(200);

    for (let index = 0; index < 200; index += 1) {
      record = updateLearningRecord(record, {
        questionId: 'q1',
        selectedAnswer: 'A',
        correctAnswer: 'A',
        isCorrect: true,
        isGradable: true,
      });
    }

    const afterGradable = getThemeLearningStats(themes[0], [record]).practiceCount;
    expect(afterGradable).toBeGreaterThanOrEqual(afterUngradable);
    expect(afterGradable).toBe(200);
  });

  it('keeps an ungradable-only theme out of the unpracticed focus pool after records are reloaded from storage', () => {
    const records: LearningRecord[] = [
      {
        ...createRecord('q1', 0, 0, 0),
        attempts: [{ attemptedAt: '2026-07-06T00:00:00.000Z', selectedAnswer: 'A', isCorrect: false, isGradable: false }],
      },
      createRecord('q3', 1, 0, 3),
    ];
    const reloadedRecords = JSON.parse(JSON.stringify(records)) as LearningRecord[];

    const focus = getTodayFocus(questions, reloadedRecords, themes, () => 0);

    expect(focus?.learningThemeName).toBe('認知策略');
    expect(focus?.reason).toBe('尚未練習');
  });

  it('selectRelativelyHighWrongTheme uses the high-wrong candidate pool', () => {
    const candidates = [
      { theme: themes[0], stats: { practiceCount: 10, wrongCount: 8, averageFamiliarity: 2, lastReviewTime: 0 } },
      { theme: themes[1], stats: { practiceCount: 10, wrongCount: 7, averageFamiliarity: 2, lastReviewTime: 0 } },
      { theme: themes[2], stats: { practiceCount: 10, wrongCount: 6, averageFamiliarity: 2, lastReviewTime: 0 } },
    ];

    expect(selectRelativelyHighWrongTheme(candidates, () => 0.99).theme.name).toBe('認知策略');
  });

  it('includes every low-practice focus candidate instead of only the top three', () => {
    const candidates = [
      createThemeCandidate('focus-a', 'Focus A', 1, 3, 1),
      createThemeCandidate('focus-b', 'Focus B', 1, 2, 0),
      createThemeCandidate('focus-c', 'Focus C', 2, 1, 0),
      createThemeCandidate('focus-d', 'Focus D', 2, 2, 0),
      createThemeCandidate('focus-e', 'Focus E', 2, 3, 0),
    ];

    expect(selectLeastPracticedTheme(candidates, () => 0.999).theme.name).toBe('Focus E');
  });

  it('weights lower-practice focus candidates higher than candidates practiced one more time', () => {
    const candidates = [
      createThemeCandidate('focus-low', 'Focus Low', 1, 3, 0),
      createThemeCandidate('focus-plus-one', 'Focus Plus One', 2, 3, 0),
    ];

    expect(selectLeastPracticedTheme(candidates, () => 0.55).theme.name).toBe('Focus Low');
  });

  it('never selects a practiced focus theme while an unpracticed theme exists', () => {
    const candidates = [
      createThemeCandidate('focus-zero', 'Focus Zero', 0, 4, 0),
      createThemeCandidate('focus-tempting', 'Focus Tempting', 1, 0, 3),
    ];

    for (const randomValue of [0, 0.2, 0.4, 0.6, 0.8, 0.999]) {
      expect(selectLeastPracticedTheme(candidates, () => randomValue).theme.name).toBe('Focus Zero');
    }
  });

  it('selects among unpracticed focus themes by weighted random only', () => {
    const candidates = [
      createThemeCandidate('zero-a', 'Zero A', 0, 1, 0),
      createThemeCandidate('zero-b', 'Zero B', 0, 4, 0),
      createThemeCandidate('practiced', 'Practiced', 5, 0, 5),
    ];

    expect(selectLeastPracticedTheme(candidates, () => 0).theme.name).toBe('Zero A');
    expect(selectLeastPracticedTheme(candidates, () => 0.999).theme.name).toBe('Zero B');
  });

  it('shows a distinct focus reason when the focus was practiced one more time than the least', () => {
    const focusThemes = [
      createTheme('theme-x', '教育理念與實務', '主題 X', ['q1'], 4),
      createTheme('theme-y', '課程教學與評量', '主題 Y', ['q3'], 0),
    ];
    const records: LearningRecord[] = [createRecord('q1', 2, 0, 4), createRecord('q3', 0, 3, 1)];
    const focus = getTodayFocus(questions, records, focusThemes, () => 0.99);

    expect(focus?.learningThemeName).toBe('主題 Y');
    expect(focus?.reason).toBe('目前練習次數較少');
  });

  it('returns null focus when the question bank is empty', () => {
    expect(getTodayFocus([], [], themes, () => 0)).toBeNull();
  });

  it('returns null focus when every theme has only essay questions', () => {
    const essayQuestions: Question[] = [
      { ...createQuestion('qe1', '教育理念與實務', '性別教育'), type: '非選題' },
    ];
    const essayThemes = [createTheme('theme-essay', '教育理念與實務', '性別教育', ['qe1'], 2)];

    expect(getTodayFocus(essayQuestions, [], essayThemes, () => 0)).toBeNull();
  });

  it('keeps focus on unpracticed themes while the recommendation still targets high-wrong themes', () => {
    const records: LearningRecord[] = [
      createRecord('q1', 0, 2, 1),
      createRecord('q2', 0, 2, 1),
      createRecord('q3', 10, 1, 3),
    ];
    const focus = getTodayFocus(questions, records, themes, () => 0.5);
    const recommendation = getTodayRecommendation(focus, themes, records, () => 0);

    expect(focus?.learningThemeName).toBe('認知策略');
    expect(focus?.reason).toBe('尚未練習');
    expect(recommendation?.title).toBe('優先複習：性別教育');
  });

  it('returns the only low-practice candidate when there is one candidate', () => {
    const candidates = [createThemeCandidate('focus-only', 'Focus Only', 0, 4, 0)];

    expect(selectLeastPracticedTheme(candidates, () => 0.999).theme.name).toBe('Focus Only');
  });

  it('keeps focus priority for low practice, low familiarity, and higher wrong counts', () => {
    const candidates = [
      createThemeCandidate('focus-a', 'Focus Strong', 0, 1, 3),
      createThemeCandidate('focus-b', 'Focus Familiar', 0, 1, 0),
      createThemeCandidate('focus-c', 'Focus High', 0, 4, 0),
    ];

    expect(selectLeastPracticedTheme(candidates, () => 0).theme.name).toBe('Focus Strong');
  });

  it('includes every high-wrong recommendation candidate within the threshold', () => {
    const candidates = [
      createThemeCandidate('wrong-a', 'Wrong 10', 6, 3, 10),
      createThemeCandidate('wrong-b', 'Wrong 9', 6, 3, 9),
      createThemeCandidate('wrong-c', 'Wrong 8 A', 6, 1, 8),
      createThemeCandidate('wrong-d', 'Wrong 8 B', 6, 2, 8),
      createThemeCandidate('wrong-e', 'Wrong 8 C', 6, 3, 8),
    ];

    expect(selectRelativelyHighWrongTheme(candidates, () => 0.999).theme.name).toBe('Wrong 8 C');
  });

  it('weights higher wrong-count recommendation candidates more strongly', () => {
    const candidates = [
      createThemeCandidate('wrong-high', 'Wrong High', 6, 3, 10),
      createThemeCandidate('wrong-low', 'Wrong Threshold', 6, 3, 8),
    ];

    expect(selectRelativelyHighWrongTheme(candidates, () => 0.65).theme.name).toBe('Wrong High');
  });

  it('never selects high-wrong recommendation themes outside the wrong-count threshold', () => {
    const candidates = [
      createThemeCandidate('wrong-a', 'Wrong 10', 6, 3, 10),
      createThemeCandidate('wrong-b', 'Wrong 9', 6, 3, 9),
      createThemeCandidate('wrong-c', 'Wrong 8', 6, 3, 8),
      createThemeCandidate('wrong-outside', 'Wrong 7', 0, 1, 7),
    ];

    expect(selectRelativelyHighWrongTheme(candidates, () => 0.999).theme.name).toBe('Wrong 8');
  });

  it('allows every no-wrong recommendation theme to enter the weighted pool', () => {
    const noWrongThemes = [
      createTheme('zero-a', 'education', 'Zero A', ['q1'], 1),
      createTheme('zero-b', 'education', 'Zero B', ['q2'], 2),
      createTheme('zero-c', 'education', 'Zero C', ['q3'], 3),
      createTheme('zero-d', 'education', 'Zero D', ['q4'], 4),
      createTheme('zero-e', 'education', 'Zero E', ['q5'], 5),
    ];
    const recommendation = getTodayRecommendation(null, noWrongThemes, [], () => 0.999);

    expect(recommendation?.targetKnowledgeNode).toBe('Zero E');
    expect(recommendation?.title).toBe('\u5efa\u8b70\u7df4\u7fd2\uff1aZero E');
    expect(recommendation?.description).toBe('\u9019\u500b\u4e3b\u984c\u7684\u7df4\u7fd2\u91cf\u6216\u719f\u6089\u5ea6\u4ecd\u6709\u88dc\u5f37\u7a7a\u9593\uff0c\u5efa\u8b70\u5b89\u6392\u4e00\u8f2a\u7df4\u7fd2\u3002');
  });

  it('weights no-wrong recommendation themes by lower familiarity and lower practice count', () => {
    const candidates = [
      createThemeCandidate('zero-strong', 'Zero Strong', 0, 1, 0),
      createThemeCandidate('zero-weak', 'Zero Weak', 3, 5, 0),
    ];

    expect(selectRelativelyHighWrongTheme(candidates, () => 0.65).theme.name).toBe('Zero Strong');
  });

  it('keeps the same DailyMotto for the same date', () => {
    const morningMotto = getDailyMotto(new Date('2026-07-06T08:00:00+08:00'));
    const eveningMotto = getDailyMotto(new Date('2026-07-06T21:00:00+08:00'));

    expect(morningMotto).toEqual(eveningMotto);
  });

  it('builds TodayViewModel with focus, journey, and recommendation', () => {
    const records: LearningRecord[] = [createRecord('q1', 1, 1, 2)];
    const viewModel = buildTodayViewModel({
      questions,
      learningRecords: records,
      practiceSessions: [createSession()],
      knowledgeNodes: [],
      learningThemes: themes,
      learningInsights: [],
      recommendations: [],
      displayName: 'Jarvis',
      date: new Date('2026-07-06T20:00:00+08:00'),
      random: () => 0,
    });

    expect(viewModel.greeting).toBe('Good Evening, Jarvis.');
    expect(viewModel.focus).not.toBeNull();
    expect(viewModel.journey.answeredToday).toBe(1);
    expect(viewModel.recommendation).not.toBeNull();
  });

  it('returns one Learning Journey model for today', () => {
    const journey = getLearningJourney([createSession()], themes, new Date('2026-07-06T12:00:00+08:00'));

    expect(journey.items.length).toBeGreaterThan(0);
    expect(journey.answeredToday).toBe(1);
  });

  it('keeps existing choice-only journey statistics unchanged', () => {
    const journey = getLearningJourney([createSession()], themes, new Date('2026-07-06T12:00:00+08:00'));

    expect(journey.answeredToday).toBe(1);
    expect(journey.correctToday).toBe(1);
    expect(journey.wrongToday).toBe(0);
    expect(journey.accuracyToday).toBe(100);
    expect(journey.items).toEqual([
      expect.objectContaining({ label: '今日作答', value: '1 題' }),
      expect.objectContaining({ label: '選擇題正確率', value: '+100%' }),
    ]);
  });

  it('counts completed essay practice without showing not-started state', () => {
    const journey = getLearningJourney([createEssaySession(['q4'])], themes, new Date('2026-07-06T12:00:00+08:00'));

    expect(journey.answeredToday).toBe(1);
    expect(journey.correctToday).toBe(0);
    expect(journey.wrongToday).toBe(0);
    expect(journey.accuracyToday).toBe(0);
    expect(journey.items).toEqual([
      expect.objectContaining({ label: '今日作答', value: '1 題' }),
      expect.objectContaining({ label: '練習類型', value: '非選題' }),
    ]);
    expect(journey.items.some((item) => item.label === '尚未開始')).toBe(false);
    expect(journey.items.some((item) => item.label.includes('正確率'))).toBe(false);
  });

  it('keeps essay practice out of choice accuracy denominator', () => {
    const choiceSession = createSession({
      correctCount: 2,
      wrongCount: 1,
      answers: [
        { questionId: 'q1', selectedAnswer: 'A', correctAnswer: 'A', isCorrect: true },
        { questionId: 'q2', selectedAnswer: 'A', correctAnswer: 'A', isCorrect: true },
        { questionId: 'q3', selectedAnswer: 'B', correctAnswer: 'A', isCorrect: false },
      ],
      questionIds: ['q1', 'q2', 'q3'],
      totalQuestions: 3,
    });
    const essaySession = createEssaySession(['q4', 'q5']);
    const journey = getLearningJourney([choiceSession, essaySession], themes, new Date('2026-07-06T12:00:00+08:00'));

    expect(journey.answeredToday).toBe(5);
    expect(journey.correctToday).toBe(2);
    expect(journey.wrongToday).toBe(1);
    expect(journey.accuracyToday).toBe(67);
    expect(journey.items).toEqual([
      expect.objectContaining({ label: '今日作答', value: '5 題' }),
      expect.objectContaining({ label: '選擇題正確率', value: '+67%' }),
      expect.objectContaining({ label: '其中非選題', value: '2 題' }),
    ]);
  });

  it('does not count an essay session until an essay answer is submitted', () => {
    const journey = getLearningJourney(
      [createEssaySession([], { questionIds: ['q4'], totalQuestions: 1 })],
      themes,
      new Date('2026-07-06T12:00:00+08:00'),
    );

    expect(journey.answeredToday).toBe(0);
    expect(journey.items).toEqual([
      expect.objectContaining({
        label: '尚未開始',
        value: '完成一題練習後，JLS 會在這裡整理今日學習軌跡。',
      }),
    ]);
  });
});

function createQuestion(id: string, subject: string, learningTheme: string): Question {
  return {
    id,
    year: '113',
    category: 'teacher',
    subject,
    questionNumber: id,
    type: CHOICE_QUESTION_TYPE,
    score: 2,
    group: learningTheme,
    learningTheme,
    knowledgeNode: learningTheme,
    stem: '題幹',
    optionA: 'A',
    optionB: 'B',
    optionC: 'C',
    optionD: 'D',
    correctAnswer: 'A',
  };
}

function createTheme(
  id: string,
  subject: string,
  name: string,
  questionIds: string[],
  averageFamiliarity: number,
): LearningTheme {
  return {
    id,
    subject,
    name,
    questionIds,
    knowledgeNodeIds: questionIds.map((questionId) => `${questionId}-node`),
    questionCount: questionIds.length,
    choiceQuestionCount: questionIds.length,
    essayQuestionCount: 0,
    wrongCount: 0,
    answeredCount: questionIds.length,
    averageFamiliarity,
    familiarityRecordCount: questionIds.length,
  };
}

function createThemeCandidate(
  id: string,
  name: string,
  practiceCount: number,
  averageFamiliarity: number,
  wrongCount: number,
): { theme: LearningTheme; stats: ReturnType<typeof getThemeLearningStats> } {
  return {
    theme: createTheme(id, 'education', name, [id + '-q'], averageFamiliarity),
    stats: {
      practiceCount,
      wrongCount,
      averageFamiliarity,
      lastReviewTime: 0,
    },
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
    lastReview: '2026-07-01T00:00:00.000Z',
    viewedAI: false,
  };
}

function createSession(overrides: Partial<PracticeSession> = {}): PracticeSession {
  return {
    id: 'session-1',
    startTime: '2026-07-06T09:00:00.000Z',
    totalQuestions: 1,
    correctCount: 1,
    wrongCount: 0,
    accuracy: 100,
    durationSeconds: 60,
    questionType: CHOICE_QUESTION_TYPE,
    questionIds: ['q1'],
    currentIndex: 0,
    answers: [
      {
        questionId: 'q1',
        selectedAnswer: 'A',
        correctAnswer: 'A',
        isCorrect: true,
      },
    ],
    status: 'completed',
    ...overrides,
  };
}

function createEssaySession(completedEssayQuestionIds: string[], overrides: Partial<PracticeSession> = {}): PracticeSession {
  return {
    ...createSession({
      id: 'essay-session',
      totalQuestions: Math.max(completedEssayQuestionIds.length, 1),
      correctCount: 0,
      wrongCount: 0,
      accuracy: 0,
      questionIds: completedEssayQuestionIds.length > 0 ? completedEssayQuestionIds : ['q4'],
      answers: [],
      completedEssayQuestionIds,
      completedEssayCount: completedEssayQuestionIds.length,
      ...overrides,
    }),
  };
}
