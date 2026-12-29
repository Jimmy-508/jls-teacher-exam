import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import ExperienceLevelBar from './ExperienceLevelBar';

describe('ExperienceLevelBar', () => {
  it('renders the ruling example: label, level, and XP detail with two decimals', () => {
    const html = renderToStaticMarkup(
      <ExperienceLevelBar
        experience={{ earnedXp: 1486, totalXp: 12000, progressPercent: (1486 / 12000) * 100, level: 12 }}
      />,
    );

    expect(html).toContain('學習經驗值');
    expect(html).toContain('Lv. 12');
    expect(html).toContain('1,486 / 12,000 XP ｜ 12.38%');
    expect(html).toContain('role="progressbar"');
    expect(html).toContain('aria-valuenow="12"');
  });

  it('renders an empty track at level 0 with a 0.00% detail', () => {
    const html = renderToStaticMarkup(
      <ExperienceLevelBar experience={{ earnedXp: 0, totalXp: 8, progressPercent: 0, level: 0 }} />,
    );

    expect(html).toContain('Lv. 0');
    expect(html).toContain('0 / 8 XP ｜ 0.00%');
    expect(html).toContain('is-empty');
  });
});
