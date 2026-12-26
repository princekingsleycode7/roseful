import { AssessmentScheme, ExtractedCell, ScoreSheet, ScoreSheetRow, SheetStatus } from './types.js';

export function validateAssessmentScheme(scheme: AssessmentScheme): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!scheme.components.length) {
    return { valid: false, errors: ['At least one assessment component is required.'] };
  }
  const seenKeys = new Set<string>();
  let sum = 0;
  for (const c of scheme.components) {
    if (!c.key.trim()) errors.push('Component key cannot be empty.');
    if (seenKeys.has(c.key)) errors.push(`Duplicate component key "${c.key}".`);
    seenKeys.add(c.key);
    if (!Number.isInteger(c.maxScore) || c.maxScore <= 0) {
      errors.push(`Component "${c.label}" maxScore must be a positive integer.`);
    }
    sum += c.maxScore;
  }
  if (sum !== scheme.totalMax) {
    errors.push(`Component max scores sum to ${sum}, expected ${scheme.totalMax}.`);
  }
  return { valid: errors.length === 0, errors };
}

export interface RawExtractionRow {
  rowNumber: number;
  studentNumber?: string | null;
  subjectCode?: string | null;
  subjectName?: string | null;
  scores: Array<{
    key: string;
    value: number | null;
    confidence: number;
    unreadable: boolean;
    absent: boolean;
  }>;
}

export function validateAndFlagExtraction(
  rows: ScoreSheetRow[],
  scheme: AssessmentScheme,
  options?: { confidenceThreshold?: number; unusualJumpThreshold?: number }
): {
  flaggedRows: ScoreSheetRow[];
  unresolvedFlagCount: number;
  rowIssues: string[];
} {
  const confidenceThreshold = options?.confidenceThreshold ?? 0.8;
  const maxByKey = new Map(scheme.components.map((c) => [c.key, c.maxScore]));
  const rowIssues: string[] = [];
  const seenIdentity = new Set<string>();
  let unresolvedFlagCount = 0;

  const flaggedRows = rows.map((row) => {
    const idKey = `${row.studentId}::${row.subjectId}`;
    let rowFlag: string | undefined = undefined;
    if (seenIdentity.has(idKey)) {
      rowFlag = 'Duplicate student/subject row detected';
      rowIssues.push(`Row ${row.rowNumber}: ${rowFlag}`);
    }
    seenIdentity.add(idKey);

    const cells: ExtractedCell[] = row.cells.map((cell) => {
      const max = maxByKey.get(cell.key);
      let flag: string | undefined;

      if (max === undefined) {
        flag = `Unknown component "${cell.key}"`;
      } else if (cell.unreadable) {
        flag = 'Unreadable handwriting — manual entry required';
      } else if (cell.value !== null && (cell.value < 0 || cell.value > max || !Number.isFinite(cell.value))) {
        flag = `Out of range (max ${max})`;
      } else if (cell.value === null && cell.blankOrAbsent === 'blank') {
        flag = 'Blank cell — confirm absent or enter 0';
      } else if (cell.confidence < confidenceThreshold) {
        flag = `Low confidence (${Math.round(cell.confidence * 100)}%)`;
      }

      const resolved = !flag || cell.resolved;
      if (!resolved) unresolvedFlagCount += 1;

      return { ...cell, flag, resolved };
    });

    return { ...row, cells, rowFlag };
  });

  return { flaggedRows, unresolvedFlagCount, rowIssues };
}

export function canConfirmScoreSheet(sheet: ScoreSheet, scheme: AssessmentScheme): {
  allowed: boolean;
  reasons: string[];
} {
  const reasons: string[] = [];
  if (sheet.status === SheetStatus.APPROVED || sheet.status === SheetStatus.PUBLISHED) {
    reasons.push('Approved or published score sheets are locked and cannot be overwritten directly.');
  }
  const maxByKey = new Map(scheme.components.map((c) => [c.key, c.maxScore]));
  const seen = new Set<string>();

  for (const row of sheet.rows) {
    const key = `${row.studentId}::${row.subjectId}`;
    if (seen.has(key)) reasons.push(`Duplicate entry for ${row.studentName} — ${row.subjectName}.`);
    seen.add(key);

    for (const cell of row.cells) {
      const max = maxByKey.get(cell.key);
      if (max === undefined) {
        reasons.push(`Unknown component "${cell.key}" in row ${row.rowNumber}.`);
        continue;
      }
      if (!cell.resolved) {
        reasons.push(`Row ${row.rowNumber} (${row.subjectName}) ${cell.key}: unresolved flag (${cell.flag || 'needs review'}).`);
      }
      if (cell.blankOrAbsent === 'present') {
        if (cell.value === null || !Number.isFinite(cell.value)) {
          reasons.push(`Row ${row.rowNumber} (${row.subjectName}) ${cell.key}: missing score.`);
        } else if (cell.value < 0 || cell.value > max) {
          reasons.push(`Row ${row.rowNumber} (${row.subjectName}) ${cell.key}: score ${cell.value} exceeds max ${max}.`);
        }
      }
      if (cell.blankOrAbsent === 'blank') {
        reasons.push(`Row ${row.rowNumber} (${row.subjectName}) ${cell.key}: confirm blank as Absent or enter a score.`);
      }
    }
  }
  return { allowed: reasons.length === 0, reasons };
}

const VALID_TRANSITIONS: Record<SheetStatus, SheetStatus[]> = {
  [SheetStatus.DRAFT]: [SheetStatus.SUBMITTED],
  [SheetStatus.REJECTED]: [SheetStatus.SUBMITTED],
  [SheetStatus.SUBMITTED]: [SheetStatus.FORM_REVIEWED, SheetStatus.REJECTED],
  [SheetStatus.FORM_REVIEWED]: [SheetStatus.APPROVED, SheetStatus.REJECTED],
  [SheetStatus.APPROVED]: [SheetStatus.PUBLISHED],
  [SheetStatus.PUBLISHED]: [],
};

export function canTransitionSheetStatus(
  from: SheetStatus,
  to: SheetStatus,
  reason?: string
): { allowed: boolean; error?: string } {
  const allowedNext = VALID_TRANSITIONS[from] || [];
  if (!allowedNext.includes(to)) {
    return { allowed: false, error: `Invalid transition from ${from} to ${to}.` };
  }
  if (to === SheetStatus.REJECTED && (!reason || reason.trim().length < 3)) {
    return { allowed: false, error: 'A rejection reason (at least 3 characters) is required.' };
  }
  return { allowed: true };
}

export function computeRowTotal(row: ScoreSheetRow): number {
  return row.cells.reduce((sum, c) => {
    if (c.blankOrAbsent === 'absent' || c.value === null) return sum;
    return sum + c.value;
  }, 0);
}
