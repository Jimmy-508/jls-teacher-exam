import type { CSSProperties } from 'react';
import type { ExperienceProgress } from '../services/experienceService';

export interface ExperienceLevelBarProps {
  experience: ExperienceProgress;
}

export default function ExperienceLevelBar({ experience }: ExperienceLevelBarProps) {
  const { level, levelProgressPercent } = experience;
  const progressValue = Math.round(levelProgressPercent);
  // 進度條顯示「往下一級」的本級內進度；有進度時至少留 6px 讓每一點成長都看得見。
  const progressStyle = {
    width: levelProgressPercent > 0 ? `max(${levelProgressPercent}%, 6px)` : '0%',
  } as CSSProperties;

  return (
    <div className="experience-level-bar" aria-label={`經驗值等級 ${level}`}>
      <div className="experience-level-bar__main">
        <span>經驗值</span>
        <div className="familiarity-level-bar__meter">
          <div
            aria-label={`往下一級進度 ${progressValue}%`}
            aria-valuemax={100}
            aria-valuemin={0}
            aria-valuenow={progressValue}
            className="familiarity-level-bar__track"
            role="progressbar"
          >
            <span className={levelProgressPercent <= 0 ? 'is-empty' : ''} style={progressStyle} />
          </div>
          <strong>Lv. {level}</strong>
        </div>
      </div>
    </div>
  );
}
