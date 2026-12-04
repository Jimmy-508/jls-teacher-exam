// @vitest-environment jsdom
import { act, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ProgressBar from '../components/ProgressBar';
import { applyAppearanceSettings, initializeAppearanceSettings } from '../services/appearanceService';
import { loadQuestions } from '../services/csvService';
import { ACTIVE_PRACTICE_SESSION_STORAGE_KEY } from '../services/learningEngine';
import type { PracticeSession } from '../types/PracticeSession';
import type { Question } from '../types/question';
import PracticePage from './PracticePage';

const route = vi.hoisted(() => ({ state: undefined as unknown }));

vi.mock('react-router-dom', () => ({
  useLocation: () => ({ state: route.state }),
  useNavigate: () => vi.fn(),
}));
vi.mock('../services/csvService', () => ({ loadQuestions: vi.fn() }));
vi.mock('../services/questionBankIdentityService', async (importOriginal) => ({
  ...await importOriginal<typeof import('../services/questionBankIdentityService')>(),
  buildQuestionContentHash: async () => 'test-content-hash',
}));

describe('PracticePage round progress lifecycle', () => {
  let container: HTMLDivElement;
  let root: Root;
  let bank: Question[];

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    localStorage.clear();
    route.state = undefined;
    bank = Array.from({ length: 15 }, (_, index) => ({
      id: `Q${index + 1}`,
      year: '113',
      category: 'teacher',
      subject: 'education',
      questionNumber: String(index + 1),
      type: '選擇題',
      score: 1,
      group: 'theme',
      learningTheme: 'theme',
      knowledgeNode: 'node',
      stem: `Question ${index + 1}`,
      optionA: 'A', optionB: 'B', optionC: 'C', optionD: 'D',
      correctAnswer: 'A',
      wrongCount: '1',
    }));
    vi.mocked(loadQuestions).mockReset();
    vi.mocked(loadQuestions).mockImplementation(async () => bank.map((question) => ({ ...question })));
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  async function mount() {
    await act(async () => root.render(<StrictMode><PracticePage /></StrictMode>));
  }

  function session(): PracticeSession {
    return JSON.parse(localStorage.getItem(ACTIVE_PRACTICE_SESSION_STORAGE_KEY)!);
  }

  async function click(selector: string) {
    const element = container.querySelector<HTMLElement>(selector);
    expect(element, selector).not.toBeNull();
    await act(async () => element!.click());
  }

  async function selectWrongElimination() {
    const select = Array.from(container.querySelectorAll('select'))
      .find((element) => element.querySelector('option[value="wrongElimination"]'))!;
    await act(async () => {
      select.value = 'wrongElimination';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
  }

  async function setCustomCount(count: number) {
    await click('input[value="custom"]');
    const input = container.querySelector<HTMLInputElement>('input[aria-label="自訂題數"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, String(count));
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => input.dispatchEvent(new FocusEvent('focusout', { bubbles: true })));
  }

  function expectProgress(remaining: number, initial: number) {
    expect(container.querySelector('.progress__text')?.textContent).toBe(`剩餘 ${remaining} / ${initial} 題`);
    const width = container.querySelector<HTMLElement>('.progress__fill')!.style.width;
    expect(parseFloat(width)).toBeCloseTo(initial > 0 ? remaining / initial * 100 : 0);
    expect(width).not.toMatch(/NaN|Infinity/);
  }

  async function answerCorrectly() {
    await click('.choice-button:first-child');
  }

  async function nextQuestion() {
    await click('.answer-panel .primary-button');
  }

  it('keeps preset progress at 10/10, 9/10, and 8/10', async () => {
    await mount();
    await selectWrongElimination();
    await click('input[name="practice-question-count"][value="10"]');
    expectProgress(10, 10);
    const original = session();
    await answerCorrectly();
    expectProgress(9, 10);
    await nextQuestion();
    await answerCorrectly();
    expectProgress(8, 10);
    expect(session().initialQuestionIds).toEqual(original.initialQuestionIds);
  });

  it('clamps the custom selector without rebuilding the round during answers or re-renders', async () => {
    await mount();
    await selectWrongElimination();
    await setCustomCount(15);
    expectProgress(15, 15);
    const original = session();
    const loads = vi.mocked(loadQuestions).mock.calls.length;

    await answerCorrectly();
    expectProgress(14, 15);
    expect(container.querySelector<HTMLInputElement>('input[aria-label="自訂題數"]')!.value).toBe('14');
    expect(session().answers).toHaveLength(1);
    await nextQuestion();
    await answerCorrectly();
    expectProgress(13, 15);
    expect(container.querySelector<HTMLInputElement>('input[aria-label="自訂題數"]')!.value).toBe('13');

    // Attempting to exceed the shrinking pool still clamps to its current limit.
    await setCustomCount(99);
    await mount();
    expectProgress(13, 15);
    expect(session().id).toBe(original.id);
    expect(session().initialQuestionIds).toEqual(original.initialQuestionIds);
    expect(session().answers).toHaveLength(2);
    expect(vi.mocked(loadQuestions)).toHaveBeenCalledTimes(loads);
  });

  it('uses the actual selected pool when a custom input exceeds available questions', async () => {
    bank = bank.slice(0, 7);
    await mount();
    await selectWrongElimination();
    await setCustomCount(15);
    expectProgress(7, 7);
    expect(session().initialQuestionIds).toHaveLength(7);
    expect(container.querySelector<HTMLInputElement>('input[aria-label="自訂題數"]')!.value).toBe('7');
    await answerCorrectly();
    expectProgress(6, 7);
  });

  it('keeps progress and remaining questions unchanged after a wrong answer', async () => {
    await mount();
    await selectWrongElimination();
    await setCustomCount(15);
    const original = session();
    await click('.choice-button:nth-child(2)');
    expectProgress(15, 15);
    expect(session().remainingQuestionIds).toEqual(original.remainingQuestionIds);
    expect(session().answers[0].isCorrect).toBe(false);
  });

  it('reaches zero with the original denominator after every question is eliminated', async () => {
    await mount();
    await selectWrongElimination();
    await setCustomCount(15);
    for (let answered = 1; answered <= 15; answered += 1) {
      await answerCorrectly();
      expectProgress(15 - answered, 15);
      if (answered < 15) await nextQuestion();
    }
    expect(session().remainingQuestionIds).toEqual([]);
    expect(session().initialQuestionIds).toHaveLength(15);
    expect(container.textContent).toContain('本次抽選的錯題已全部消除');
    const emptyProgress = renderToStaticMarkup(<ProgressBar current={0} total={0} mode="remaining" />);
    expect(emptyProgress).toContain('width:0%');
    expect(emptyProgress).not.toMatch(/NaN|Infinity/);
  });

  it('records a fresh baseline only when an explicit count change starts another round', async () => {
    await mount();
    await selectWrongElimination();
    await setCustomCount(15);
    await answerCorrectly();
    expectProgress(14, 15);
    await setCustomCount(6);
    expectProgress(6, 6);
    expect(session().initialQuestionIds).toHaveLength(6);
    expect(session().answers).toEqual([]);
    await answerCorrectly();
    expectProgress(5, 6);
  });

  it('starts a round when returning to a preset equal to the earlier request after custom clamping', async () => {
    await mount();
    await selectWrongElimination();
    await click('input[name="practice-question-count"][value="25"]');
    await click('input[value="custom"]');
    await answerCorrectly();
    expectProgress(14, 15);
    await click('input[name="practice-question-count"][value="25"]');
    expectProgress(15, 15);
    expect(session().answers).toEqual([]);
    expect(session().mode).toBe('wrongElimination');
  });

  it('uses the current clamped selection when filters explicitly start a new round', async () => {
    await mount();
    await selectWrongElimination();
    await setCustomCount(15);
    await answerCorrectly();
    expectProgress(14, 15);
    await selectWrongElimination();
    expectProgress(14, 14);
    expect(session().answers).toEqual([]);
  });

  it.each(['Today', 'Today recommendation', 'Knowledge'])('preserves %s question-id limits', async (source) => {
    const questionIds = ['Q2', 'Q4', 'Q6'];
    route.state = {
      questionIds,
      fromToday: source === 'Today',
      fromTodayRecommendation: source === 'Today recommendation',
    };
    await mount();
    expect(session().questionIds.slice().sort()).toEqual(questionIds);
    await selectWrongElimination();
    await setCustomCount(15);
    expectProgress(3, 3);
    expect(session().initialQuestionIds?.slice().sort()).toEqual(questionIds);
    await answerCorrectly();
    expectProgress(2, 3);
    expect(container.querySelector<HTMLInputElement>('input[aria-label="自訂題數"]')!.value).toBe('2');
    await click('input[name="practice-question-count"][value="10"]');
    expectProgress(3, 3);
    expect(session().questionIds.slice().sort()).toEqual(questionIds);
  });

  it('preserves the position progress of standard practice', async () => {
    await mount();
    await setCustomCount(15);
    expect(container.querySelector('.progress__text')?.textContent).toBe('第 1 題 / 共 15 題');
    await answerCorrectly();
    await nextQuestion();
    expect(container.querySelector('.progress__text')?.textContent).toBe('第 2 題 / 共 15 題');
    expect(session().mode).toBe('standard');
  });

  it.each(['aurora', 'cosmic-black', 'dubai-gold'] as const)('preserves the entire %s round through manual and system mode changes from 15/15 to 0/15', async (colorTheme) => {
    const listeners = new Set<(event: MediaQueryListEvent) => void>();
    let prefersDark = false;
    vi.stubGlobal('matchMedia', () => ({
      get matches() { return prefersDark; },
      addEventListener: (_type: string, listener: (event: MediaQueryListEvent) => void) => listeners.add(listener),
      removeEventListener: (_type: string, listener: (event: MediaQueryListEvent) => void) => listeners.delete(listener),
    }));
    const dispose = initializeAppearanceSettings({ displayMode: 'system' });
    try {
      await mount();
      await selectWrongElimination();
      await setCustomCount(15);
      const initialIds = session().initialQuestionIds;
      const loads = vi.mocked(loadQuestions).mock.calls.length;
      expectProgress(15, 15);
      for (let answered = 0; answered <= 15; answered += 1) {
        const before = JSON.stringify(session());
        const questionText = container.querySelector('.question-stem')?.textContent;
        const storage = JSON.stringify({ ...localStorage });
        await act(async () => {
          applyAppearanceSettings({ displayMode: answered % 2 ? 'light' : 'dark' });
          applyAppearanceSettings({ displayMode: 'system', colorTheme });
          prefersDark = !prefersDark;
          listeners.forEach((listener) => listener({ matches: prefersDark } as MediaQueryListEvent));
        });
        expect(document.documentElement.dataset.jlsMode).toBe(prefersDark ? 'dark' : 'light');
        expect(JSON.stringify(session())).toBe(before);
        expect(JSON.stringify({ ...localStorage })).toBe(storage);
        expect(container.querySelector('.question-stem')?.textContent).toBe(questionText);
        expectProgress(15 - answered, 15);
        if (answered === 15) break;
        await answerCorrectly();
        expectProgress(14 - answered, 15);
        expect(session().initialQuestionIds).toEqual(initialIds);
        if (answered < 14) await nextQuestion();
      }
      expect(vi.mocked(loadQuestions)).toHaveBeenCalledTimes(loads);
      expect(session().answers).toHaveLength(15);
    } finally { dispose(); }
  });
});
