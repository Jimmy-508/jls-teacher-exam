import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import ExperienceLevelBar from './ExperienceLevelBar';

describe('ExperienceLevelBar', () => {
  it('renders only the main row: label, level, and progress bar (no XP detail line)', () => {
    const html = renderToStaticMarkup(
      <ExperienceLevelBar
        experience={{ earnedXp: 1486, totalXp: 12000, progressPercent: (1486 / 12000) * 100, level: 12 }}
      />,
    );

    expect(html).toContain('經驗值');
    expect(html).not.toContain('學習經驗值');
    expect(html).toContain('Lv. 12');
    expect(html).toContain('role="progressbar"');
    expect(html).toContain('aria-valuenow="12"');
    expect(html).not.toContain('experience-level-bar__detail');
    expect(html).not.toContain('12,000 XP');
    expect(html).not.toContain('12.38%');
  });

  it('renders an empty track at level 0 without a detail line', () => {
    const html = renderToStaticMarkup(
      <ExperienceLevelBar experience={{ earnedXp: 0, totalXp: 8, progressPercent: 0, level: 0 }} />,
    );

    expect(html).toContain('Lv. 0');
    expect(html).toContain('is-empty');
    expect(html).not.toContain('experience-level-bar__detail');
    expect(html).not.toContain('0.00%');
  });
});
