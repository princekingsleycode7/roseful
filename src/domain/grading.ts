import { GradeBand, GradingScale, LevelBand } from './types.js';

export const DEFAULT_SSS_GRADING_SCALE: GradingScale = {
  id: 'scale-sss-default',
  name: 'WAEC / SSS Default Scale',
  levelBand: LevelBand.SENIOR,
  roundingMode: 'half_up',
  isDefault: true,
  bands: [
    { grade: 'A1', min: 75, max: 100, remark: 'Excellent', points: 1 },
    { grade: 'B2', min: 70, max: 74, remark: 'Very Good', points: 2 },
    { grade: 'B3', min: 65, max: 69, remark: 'Good', points: 3 },
    { grade: 'C4', min: 60, max: 64, remark: 'Credit', points: 4 },
    { grade: 'C5', min: 55, max: 59, remark: 'Credit', points: 5 },
    { grade: 'C6', min: 50, max: 54, remark: 'Credit', points: 6 },
    { grade: 'D7', min: 45, max: 49, remark: 'Pass', points: 7 },
    { grade: 'E8', min: 40, max: 44, remark: 'Pass', points: 8 },
    { grade: 'F9', min: 0, max: 39, remark: 'Fail', points: 9 },
  ],
};

export const DEFAULT_JSS_GRADING_SCALE: GradingScale = {
  id: 'scale-jss-default',
  name: 'JSS Default Scale',
  levelBand: LevelBand.JUNIOR,
  roundingMode: 'half_up',
  isDefault: true,
  bands: [
    { grade: 'A', min: 70, max: 100, remark: 'Distinction', points: 1 },
    { grade: 'B', min: 60, max: 69, remark: 'Upper Credit', points: 2 },
    { grade: 'C', min: 50, max: 59, remark: 'Credit', points: 3 },
    { grade: 'D', min: 45, max: 49, remark: 'Pass', points: 4 },
    { grade: 'E', min: 40, max: 44, remark: 'Marginal Pass', points: 5 },
    { grade: 'F', min: 0, max: 39, remark: 'Fail', points: 6 },
  ],
};

export function validateGradingBands(bands: GradeBand[]): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!bands.length) return { valid: false, errors: ['At least one grade band is required.'] };

  const sorted = [...bands].sort((a, b) => a.min - b.min);
  if (sorted[0].min !== 0) errors.push(`Lowest band must start at 0 (starts at ${sorted[0].min}).`);
  if (sorted[sorted.length - 1].max !== 100) {
    errors.push(`Highest band must end at 100 (ends at ${sorted[sorted.length - 1].max}).`);
  }

  for (let i = 0; i < sorted.length; i++) {
    const b = sorted[i];
    if (!b.grade.trim()) errors.push(`Band #${i + 1} is missing a grade label.`);
    if (b.min > b.max) errors.push(`Band ${b.grade} has min (${b.min}) greater than max (${b.max}).`);
    if (i > 0) {
      const prev = sorted[i - 1];
      if (b.min <= prev.max) {
        errors.push(`Band ${b.grade} (${b.min}-${b.max}) overlaps with ${prev.grade} (${prev.min}-${prev.max}).`);
      } else if (b.min > prev.max + 1) {
        errors.push(`Gap detected between ${prev.grade} (max ${prev.max}) and ${b.grade} (min ${b.min}).`);
      }
    }
  }
  return { valid: errors.length === 0, errors };
}

export function roundScore(score: number, mode: GradingScale['roundingMode']): number {
  if (!Number.isFinite(score)) throw new Error(`Invalid score: ${score}`);
  const clamped = Math.max(0, Math.min(100, score));
  if (mode === 'half_up') return Math.floor(clamped + 0.5);
  if (mode === 'floor') return Math.floor(clamped);
  return clamped;
}

export function resolveGrade(rawScore: number, scale: GradingScale): {
  roundedScore: number;
  grade: string;
  remark: string;
  points: number;
} {
  const roundedScore = roundScore(rawScore, scale.roundingMode);
  const band = scale.bands.find((b) => roundedScore >= b.min && roundedScore <= b.max);
  if (!band) {
    throw new Error(`No grade band covers rounded score ${roundedScore} in ${scale.name}`);
  }
  return {
    roundedScore,
    grade: band.grade,
    remark: band.remark,
    points: band.points,
  };
}

/**
 * Standard competition ranking (1, 2, 2, 4) for tied averages.
 */
export function assignPositionsWithTies<T extends { averageScore: number }>(
  items: T[]
): Array<T & { position: number }> {
  const sorted = [...items].sort((a, b) => b.averageScore - a.averageScore);
  let lastAvg: number | null = null;
  let lastPos = 0;
  return sorted.map((item, idx) => {
    const roundedAvg = Math.round(item.averageScore * 100);
    if (lastAvg === null || roundedAvg !== lastAvg) {
      lastPos = idx + 1;
      lastAvg = roundedAvg;
    }
    return { ...item, position: lastPos };
  });
}

export function formatOrdinal(n: number): string {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  switch (n % 10) {
    case 1: return `${n}st`;
    case 2: return `${n}nd`;
    case 3: return `${n}rd`;
    default: return `${n}th`;
  }
}
