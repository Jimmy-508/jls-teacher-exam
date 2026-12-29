import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import ExperienceLevelBar from './ExperienceLevelBar';

describe('ExperienceLevelBar', () => {
  it('renders only the main row: label, level, and progress bar (no XP detail line)', () => {
    const html = renderToStaticMarkup(
      <ExperienceLevelBar
        experience={{ earnedXp: 1486, totalXp: 12000, level: 33, levelProgressPercent: 40 }}
      />,
    );

    expect(html).toContain('經驗值');
    expect(html).not.toContain('學習經驗值');
    expect(html).toContain('Lv. 33');
    expect(html).toContain('role="progressbar"');
    expect(html).not.toContain('experience-level-bar__detail');
    expect(html).not.toContain('12,000 XP');
    expect(html).not.toContain('12.38%');
  });

  it('fills the track with the within-level progress toward the next level, not the level itself', () => {
    const html = renderToStaticMarkup(
      <ExperienceLevelBar
        experience={{ earnedXp: 1486, totalXp: 12000, level: 33, levelProgressPercent: 40 }}
      />,
    );

    expect(html).toContain('aria-valuenow="40"');
    expect(html).toContain('width:max(40%, 6px)');
    expect(html).not.toContain('is-empty');
  });

  it('renders an empty track at level 0 without a detail line', () => {
    const html = renderToStaticMarkup(
      <ExperienceLevelBar experience={{ earnedXp: 0, totalXp: 8, level: 0, levelProgressPercent: 0 }} />,
    );

    expect(html).toContain('Lv. 0');
    expect(html).toContain('is-empty');
    expect(html).toContain('aria-valuenow="0"');
    expect(html).not.toContain('experience-level-bar__detail');
    expect(html).not.toContain('0.00%');
  });
});
