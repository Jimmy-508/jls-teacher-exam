// Uses an existing Playwright installation; never downloads browsers or packages.
// node scripts/verify-appearance.mjs --runtime <existing node_modules> --url <Vite URL>
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';

const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? fallback : process.argv[i + 1]; };
const require = createRequire(import.meta.url);
const runtime = arg('runtime', process.env.JLS_BROWSER_MODULES);
const dependency = (name) => require(runtime ? join(resolve(runtime), name) : name);
const { chromium } = dependency('playwright');
const url = arg('url', 'http://127.0.0.1:5175/jls-teacher-exam/');
const output = resolve(arg('output', 'work/dark-mode'));
// Keep locked Chromium databases outside Vite's watched tree on Windows.
// --profile-root can reuse a previously prepared, isolated update-test profile.
const profileRoot = resolve(arg('profile-root', join(tmpdir(), `jls-appearance-${createHash('sha256').update(output).digest('hex').slice(0, 12)}`)));
const phase = arg('phase', 'matrix');
const originalThemes = ['classic-green', 'starry-blue', 'tech-purple', 'warm-sand', 'sakura-pink', 'graphite', 'rainbow-candy', 'aurora'];
const newThemes = ['cosmic-black', 'dubai-gold'];
const themes = [...originalThemes, ...newThemes];
const routes = [['today', '', '.today-header'], ['practice', 'practice', '.question-card'], ['knowledge', 'knowledge', '.knowledge-summary'], ['library', 'question-bank', '.question-bank-page'], ['settings', 'settings', '.settings-page']];
const settingsKey = 'jls.userSettings.v1';
mkdirSync(output, { recursive: true });
const report = { browser: '', phase, checks: [], matrix: [], lightRegression: [], contrastFailures: [], controlFailures: [], overflow: [], errors: [] };
const check = (name, details = {}) => { report.checks.push({ name, ...details }); };
const browser = await chromium.launch({ channel: arg('channel', 'msedge'), headless: true });
report.browser = browser.version();

async function ready(page, route) {
  await page.goto(`${url}#/${route[1]}`);
  await page.waitForSelector(route[2], { timeout: 60000 });
  await page.evaluate(() => document.fonts.ready);
}
async function apply(page, colorTheme, displayMode, feedbackColorScheme = 'standard') {
  await page.evaluate(async ({ colorTheme, displayMode, feedbackColorScheme, settingsKey }) => {
    const settings = { displayName: 'Jarvis', colorTheme, displayMode, feedbackColorScheme };
    localStorage.setItem(settingsKey, JSON.stringify(settings));
    const appearance = await import('/jls-teacher-exam/src/services/appearanceService.ts');
    appearance.applyAppearanceSettings(settings);
  }, { colorTheme, displayMode, feedbackColorScheme, settingsKey });
  await settle(page);
}

async function settle(page) {
  await page.evaluate(async () => {
    await new Promise(requestAnimationFrame);
    await Promise.all(document.getAnimations().filter(animation => Number.isFinite(animation.effect?.getComputedTiming().endTime))
      .map(animation => animation.finished.catch(() => undefined)));
  });
}

// Inspect actual computed styles and composite translucent ancestor backgrounds.
// Gradient buttons are evaluated separately at every sampled color stop/position.
async function inspect(page) {
  return page.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 1;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const rgba = (color) => { ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = color; ctx.fillRect(0, 0, 1, 1); const p = ctx.getImageData(0, 0, 1, 1).data; return [p[0], p[1], p[2], p[3] / 255]; };
    const over = (a, b) => { const alpha = a[3] + b[3] * (1 - a[3]); return alpha ? [0, 1, 2].map(i => (a[i] * a[3] + b[i] * b[3] * (1 - a[3])) / alpha).concat(alpha) : [0, 0, 0, 0]; };
    const luminance = c => c.slice(0, 3).map(v => v / 255).map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
    const contrast = (a, b) => { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
    const background = element => { let bg = [0, 0, 0, 0]; for (let e = element; e; e = e.parentElement) { bg = over(bg, rgba(getComputedStyle(e).backgroundColor)); if (bg[3] > .999) break; } return over(bg, [255, 255, 255, 1]); };
    const failures = [], overflow = [], gradients = [];
    let checked = 0;
    for (const element of document.querySelectorAll('body *')) {
      const rect = element.getBoundingClientRect(), style = getComputedStyle(element);
      if (!rect.width || !rect.height || style.visibility === 'hidden' || style.display === 'none' || element.closest('svg') || element.matches('script,style')) continue;
      if (rect.right > document.documentElement.clientWidth + 1 || rect.left < -1) overflow.push({ tag: element.tagName, className: element.className, right: rect.right, left: rect.left });
      if (![...element.childNodes].some(node => node.nodeType === Node.TEXT_NODE && node.textContent.trim()) && !element.matches('input[placeholder]')) continue;
      if (element.closest('.appearance-option__swatches')) continue;
      let gradient = false;
      for (let p = element; p; p = p.parentElement) { if (getComputedStyle(p).backgroundImage.includes('gradient') && p.matches('button,.primary-button')) { gradient = true; break; } }
      if (gradient) continue;
      const foreground = rgba(style.color), bg = background(element);
      const size = parseFloat(style.fontSize), weight = parseFloat(style.fontWeight) || 400;
      const threshold = size >= 24 || (size >= 18.66 && weight >= 700) ? 3 : 4.5;
      const ratio = contrast(over(foreground, bg), bg);
      checked++;
      if (ratio + .01 < threshold) failures.push({ className: element.className, text: element.textContent.trim().slice(0, 80), color: style.color, background: bg, ratio: +ratio.toFixed(2), threshold });
    }
    for (const button of document.querySelectorAll('.primary-button')) {
      if (!button.getBoundingClientRect().width) continue;
      const style = getComputedStyle(button), image = style.backgroundImage;
      if (!image.includes('gradient')) continue;
      const stops = [...image.matchAll(/(rgb\([^)]*\)|#[\da-f]+)\s+(\d+(?:\.\d+)?)%/gi)].map(m => ({ color: rgba(m[1]), at: +m[2] }));
      const fg = rgba(style.color);
      let minimum = Infinity;
      for (let i = 0; i <= 100; i++) {
        let end = stops.findIndex(stop => stop.at >= i); if (end < 0) end = stops.length - 1;
        const b = stops[end], a = stops[Math.max(0, end - 1)];
        if (!a || !b) continue;
        const t = a.at === b.at ? 0 : (i - a.at) / (b.at - a.at);
        const color = a.color.map((v, j) => v + (b.color[j] - v) * t);
        // Include the existing white hover sweep, from transparent to its maximum.
        for (const alpha of [0, .08, .42, .5]) minimum = Math.min(minimum, contrast(fg, over([255, 255, 255, alpha], color)));
      }
      gradients.push({ text: button.textContent.trim(), ratio: +minimum.toFixed(2), color: style.color });
      if (minimum < 4.5) failures.push({ className: button.className, text: button.textContent.trim(), ratio: +minimum.toFixed(2), threshold: 4.5, gradient: true });
    }
    const controls = [...document.querySelectorAll('input:not([type="radio"]):not([type="checkbox"]),select,textarea,.choice-button,.display-mode-option[aria-pressed="true"]')].filter(e => e.getBoundingClientRect().width && !e.matches('input[type="file"]')).map(element => {
      const style = getComputedStyle(element);
      return { className: element.className, ratio: +contrast(rgba(style.borderTopColor), background(element)).toFixed(2) };
    });
    return { failures, overflow, checked, gradients, controls, pageOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1 };
  });
}

async function matrix() {
  await Promise.all([['desktop', { width: 1280, height: 900 }], ['mobile', { width: 390, height: 844 }]].map(async ([size, viewport]) => {
    const context = await browser.newContext({ viewport, reducedMotion: 'reduce' });
    await context.addInitScript(() => { Math.random = () => .42; });
    const page = await context.newPage();
    page.on('pageerror', error => report.errors.push(String(error)));
    await ready(page, routes[0]);
    for (const theme of themes) for (const mode of ['light', 'dark']) for (const feedback of ['standard', 'colorblind-blue-orange']) {
      const label = `${size}-${theme}-${mode}-${feedback}`;
      await apply(page, theme, mode, feedback);
      for (const route of routes) {
        await ready(page, route);
        // Leaving Settings restores its saved snapshot; apply the test palette
        // after that cleanup rather than accidentally measuring the old preview.
        await apply(page, theme, mode, feedback);
        assert.equal(await page.locator('html').getAttribute('data-jls-mode'), mode);
        const result = await inspect(page);
        report.matrix.push({ label, page: route[0], checked: result.checked, gradients: result.gradients, controls: result.controls });
        report.contrastFailures.push(...result.failures.map(failure => ({ label, page: route[0], ...failure })));
        report.controlFailures.push(...result.controls.filter(control => control.ratio < 3).map(control => ({ label, page: route[0], ...control })));
        if (result.pageOverflow || result.overflow.length) report.overflow.push({ label, page: route[0], elements: result.overflow });
        const folder = join(output, 'matrix'); mkdirSync(folder, { recursive: true });
        await page.screenshot({ path: join(folder, `${label}-${route[0]}.png`), fullPage: true, animations: 'disabled' });
        if (route[0] === 'settings') {
          await page.locator('.appearance-theme-card__summary').click();
          await settle(page);
          const expanded = await inspect(page);
          report.contrastFailures.push(...expanded.failures.map(failure => ({ label, page: 'settings-expanded', ...failure })));
          report.controlFailures.push(...expanded.controls.filter(control => control.ratio < 3).map(control => ({ label, page: 'settings-expanded', ...control })));
          if (expanded.pageOverflow || expanded.overflow.length) report.overflow.push({ label, page: 'settings-expanded', elements: expanded.overflow });
          await page.screenshot({ path: join(folder, `${label}-settings-expanded.png`), fullPage: true, animations: 'disabled' });
        }
      }
      console.log('Rendered', label);
    }
    await context.close();
  }));
  assert.equal(report.matrix.length, themes.length * 2 * 2 * routes.length * 2);
  check('40 palette combinations across five pages at desktop and mobile sizes', { renders: report.matrix.length });
}

async function states() {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  const page = await context.newPage();
  page.on('pageerror', error => report.errors.push(String(error)));
  await ready(page, routes[4]);
  if (phase !== 'catalog') {
  await page.locator('.appearance-theme-card__summary').click();
  const before = await page.evaluate(key => localStorage.getItem(key), settingsKey);
  await page.locator('[data-display-mode="dark"]').click();
  assert.equal(await page.locator('html').getAttribute('data-jls-mode'), 'dark');
  assert.equal(await page.evaluate(key => localStorage.getItem(key), settingsKey), before);
  await page.locator('.bottom-nav a').first().click();
  assert.equal(await page.locator('html').getAttribute('data-jls-mode'), 'light');
  check('unsaved preview restored on leaving Settings');
  await ready(page, routes[4]);
  await page.locator('.appearance-theme-card__summary').click();
  await page.locator('[data-display-mode="system"]').click();
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.waitForFunction(() => document.documentElement.dataset.jlsMode === 'dark');
  await page.getByRole('button', { name: '儲存外觀設定', exact: true }).click();
  const persisted = await page.evaluate(key => localStorage.getItem(key), settingsKey);
  assert.equal(JSON.parse(persisted).displayMode, 'system');
  await page.reload();
  await page.waitForSelector('.settings-page');
  assert.equal(await page.locator('html').getAttribute('data-jls-mode'), 'dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await page.waitForFunction(() => document.documentElement.dataset.jlsMode === 'light');
  assert.equal(await page.evaluate(key => localStorage.getItem(key), settingsKey), persisted);
  check('saved system preference survives reload and OS changes without storage writes');

  // Only this isolated browser profile is seeded; no repository/user question bank is changed.
  const fixture = await page.evaluate(async () => {
    const { loadQuestions } = await import('/jls-teacher-exam/src/services/csvService.ts');
    const engine = await import('/jls-teacher-exam/src/services/learningEngine.ts');
    const questions = (await loadQuestions()).filter(q => q.type === '選擇題' && /^[A-D]$/i.test(q.correctAnswer.trim())).slice(0, 15);
    const records = Object.fromEntries(questions.map(q => [q.id, { ...engine.createLearningRecord(q.id), wrongCount: 1 }]));
    localStorage.setItem(engine.LEARNING_RECORDS_STORAGE_KEY, JSON.stringify(records));
    localStorage.removeItem(engine.ACTIVE_PRACTICE_SESSION_STORAGE_KEY);
    return { questions, activeKey: engine.ACTIVE_PRACTICE_SESSION_STORAGE_KEY };
  });
  await ready(page, routes[1]);
  await page.locator('.practice-settings summary').click();
  await page.locator('select:has(option[value="wrongElimination"])').selectOption('wrongElimination');
  await page.getByRole('radio', { name: '自訂', exact: true }).check();
  await page.getByLabel('自訂題數', { exact: true }).fill('15');
  await page.getByLabel('自訂題數', { exact: true }).press('Tab');
  await page.waitForFunction(() => document.querySelector('.progress__text')?.textContent === '剩餘 15 / 15 題');
  const session = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)), fixture.activeKey);
  const initial = await session();
  let loads = 0; page.on('load', () => loads++);
  for (let answered = 0; answered <= 15; answered++) {
    const previous = await session();
    const stem = await page.locator('.question-stem').textContent();
    const storage = await page.evaluate(() => JSON.stringify({ ...localStorage }));
    await page.evaluate(async dark => {
      const appearance = await import('/jls-teacher-exam/src/services/appearanceService.ts');
      appearance.applyAppearanceSettings({ displayMode: dark ? 'dark' : 'light', colorTheme: dark ? 'cosmic-black' : 'dubai-gold' });
    }, answered % 2 === 0);
    assert.deepEqual(await session(), previous);
    await page.evaluate(async () => {
      const appearance = await import('/jls-teacher-exam/src/services/appearanceService.ts');
      appearance.applyAppearanceSettings({ displayMode: 'system', colorTheme: 'dubai-gold' });
    });
    await page.emulateMedia({ colorScheme: answered % 2 ? 'light' : 'dark' });
    await page.waitForFunction(dark => document.documentElement.dataset.jlsMode === (dark ? 'dark' : 'light'), answered % 2 === 0);
    assert.deepEqual(await session(), previous);
    assert.equal(await page.locator('.question-stem').textContent(), stem);
    assert.equal(await page.evaluate(() => JSON.stringify({ ...localStorage })), storage);
    assert.equal(await page.locator('.progress__text').textContent(), `剩餘 ${15 - answered} / 15 題`);
    if (answered === 15) break;
    const id = previous.questionIds[previous.currentIndex];
    const answer = fixture.questions.find(q => q.id === id).correctAnswer.trim().toUpperCase();
    await page.locator('.choice-button').filter({ has: page.locator('.choice-button__key', { hasText: new RegExp(`^${answer}$`) }) }).click();
    await page.waitForFunction(({ key, remaining }) => JSON.parse(localStorage.getItem(key)).remainingQuestionIds.length === remaining, { key: fixture.activeKey, remaining: 14 - answered });
    assert.deepEqual((await session()).initialQuestionIds, initial.initialQuestionIds);
    if (answered < 14) await page.getByRole('button', { name: '下一題', exact: true }).click();
  }
  assert.equal(loads, 0);
  check('real browser preserves Practice initial pool, answers and question during manual/OS changes, 15/15 through 0/15');
  await page.screenshot({ path: join(output, 'practice-eliminated-mobile.png'), fullPage: true });
  }

  // Mount the production shared components with explicit visual-state fixtures.
  await page.evaluate(async () => {
    const source = await (await fetch('/jls-teacher-exam/src/main.tsx')).text();
    const imports = [...source.matchAll(/from\s+["']([^"']+)["']/g)].map(m => m[1]);
    const reactModule = await import(imports.find(path => /\/react\.js\?/.test(path)));
    const React = reactModule.default ?? reactModule;
    const clientModule = await import(imports.find(path => /react-dom_client/.test(path)));
    const { createRoot } = clientModule.default ?? clientModule;
    const { default: QuestionCard } = await import('/jls-teacher-exam/src/components/QuestionCard.tsx');
    const { default: QuestionImage } = await import('/jls-teacher-exam/src/components/QuestionImage.tsx');
    const { default: FamiliarityLevelBar } = await import('/jls-teacher-exam/src/components/FamiliarityLevelBar.tsx');
    const { default: Modal } = await import('/jls-teacher-exam/src/components/Modal.tsx');
    const h = React.createElement;
    const question = { id: 'visual-fixture', year: '113', category: 'teacher', subject: '教育理念與實務', questionNumber: '1', type: '選擇題', score: 1, group: '教育心理', learningTheme: '教育心理', knowledgeNode: '形成性評量', stem: '深色模式視覺驗收：保留題幹與選項原貌。', optionA: '答對的選項', optionB: '答錯的選項', optionC: '一般選項', optionD: '透明背景圖表', correctAnswer: 'A', optionDImage: 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="80"><path d="M20 10v50h260M30 50l70-25 70 10 80-20" fill="none" stroke="black" stroke-width="2"/><text x="30" y="77" fill="black">Transparent chart</text></svg>'), imageNote: '透明圖表保留黑色線條與原始比例' };
    const explanation = { questionId: question.id, questionKeyPoint: '解析內容與說明文字應保持可讀。', optionAnalysis: { A: '正確：可讀性驗收', B: '錯誤：回饋色驗收', C: '', D: '' }, solvingTechnique: '檢查文字、背景及焦點。', confusingConcepts: '淺色與深色設定相互獨立。' };
    document.getElementById('root').style.display = 'none';
    const host = document.createElement('div'); host.className = 'app-shell'; document.body.appendChild(host);
    const card = isCorrect => h(QuestionCard, { question, answer: { questionId: question.id, selectedAnswer: isCorrect ? 'A' : 'B', correctAnswer: 'A', isCorrect }, onSelectAnswer() {}, onNext() {}, isLastQuestion: false, onRequestExplanation() {}, explanation });
    createRoot(host).render(h('main', { className: 'app-main', style: { display: 'grid', gap: 18 } },
      h('h1', {}, '共用元件狀態驗收'), card(true), card(false),
      h('section', { className: 'today-card' }, h(FamiliarityLevelBar, { averageFamiliarity: 2.8 }), h('button', { className: 'primary-button' }, '主要操作'), h('button', { className: 'secondary-button', disabled: true }, '停用操作'), h('label', { className: 'form-field' }, h('span', {}, '輸入與選單'), h('input', { placeholder: '請輸入內容' }), h('select', {}, h('option', {}, '選擇項目'))), h('ul', { className: 'validation-report' }, h('li', {}, h('span', {}, '警告：驗證訊息')))),
      h('aside', { className: 'pwa-banner pwa-banner--warning', style: { position: 'static' } }, h('p', {}, 'PWA 警告狀態測試'), h('button', { className: 'secondary-button' }, '知道了')),
      h(QuestionImage, { className: 'question-image', src: question.optionDImage, alt: '透明圖表驗收' })
    ));
    window.__appearanceVisualFixture = { h, Modal, createRoot };
  });
  await page.locator('body > .app-shell .question-card').first().waitFor();
  for (const theme of themes) for (const mode of ['light', 'dark']) for (const feedback of ['standard', 'colorblind-blue-orange']) {
    await apply(page, theme, mode, feedback);
    const result = await inspect(page);
    const label = `${theme}-${mode}-${feedback}-states`;
    report.matrix.push({ label, checked: result.checked, gradients: result.gradients, controls: result.controls });
    report.contrastFailures.push(...result.failures.map(failure => ({ label, ...failure })));
    report.controlFailures.push(...result.controls.filter(control => control.ratio < 3).map(control => ({ label, ...control })));
    if (result.pageOverflow || result.overflow.length) report.overflow.push({ label, elements: result.overflow });
    if (feedback === 'standard' && mode === 'dark') await page.screenshot({ path: join(output, `${theme}-component-states.png`), fullPage: true });
  }
  await apply(page, 'aurora', 'dark');
  const image = await page.locator('img[alt="透明圖表驗收"]').evaluate(img => ({ filter: getComputedStyle(img).filter, background: getComputedStyle(img).backgroundColor, width: img.naturalWidth, height: img.naturalHeight }));
  assert.equal(image.filter, 'none'); assert.equal(image.width / image.height, 300 / 80); assert.notEqual(image.background, 'rgba(0, 0, 0, 0)');
  check('transparent image keeps pixels, aspect ratio and paper background');
  await page.evaluate(() => {
    const { h, Modal, createRoot } = window.__appearanceVisualFixture;
    const host = document.createElement('div'); document.body.appendChild(host);
    createRoot(host).render(h(Modal, { title: '備份與還原視窗驗收', onClose() {} }, h('div', { className: 'modal-form' }, h('p', {}, '檢查視窗、關閉按鈕、輸入框與焦點。'), h('label', { className: 'form-field' }, h('span', {}, '作答日期'), h('input', { type: 'date', defaultValue: '2026-12-04' })), h('button', { className: 'primary-button' }, '確認'))));
  });
  await page.waitForSelector('.modal-dialog');
  await page.screenshot({ path: join(output, 'modal-mobile.png'), fullPage: true });
  const narrow = [];
  for (const width of [320, 360, 390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    narrow.push({ width, overflow: await page.evaluate(() => document.documentElement.scrollWidth > innerWidth) });
  }
  assert.ok(narrow.every(test => !test.overflow));
  check('shared components and modal at 320, 360, 390 and 1280 CSS pixels', { narrow });
  await context.close();
}

async function lightRegression() {
  const baseline = arg('baseline', '734a9871f8344fc7cf1fa2cd79def6936f55055a');
  const originalCss = execFileSync('git', ['show', `${baseline}:src/styles.css`], { encoding: 'utf8' });
  const { PNG } = dependency('pngjs');
  const pixelmatchModule = dependency('pixelmatch'); const pixelmatch = pixelmatchModule.default ?? pixelmatchModule;
  const folder = join(output, 'light-regression'); mkdirSync(folder, { recursive: true });
  for (const [size, viewport] of [['desktop', { width: 1280, height: 900 }], ['mobile', { width: 390, height: 844 }]]) {
    const context = await browser.newContext({ viewport, reducedMotion: 'reduce' });
    const page = await context.newPage();
    await ready(page, routes[0]);
    const layout = () => page.evaluate(() => [...document.querySelectorAll('.app-main h1,.app-main button,.app-main > section > section,.bottom-nav')].filter(e => e.getBoundingClientRect().width).map(e => { const r = e.getBoundingClientRect(); return [e.tagName, e.className, ...['x', 'y', 'width', 'height'].map(k => Math.round(r[k] * 100) / 100)]; }));
    for (const theme of originalThemes) for (const mode of ['light', 'dark']) for (const feedback of ['standard', 'colorblind-blue-orange']) {
      await apply(page, theme, mode, feedback);
      for (const route of routes) {
        await ready(page, route); await apply(page, theme, mode, feedback);
        const name = `${size}-${theme}-${mode}-${feedback}-${route[0]}`;
        const currentLayout = await layout();
        const current = await page.screenshot({ path: join(folder, `${name}-current.png`), fullPage: true, animations: 'disabled' });
        const currentCss = await page.evaluate(original => {
          const style = [...document.querySelectorAll('style')].find(e => e.getAttribute('data-vite-dev-id')?.endsWith('/src/styles.css'));
          const text = style.textContent; style.textContent = original; return text;
        }, originalCss);
        await settle(page);
        const originalLayout = await layout();
        assert.deepEqual(currentLayout, originalLayout, `${name}: light layout changed`);
        const original = await page.screenshot({ path: join(folder, `${name}-original.png`), fullPage: true, animations: 'disabled' });
        await page.evaluate(css => { [...document.querySelectorAll('style')].find(e => e.getAttribute('data-vite-dev-id')?.endsWith('/src/styles.css')).textContent = css; }, currentCss);
        const a = PNG.sync.read(current), b = PNG.sync.read(original);
        assert.equal(a.width, b.width); assert.equal(a.height, b.height);
        const changedPixels = pixelmatch(a.data, b.data, undefined, a.width, a.height, { threshold: .1 });
        assert.equal(changedPixels, 0, `${name}: existing palette pixels changed`);
        report.lightRegression.push({ name, layoutIdentical: true, changedPixels, changedPercent: +(changedPixels / (a.width * a.height) * 100).toFixed(3) });
      }
    }
    await context.close();
  }
  assert.equal(report.lightRegression.length, 320);
  check('320 existing palette screenshot pairs retain identical layout and pixels against the released dark-mode baseline', { baseline, pairs: report.lightRegression.length, maximumChangedPercent: Math.max(...report.lightRegression.map(row => row.changedPercent)) });
}

async function pdfAndPrint() {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
  const page = await context.newPage();
  await ready(page, routes[0]);
  const folder = join(output, 'pdf'); mkdirSync(folder, { recursive: true });
  const hashes = {};
  for (const theme of newThemes) for (const book of ['wrong', 'question']) for (const mode of ['light', 'dark']) {
    await apply(page, theme, mode, 'colorblind-blue-orange');
    const result = await page.evaluate(async ({ book }) => {
      const { loadQuestions } = await import('/jls-teacher-exam/src/services/csvService.ts');
      const wrong = await import('/jls-teacher-exam/src/services/wrongQuestionExportService.ts');
      const questionBook = await import('/jls-teacher-exam/src/services/questionBookExportService.ts');
      const all = (await loadQuestions()).filter(q => q.type === '選擇題');
      const withImage = all.filter(q => ['stemImage', 'optionAImage', 'optionBImage', 'optionCImage', 'optionDImage'].some(field => q[field])).slice(0, 2);
      const questions = [...withImage, all.find(q => !withImage.some(item => item.id === q.id))];
      const now = new Date('2026-12-04T12:00:00Z');
      const model = book === 'wrong'
        ? wrong.buildWrongQuestionPdfModel({ displayName: 'JLS 外觀驗收', items: questions.map(question => ({ question, wrongCount: 1 })), now })
        : questionBook.buildQuestionBookPdfModel({ displayName: 'JLS 外觀驗收', items: questions.map(question => ({ question })), now });
      const blob = await wrong.createWrongQuestionPdfBlobFromModel(model);
      const data = await new Promise(resolve => { const reader = new FileReader(); reader.onload = () => resolve(reader.result.split(',')[1]); reader.readAsDataURL(blob); });
      return { data, metadata: wrong.getLastWrongQuestionPdfDebugMetadata(), questionIds: questions.map(q => q.id), imageQuestions: withImage.length };
    }, { book });
    const bytes = Buffer.from(result.data, 'base64');
    assert.ok(bytes.subarray(0, 5).toString() === '%PDF-');
    const hash = createHash('sha256').update(bytes).digest('hex');
    hashes[`${theme}-${book}-${mode}`] = hash;
    writeFileSync(join(folder, `${theme}-${book}-${mode}.pdf`), bytes);
    check(`actual ${theme} ${book} PDF export in ${mode} mode`, { sha256: hash, bytes: bytes.length, metadata: result.metadata, questionIds: result.questionIds, imageQuestions: result.imageQuestions });
  }
  for (const theme of newThemes) for (const book of ['wrong', 'question']) assert.equal(hashes[`${theme}-${book}-light`], hashes[`${theme}-${book}-dark`]);
  for (const book of ['wrong', 'question']) assert.equal(hashes[`cosmic-black-${book}-dark`], hashes[`dubai-gold-${book}-dark`]);
  check('actual PDF bytes, image layout and pagination are identical across display modes');
  for (const theme of themes) {
    await ready(page, routes[4]);
    await apply(page, theme, 'dark');
    const screenBackground = await page.locator('html').evaluate(e => getComputedStyle(e).backgroundColor);
    await page.emulateMedia({ media: 'print' });
    await settle(page);
    const computed = () => page.evaluate(() => ['html', '.today-card', '.primary-button', '.secondary-button', '.bottom-nav'].map(selector => { const s = getComputedStyle(document.querySelector(selector)); return { selector, color: s.color, background: s.backgroundColor, backgroundImage: s.backgroundImage, colorScheme: s.colorScheme }; }));
    const fromDark = await computed();
    await page.evaluate(() => { document.documentElement.dataset.jlsMode = 'light'; });
    await settle(page);
    assert.deepEqual(await computed(), fromDark);
    assert.notEqual(screenBackground, fromDark[0].background);
    check(`${theme} print palette matches light output`, { printBackground: fromDark[0].background });
    if (newThemes.includes(theme)) {
      await page.screenshot({ path: join(output, `${theme}-print-preview-desktop.png`), fullPage: true });
      await page.pdf({ path: join(folder, `${theme}-browser-print-preview.pdf`), format: 'A4', printBackground: true });
    }
    await page.emulateMedia({ media: 'screen' });
  }
  await context.close();
}

async function offline() {
  const colorTheme = arg('theme', 'dubai-gold');
  assert.ok(newThemes.includes(colorTheme));
  const productionUrl = arg('production-url', 'http://127.0.0.1:5176/jls-teacher-exam/');
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'dark', reducedMotion: 'reduce' });
  let page = await context.newPage();
  page.on('pageerror', error => report.errors.push(String(error)));
  await page.goto(`${productionUrl}#/settings`);
  await page.waitForSelector('.settings-page');
  // Legacy settings remain light even when the system is dark.
  await page.evaluate(key => localStorage.setItem(key, JSON.stringify({ displayName: 'Jarvis', colorTheme: 'aurora', feedbackColorScheme: 'colorblind-blue-orange' })), settingsKey);
  await page.reload(); await page.waitForSelector('.settings-page');
  assert.equal(await page.locator('html').getAttribute('data-jls-mode'), 'light');
  check('production bootstrap keeps legacy users light on a dark system');
  await page.locator('.appearance-theme-card__summary').click();
  await page.getByRole('button', { name: colorTheme === 'cosmic-black' ? /宇宙黑/ : /杜拜金/ }).click();
  await page.locator('[data-display-mode="system"]').click();
  await page.getByRole('button', { name: '儲存外觀設定', exact: true }).click();
  await page.waitForFunction(() => document.documentElement.dataset.jlsMode === 'dark');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await page.waitForSelector('.settings-page');
  const registration = await page.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); return { scriptURL: r.active.scriptURL, scope: r.scope, count: (await navigator.serviceWorker.getRegistrations()).length }; });
  const stored = await page.evaluate(key => localStorage.getItem(key), settingsKey);
  assert.equal(JSON.parse(stored).displayMode, 'system');
  assert.equal(JSON.parse(stored).colorTheme, colorTheme);
  await context.setOffline(true);
  await page.reload(); await page.waitForSelector('.settings-page');
  assert.equal(await page.locator('html').getAttribute('data-jls-mode'), 'dark');
  await page.screenshot({ path: join(output, 'offline-settings-mobile.png'), fullPage: true });
  await page.close();
  page = await context.newPage();
  await page.goto(`${productionUrl}#/settings`); await page.waitForSelector('.settings-page');
  assert.equal(await page.locator('html').getAttribute('data-jls-mode'), 'dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await page.waitForFunction(() => document.documentElement.dataset.jlsMode === 'light');
  assert.equal(await page.evaluate(key => localStorage.getItem(key), settingsKey), stored);
  const after = await page.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); return { scriptURL: r.active.scriptURL, scope: r.scope, count: (await navigator.serviceWorker.getRegistrations()).length }; });
  assert.deepEqual(after, registration);
  await page.locator('.bottom-nav a').filter({ hasText: /^Practice$/ }).click();
  await page.waitForSelector('.question-card');
  check('production service worker serves offline reload, reopened page and Practice; saved preference and registration unchanged', { registration });
  await context.setOffline(false);
  await page.goto(`${productionUrl}#/settings`); await page.waitForSelector('.settings-page');
  await page.evaluate(key => localStorage.setItem(key, '{broken json'), settingsKey);
  await page.reload(); await page.waitForSelector('.settings-page');
  assert.equal(await page.locator('html').getAttribute('data-jls-mode'), 'light');
  assert.equal(await page.evaluate(key => localStorage.getItem(key), settingsKey), '{broken json');
  check('production bootstrap and Settings tolerate corrupt saved JSON without overwriting it');
  await context.close();

  const fallback = await browser.newContext({ colorScheme: 'dark' });
  await fallback.addInitScript(() => { window.matchMedia = undefined; });
  const fallbackPage = await fallback.newPage();
  fallbackPage.on('pageerror', error => report.errors.push(String(error)));
  await fallbackPage.goto(`${productionUrl}#/settings`); await fallbackPage.waitForSelector('.settings-page');
  await fallbackPage.locator('.appearance-theme-card__summary').click();
  await fallbackPage.locator('[data-display-mode="system"]').click();
  assert.equal(await fallbackPage.locator('html').getAttribute('data-jls-mode'), 'light');
  check('whole Settings page remains usable without matchMedia');
  await fallback.close();

  // Also restart the browser process with a dedicated persisted test profile.
  const profile = join(profileRoot, 'pwa-test-profile');
  const launchPersistent = () => chromium.launchPersistentContext(profile, { channel: arg('channel', 'msedge'), headless: true, viewport: { width: 390, height: 844 }, colorScheme: 'dark' });
  let persistent = await launchPersistent();
  try {
    let coldPage = await persistent.newPage();
    await coldPage.goto(`${productionUrl}#/settings`); await coldPage.waitForSelector('.settings-page');
    await coldPage.evaluate(({ key, colorTheme }) => localStorage.setItem(key, JSON.stringify({ displayName: 'Jarvis', colorTheme, feedbackColorScheme: 'standard', displayMode: 'system' })), { key: settingsKey, colorTheme });
    await coldPage.evaluate(() => navigator.serviceWorker.ready);
    await coldPage.reload(); await coldPage.waitForFunction(() => !!navigator.serviceWorker.controller);
    await persistent.close();
    persistent = await launchPersistent();
    await persistent.setOffline(true);
    coldPage = await persistent.newPage();
    await coldPage.goto(`${productionUrl}#/settings`); await coldPage.waitForSelector('.settings-page');
    assert.equal(await coldPage.locator('html').getAttribute('data-jls-mode'), 'dark');
    assert.equal(JSON.parse(await coldPage.evaluate(key => localStorage.getItem(key), settingsKey)).displayMode, 'system');
    assert.equal(await coldPage.locator('html').getAttribute('data-jls-theme'), colorTheme);
    await coldPage.screenshot({ path: join(output, 'offline-browser-restart-mobile.png') });
    check('offline cold browser-process restart keeps the saved appearance and cached app in a dedicated persistent profile');
  } finally { await persistent.close(); }
}

async function blackGold() {
  const { PNG } = dependency('pngjs');
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  const page = await context.newPage();
  page.on('pageerror', error => report.errors.push(String(error)));
  await ready(page, routes[4]);
  const folder = join(output, 'black-gold'); mkdirSync(folder, { recursive: true });
  const samples = [], cards = [], comparisons = [];
  for (const width of [320, 360, 390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    for (const theme of newThemes) for (const mode of ['light', 'dark']) for (const feedback of ['standard', 'colorblind-blue-orange']) {
      await apply(page, theme, mode, feedback);
      await page.reload(); await page.waitForSelector('.settings-page');
      if (await page.locator('.appearance-theme-card__summary').getAttribute('aria-expanded') !== 'true') await page.locator('.appearance-theme-card__summary').click();
      await page.mouse.move(1, 1);
      await settle(page);
      const label = `${width}-${theme}-${mode}-${feedback}`;
      const inspected = await inspect(page);
      report.contrastFailures.push(...inspected.failures.map(f => ({ label, ...f })));
      report.controlFailures.push(...inspected.controls.filter(c => c.ratio < 3).map(c => ({ label, ...c })));
      if (inspected.pageOverflow || inspected.overflow.length) report.overflow.push({ label, elements: inspected.overflow });
      const positions = await page.locator('#appearance-color-theme-heading + div > button').evaluateAll(elements => elements.map(e => {
        const r = e.getBoundingClientRect();
        return { name: e.querySelector('.appearance-option__name').firstChild.textContent, x: r.x, y: r.y, width: r.width, height: r.height };
      }));
      assert.equal(positions.length, 10);
      assert.deepEqual(positions.slice(-2).map(p => p.name), ['宇宙黑', '杜拜金']);
      for (let i = 0; i < 10; i += 2) {
        assert.equal(positions[i].y, positions[i + 1].y);
        assert.ok(positions[i].x < positions[i + 1].x);
      }
      assert.equal(new Set(positions.map(p => p.y)).size, 5);
      cards.push({ label, columns: 2, rows: 5 });
      await page.screenshot({ path: join(folder, `settings-${label}.png`), fullPage: true, animations: 'disabled' });
      if (feedback === 'standard' && [390, 1280].includes(width)) {
        // Only the cropped documentation image hides the fixed bar; viewport
        // screenshots and all layout/safe-area assertions keep it visible.
        const cropStyle = '.bottom-nav { visibility: hidden !important; }';
        await page.locator('[aria-labelledby="appearance-color-theme-heading"]').screenshot({ path: join(folder, `ten-themes-${width}-${theme}-${mode}.png`), animations: 'disabled', style: cropStyle });
        const crop = await page.locator('.appearance-theme-card').screenshot({ path: join(folder, `card-${width}-${theme}-${mode}.png`), animations: 'disabled', style: cropStyle });
        if (width === 390) comparisons.push({ theme, mode, bytes: crop });
      }
      if (mode !== 'dark') continue;
      const computed = await page.evaluate(() => {
        const s = selector => { const e = document.querySelector(selector), c = getComputedStyle(e); return { selector, background: c.backgroundColor, image: c.backgroundImage, color: c.color }; };
        const glow = getComputedStyle(document.querySelector('.app-shell'), '::before');
        return { surfaces: ['html', 'body', '.app-shell', '.bottom-nav'].map(s), glow: { content: glow.content, animation: glow.animationName }, themeColor: document.querySelector('meta[name="theme-color"]').content };
      });
      assert.ok(computed.surfaces.every(s => s.background === 'rgb(0, 0, 0)' && s.image === 'none'));
      assert.ok(['none', 'normal'].includes(computed.glow.content));
      assert.equal(computed.glow.animation, 'none');
      assert.equal(computed.themeColor, '#000000');
      for (const edge of ['top', 'bottom']) {
        await page.evaluate(edge => scrollTo(0, edge === 'top' ? 0 : document.documentElement.scrollHeight), edge);
        await settle(page);
        const shot = await page.screenshot({ path: join(folder, `black-${label}-${edge}.png`), animations: 'disabled' });
        const png = PNG.sync.read(shot);
        const nav = await page.locator('.bottom-nav').boundingBox();
        const points = [[1, 1], [1, Math.floor(png.height / 2)], [png.width - 2, Math.floor(png.height / 2)], [1, png.height - 2], [Math.floor(nav.x + 2), png.height - 2]];
        const pixels = points.map(([x, y]) => ({ x, y, rgb: Array.from(png.data.subarray((y * png.width + x) * 4, (y * png.width + x) * 4 + 3)) }));
        assert.ok(pixels.every(p => p.rgb.every(channel => channel === 0)), `${label} ${edge}: page is not pure black`);
        samples.push({ label, edge, computed, pixels });
      }
    }
  }
  // A real rendered comparison, assembled from unmodified browser screenshots.
  check('new themes use five two-column rows at 320, 360, 390 and 1280 pixels', { cases: cards.length });
  check('pure-black html/body/shell/navigation and top/bottom screenshot pixels, without glow', { samples });
  // Use actual UI actions for all 12 new settings combinations.
  for (const theme of newThemes) for (const mode of ['light', 'dark', 'system']) for (const feedback of ['standard', 'colorblind-blue-orange']) {
    await ready(page, routes[4]);
    if (await page.locator('.appearance-theme-card__summary').getAttribute('aria-expanded') !== 'true') await page.locator('.appearance-theme-card__summary').click();
    await page.getByRole('button', { name: theme === 'cosmic-black' ? /宇宙黑/ : /杜拜金/ }).click();
    await page.locator(`[data-display-mode="${mode}"]`).click();
    await page.locator('#appearance-feedback-heading + div > button').nth(feedback === 'standard' ? 0 : 1).click();
    await page.getByRole('button', { name: '儲存外觀設定', exact: true }).click();
    await page.reload(); await page.waitForSelector('.settings-page');
    const saved = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), settingsKey);
    assert.deepEqual([saved.colorTheme, saved.displayMode, saved.feedbackColorScheme], [theme, mode, feedback]);
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.waitForFunction(expected => document.documentElement.dataset.jlsMode === expected, mode === 'system' ? 'dark' : mode);
    assert.equal(await page.locator('html').getAttribute('data-jls-mode'), mode === 'system' ? 'dark' : mode);
    await page.emulateMedia({ colorScheme: 'light' });
    await page.waitForFunction(expected => document.documentElement.dataset.jlsMode === expected, mode === 'system' ? 'light' : mode);
    assert.equal(await page.locator('html').getAttribute('data-jls-mode'), mode === 'system' ? 'light' : mode);
  }
  check('all 12 new settings combinations persist through UI save/reload and follow the system independently');
  // Additional actual Today / Practice screenshots for the two new themes.
  for (const width of [390, 1280]) for (const theme of newThemes) for (const mode of ['light', 'dark']) {
    await page.setViewportSize({ width, height: 900 });
    for (const route of routes.slice(0, 2)) {
      await ready(page, route); await apply(page, theme, mode);
      const bytes = await page.screenshot({ path: join(folder, `${width}-${theme}-${mode}-${route[0]}.png`), fullPage: true, animations: 'disabled' });
      if (width === 390 && route[0] === 'today') comparisons.push({ theme, mode, bytes });
    }
  }
  const tiles = comparisons.slice(-4).map(c => PNG.sync.read(c.bytes));
  const tileWidth = Math.max(...tiles.map(t => t.width)), tileHeight = Math.max(...tiles.map(t => t.height));
  const grid = new PNG({ width: tileWidth * 2, height: tileHeight * 2 }); grid.data.fill(245);
  tiles.forEach((tile, i) => PNG.bitblt(tile, grid, 0, 0, tile.width, tile.height, (i % 2) * tileWidth, Math.floor(i / 2) * tileHeight));
  writeFileSync(join(folder, 'four-appearances.png'), PNG.sync.write(grid));
  await context.close();
}

// Run prepare-update before publishing, then public after Pages deploys.
// Both use a dedicated test profile; real browser/user storage is never opened.
async function publicRelease() {
  const site = arg('public-url', 'https://jimmy-508.github.io/jls-teacher-exam/');
  const profile = join(profileRoot, 'public-pwa-profile');
  const context = await chromium.launchPersistentContext(profile, { channel: arg('channel', 'msedge'), headless: true, viewport: { width: 390, height: 844 }, colorScheme: 'dark', reducedMotion: 'reduce' });
  try {
    const page = await context.newPage();
    page.on('pageerror', error => report.errors.push(String(error)));
    if (phase === 'prepare-update') {
      await page.goto(`${site}#/settings`); await page.waitForSelector('.settings-page');
      await page.locator('.appearance-theme-card__summary').click();
      assert.equal(await page.getByRole('button', { name: /宇宙黑|杜拜金/ }).count(), 0);
      await page.getByRole('button', { name: /北極光/ }).click();
      await page.locator('[data-display-mode="system"]').click();
      await page.getByRole('button', { name: '儲存外觀設定', exact: true }).click();
      await page.evaluate(() => navigator.serviceWorker.ready);
      await page.reload(); await page.waitForFunction(() => !!navigator.serviceWorker.controller);
      await page.waitForSelector('.settings-page');
      const before = await page.evaluate(() => ({ storage: { ...localStorage }, assets: [...document.querySelectorAll('script[src]')].map(e => e.src) }));
      writeFileSync(join(output, 'update-before.json'), JSON.stringify(before, null, 2));
      check('prepared the currently published eight-theme PWA with an active cached worker and saved appearance');
      return;
    }
    const before = JSON.parse(readFileSync(join(output, 'update-before.json'), 'utf8'));
    await page.goto(`${site}#/settings`); await page.waitForSelector('.settings-page');
    await page.evaluate(async () => (await navigator.serviceWorker.ready).update());
    await page.getByRole('button', { name: '立即更新', exact: true }).first().waitFor({ timeout: 60000 });
    await page.getByRole('button', { name: '立即更新', exact: true }).first().click();
    await page.waitForFunction(previous => [...document.querySelectorAll('script[src]')].some(e => !previous.includes(e.src)), before.assets, { timeout: 60000 });
    await page.waitForSelector('.settings-page');
    const after = await page.evaluate(() => ({ storage: { ...localStorage }, assets: [...document.querySelectorAll('script[src]')].map(e => e.src) }));
    assert.deepEqual(after.storage, before.storage, 'PWA update changed saved data');
    assert.notDeepEqual(after.assets, before.assets);
    check('existing public PWA found the update, used its original update button and loaded new assets without changing localStorage', { beforeAssets: before.assets, afterAssets: after.assets });
    const index = await fetch(`${site}?release=${Date.now()}`);
    assert.equal(index.status, 200);
    const html = await index.text(), local = readFileSync('dist/index.html', 'utf8');
    const resources = [...html.matchAll(/(?:src|href)="([^"]+\.(?:js|css))"/g)].map(m => m[1]);
    const localResources = [...local.matchAll(/(?:src|href)="([^"]+\.(?:js|css))"/g)].map(m => m[1]);
    assert.deepEqual(resources, localResources);
    for (const resource of resources) {
      const response = await fetch(new URL(resource, site)); assert.equal(response.status, 200);
      const remoteHash = createHash('sha256').update(Buffer.from(await response.arrayBuffer())).digest('hex');
      const localHash = createHash('sha256').update(readFileSync(join('dist/assets', resource.split('/').pop()))).digest('hex');
      assert.equal(remoteHash, localHash);
      check('public resource exactly matches the release build', { resource, status: response.status, sha256: remoteHash });
    }
    await page.locator('.appearance-theme-card__summary').click();
    assert.equal(await page.locator('#appearance-color-theme-heading + div > button').count(), 10);
    // Exercise all 40 actual palettes through the public Settings UI.
    for (const [i, theme] of themes.entries()) for (const mode of ['light', 'dark']) for (const feedback of ['standard', 'colorblind-blue-orange']) {
      await page.locator('#appearance-color-theme-heading + div > button').nth(i).click();
      await page.locator(`[data-display-mode="${mode}"]`).click();
      await page.locator('#appearance-feedback-heading + div > button').nth(feedback === 'standard' ? 0 : 1).click();
      assert.equal(await page.locator('html').getAttribute('data-jls-theme'), theme);
      assert.equal(await page.locator('html').getAttribute('data-jls-mode'), mode);
      assert.equal(await page.locator('html').getAttribute('data-jls-feedback'), feedback);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      if (newThemes.includes(theme) && mode === 'dark') assert.equal(await page.locator('.app-shell').evaluate(e => getComputedStyle(e).backgroundColor), 'rgb(0, 0, 0)');
    }
    assert.deepEqual(await page.evaluate(() => ({ ...localStorage })), before.storage);
    check('all 40 public palettes preview correctly; new themes have pure-black dark shells; preview leaves stored data intact');
    for (const theme of newThemes) {
      await page.getByRole('button', { name: theme === 'cosmic-black' ? /宇宙黑/ : /杜拜金/ }).click();
      await page.locator('[data-display-mode="system"]').click();
      await page.getByRole('button', { name: '儲存外觀設定', exact: true }).click();
      await page.reload(); await page.waitForSelector('.settings-page');
      assert.equal(await page.locator('html').getAttribute('data-jls-theme'), theme);
      await page.emulateMedia({ colorScheme: 'light' });
      await page.waitForFunction(() => document.documentElement.dataset.jlsMode === 'light');
      await page.emulateMedia({ colorScheme: 'dark' });
      await page.waitForFunction(() => document.documentElement.dataset.jlsMode === 'dark');
      await page.screenshot({ path: join(output, `public-${theme}.png`), fullPage: true });
      await page.evaluate(() => navigator.serviceWorker.ready);
      await context.setOffline(true);
      await page.reload(); await page.waitForSelector('.settings-page');
      assert.equal(await page.locator('html').getAttribute('data-jls-theme'), theme);
      assert.equal(await page.locator('html').getAttribute('data-jls-mode'), 'dark');
      await context.setOffline(false);
      await page.locator('.appearance-theme-card__summary').click();
    }
    check('both new public themes persist, follow the system and reopen offline after the real PWA update');
  } finally { await context.close(); }
}

async function safeArea() {
  const { PNG } = dependency('pngjs');
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 47, bottom: 34, left: 0, right: 0 } });
  const samples = [];
  for (const theme of newThemes) for (const route of routes) {
    await ready(page, route); await apply(page, theme, 'dark');
    const nav = await page.locator('.bottom-nav').evaluate(e => ({ background: getComputedStyle(e).backgroundColor, bottomPadding: getComputedStyle(e).paddingBottom }));
    assert.equal(nav.background, 'rgb(0, 0, 0)');
    assert.equal(nav.bottomPadding, '44px');
    for (const edge of ['top', 'bottom']) {
      await page.evaluate(edge => scrollTo(0, edge === 'top' ? 0 : document.documentElement.scrollHeight), edge);
      const shot = await page.screenshot({ path: join(output, `${theme}-${route[0]}-safe-area-${edge}.png`) });
      const png = PNG.sync.read(shot);
      const positions = [[1, 1], [1, png.height - 2], [195, png.height - 2]];
      const pixels = positions.map(([x, y]) => Array.from(png.data.subarray((y * png.width + x) * 4, (y * png.width + x) * 4 + 3)));
      assert.ok(pixels.every(rgb => rgb.every(channel => channel === 0)));
      samples.push({ theme, page: route[0], edge, nav, pixels });
    }
  }
  check('Chromium safe-area emulation adds 34px bottom inset; both black themes remain black on all five pages and scroll edges', { samples });
  check('OS status bars, iOS rubber-band overscroll and installed-PWA splash are outside this desktop emulation');
  await context.close();
}

async function edges() {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  const page = await context.newPage();
  page.on('pageerror', error => report.errors.push(String(error)));
  async function palettes(name) {
    for (const theme of themes) for (const mode of ['light', 'dark']) for (const feedback of ['standard', 'colorblind-blue-orange']) {
      await apply(page, theme, mode, feedback);
      const result = await inspect(page), label = `${theme}-${mode}-${feedback}-${name}`;
      report.matrix.push({ label, checked: result.checked, controls: result.controls });
      report.contrastFailures.push(...result.failures.map(failure => ({ label, ...failure })));
      report.controlFailures.push(...result.controls.filter(control => control.ratio < 3).map(control => ({ label, ...control })));
      if (result.pageOverflow || result.overflow.length) report.overflow.push({ label, elements: result.overflow });
    }
    await page.screenshot({ path: join(output, `${name}-mobile.png`), fullPage: true });
  }
  await ready(page, routes[1]);
  await page.locator('.practice-settings summary').click();
  await page.getByRole('radio', { name: '1 題', exact: true }).check();
  await page.waitForFunction(() => document.querySelector('.progress__text')?.textContent.includes('共 1 題'));
  const answer = await page.evaluate(async () => {
    const { loadQuestions } = await import('/jls-teacher-exam/src/services/csvService.ts');
    const { ACTIVE_PRACTICE_SESSION_STORAGE_KEY } = await import('/jls-teacher-exam/src/services/learningEngine.ts');
    const { normalizeChoiceKey } = await import('/jls-teacher-exam/src/services/questionEngine.ts');
    const id = JSON.parse(localStorage.getItem(ACTIVE_PRACTICE_SESSION_STORAGE_KEY)).questionIds[0];
    return normalizeChoiceKey((await loadQuestions()).find(q => q.id === id).correctAnswer) || 'A';
  });
  await page.locator('.choice-button').filter({ has: page.locator('.choice-button__key', { hasText: new RegExp(`^${answer}$`) }) }).click();
  await page.getByRole('button', { name: '查看結果', exact: true }).click();
  await page.waitForSelector('.result-page');
  await palettes('result');
  check('Result after a real completed practice round');
  await ready(page, routes[1]);
  await page.locator('.practice-settings summary').click();
  await page.getByLabel('搜尋題目', { exact: true }).fill('JLS-no-such-question-appearance-test');
  await page.getByLabel('搜尋題目', { exact: true }).press('Enter');
  await page.waitForSelector('.practice-empty-state');
  await palettes('practice-empty');
  check('Practice search empty state');

  await ready(page, routes[3]);
  await page.locator('details.disclosure-card > summary').filter({ hasText: '更多功能' }).click();
  await page.getByRole('button', { name: '匯出試題本', exact: true }).click();
  await page.waitForSelector('.modal-dialog');
  await page.getByLabel('搜尋題目', { exact: true }).fill('JLS-no-such-question-appearance-test');
  await page.getByLabel('搜尋題目', { exact: true }).press('Enter');
  await palettes('library-empty-export');
  assert.equal(await page.getByRole('button', { name: '匯出 PDF', exact: true }).isDisabled(), true);
  await page.getByRole('button', { name: '關閉', exact: true }).click();
  await page.getByRole('button', { name: '匯出錯題本', exact: true }).click();
  await page.waitForSelector('.modal-dialog');
  await palettes('library-wrong-export');
  await page.getByRole('button', { name: '關閉', exact: true }).click();
  await page.getByRole('button', { name: '備份', exact: true }).click();
  await page.waitForSelector('.modal-dialog');
  await palettes('library-backup');
  await page.getByRole('button', { name: '關閉', exact: true }).click();
  const backup = await page.evaluate(async () => (await import('/jls-teacher-exam/src/services/backupRestoreService.ts')).createJlsBackup());
  await page.locator('input[type="file"][accept=".json,application/json"]').setInputFiles({ name: 'appearance-restore.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) });
  await page.waitForSelector('.restore-preview');
  await palettes('library-restore');
  check('actual Library export, disabled export, dates, backup and restore preview dialogs');
  await page.getByRole('button', { name: '關閉', exact: true }).click();
  await ready(page, routes[4]);
  await page.locator('.appearance-theme-card__summary').click();
  await apply(page, 'aurora', 'dark');
  for (const width of [320, 360, 390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    const buttons = await page.locator('.display-mode-option').evaluateAll(elements => elements.map(e => { const r = e.getBoundingClientRect(); const label = e.querySelector('span'); return { x: r.x, right: r.right, width: r.width, labelFits: label.scrollWidth <= e.clientWidth }; }));
    assert.ok(buttons.every(button => button.labelFits));
    assert.ok(Math.max(...buttons.map(b => b.width)) - Math.min(...buttons.map(b => b.width)) < 1);
    assert.ok(buttons[0].right <= buttons[1].x && buttons[1].right <= buttons[2].x);
    await page.screenshot({ path: join(output, `settings-expanded-${width}.png`), fullPage: true });
  }
  check('equal-width segments fit labels without overlap at 320, 360, 390 and 1280 pixels');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => scrollTo(0, 0));
  await page.screenshot({ path: join(output, 'settings-mobile-viewport.png') });
  await page.locator('.appearance-theme-card__actions').evaluate(element => element.scrollIntoView({ block: 'center' }));
  assert.ok(await page.evaluate(() => Math.max(...[...document.querySelectorAll('.appearance-theme-card__actions button')].map(button => button.getBoundingClientRect().bottom)) < document.querySelector('.bottom-nav').getBoundingClientRect().top));
  await page.screenshot({ path: join(output, 'settings-actions-mobile.png') });
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.locator('.appearance-theme-card').evaluate(element => element.scrollIntoView({ block: 'center' }));
  await page.screenshot({ path: join(output, 'settings-desktop-viewport.png') });
  check('preview/save actions can be scrolled fully above the fixed navigation');
  await context.close();
}

async function motion() {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'no-preference' });
  const page = await context.newPage(); await ready(page, routes[0]);
  for (const theme of ['rainbow-candy', 'aurora']) for (const mode of ['light', 'dark']) {
    await apply(page, theme, mode);
    const measurements = [];
    for (const progress of [0, .4, .75]) {
      measurements.push(await page.evaluate(progress => {
        const glow = document.getAnimations().find(a => a.animationName === 'theme-glow-breathe');
        if (!glow) throw new Error('Missing original glow animation');
        glow.pause(); glow.currentTime = glow.effect.getComputedTiming().duration * progress;
        const style = getComputedStyle(document.querySelector('.app-shell'), '::before');
        return { opacity: parseFloat(style.opacity), duration: style.animationDuration, progress };
      }, progress));
      const result = await inspect(page);
      assert.equal(result.failures.length, 0);
    }
    if (mode === 'dark') assert.ok(measurements.every(m => m.opacity <= .29));
    await page.locator('.primary-button').first().hover();
    await settle(page);
    assert.equal((await inspect(page)).failures.length, 0);
    await page.screenshot({ path: join(output, `${theme}-${mode}-motion-hover.png`), animations: 'allow' });
    check(`${theme} ${mode} original breathing and hover remain readable`, { measurements });
  }
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const reduced = await page.evaluate(() => getComputedStyle(document.querySelector('.app-shell'), '::before').animationName);
  assert.equal(reduced, 'none');
  check('prefers-reduced-motion disables the original glow animation');
  await context.close();
}

try {
  if (phase === 'matrix') await matrix();
  else if (phase === 'states' || phase === 'catalog') await states();
  else if (phase === 'pdf') await pdfAndPrint();
  else if (phase === 'light-regression') await lightRegression();
  else if (phase === 'offline') await offline();
  else if (phase === 'edges') await edges();
  else if (phase === 'motion') await motion();
  else if (phase === 'black-gold') await blackGold();
  else if (phase === 'prepare-update' || phase === 'public') await publicRelease();
  else if (phase === 'safe-area') await safeArea();
  else throw new Error(`Unknown phase: ${phase}`);
} catch (error) { report.errors.push(error.stack || String(error)); process.exitCode = 1; }
finally {
  await browser.close();
  writeFileSync(join(output, `${phase}-report.json`), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ renders: report.matrix.length, lightPairs: report.lightRegression.length, contrastFailures: report.contrastFailures.length, controlFailures: report.controlFailures.length, overflow: report.overflow.length, errors: report.errors }, null, 2));
  if (report.errors.length || report.overflow.length || report.contrastFailures.length || report.controlFailures.length) process.exitCode = 1;
}
