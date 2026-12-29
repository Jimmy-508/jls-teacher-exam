import type { CSSProperties } from 'react';
import type { ExperienceProgress } from '../services/experienceService';

export interface ExperienceLevelBarProps {
  experience: ExperienceProgress;
}

export default function ExperienceLevelBar({ experience }: ExperienceLevelBarProps) {
  const { level } = experience;
  const progressStyle = {
    '--level': String(level),
  } as CSSProperties;

  return (
    <div className="experience-level-bar" aria-label={`經驗值等級 ${level}`}>
      <div className="experience-level-bar__main">
        <span>經驗值</span>
        <div className="familiarity-level-bar__meter">
          <div
            aria-label={`經驗值等級 ${level}`}
            aria-valuemax={100}
            aria-valuemin={0}
            aria-valuenow={level}
            className="familiarity-level-bar__track"
            role="progressbar"
          >
            <span className={level === 0 ? 'is-empty' : ''} style={progressStyle} />
          </div>
          <strong>Lv. {level}</strong>
        </div>
      </div>
    </div>
  );
}
