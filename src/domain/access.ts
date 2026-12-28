import { AccessAttempt, AccessEntitlement, AccessMode, AccessRule, Student } from './types.js';

export const DEFAULT_PIN_LENGTH = 6;
export const DEFAULT_OTP_EXPIRY_MINUTES = 60;
export const DEFAULT_MAX_LOOKUP_ATTEMPTS = 3;

export function isValidSixDigitCode(code: string, expectedLength = DEFAULT_PIN_LENGTH): boolean {
  const regex = new RegExp(`^\\d{${expectedLength}}$`);
  return regex.test(code.trim());
}

/**
 * Formats an ISO timestamp as YYYY-MM-DD in Africa/Lagos (UTC+1, no DST).
 */
export function toLagosDateString(isoOrDate: string | Date): string {
  const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  const lagosMs = d.getTime() + 60 * 60 * 1000; // Africa/Lagos is permanently UTC+1
  const shifted = new Date(lagosMs);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const day = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function isBeforeOrOnLagos(nowIso: string, cutoffIso: string): boolean {
  return new Date(nowIso).getTime() <= new Date(cutoffIso).getTime();
}

export function isOtpExpired(createdAtIso: string, nowIso: string, expiryMinutes = DEFAULT_OTP_EXPIRY_MINUTES): boolean {
  const expiresAt = new Date(createdAtIso).getTime() + expiryMinutes * 60 * 1000;
  return new Date(nowIso).getTime() > expiresAt;
}

export function isLookupLockedOut(
  attempts: AccessAttempt[],
  admissionNumberHash: string,
  nowIso: string,
  maxAttempts = DEFAULT_MAX_LOOKUP_ATTEMPTS,
  windowMinutes = 60
): boolean {
  const cutoff = new Date(nowIso).getTime() - windowMinutes * 60 * 1000;
  const recentFailures = attempts.filter(
    (a) =>
      a.admissionNumberHash === admissionNumberHash &&
      a.outcome !== 'ok' &&
      new Date(a.createdAt).getTime() >= cutoff
  );
  return recentFailures.length >= maxAttempts;
}

export type AccessDecision =
  | { allowed: true; reason: 'free' | 'free_window' | 'waiver' | 'entitlement' }
  | { allowed: false; reason: 'not_published' | 'fee_held' | 'payment_required'; amountDueKobo?: number };

/**
 * Exact server-enforced result access evaluation order:
 * 1. Published check
 * 2. Fee hold check
 * 3. Waiver check
 * 4. Existing entitlement check
 * 5. Access rule (free / free_until / paid) in Africa/Lagos time
 */
export function evaluateResultAccess(params: {
  isPublished: boolean;
  student: Student;
  rule: AccessRule;
  entitlements: AccessEntitlement[];
  nowIso: string;
}): AccessDecision {
  const { isPublished, student, rule, entitlements, nowIso } = params;

  if (!isPublished) {
    return { allowed: false, reason: 'not_published' };
  }
  if (rule.enforceFeeHold && student.hasFeeHold && !student.hasWaiver) {
    return { allowed: false, reason: 'fee_held' };
  }
  if (student.hasWaiver) {
    return { allowed: true, reason: 'waiver' };
  }
  const hasEntitlement = entitlements.some(
    (e) => e.studentId === student.id && e.termId === rule.termId
  );
  if (hasEntitlement) {
    return { allowed: true, reason: 'entitlement' };
  }
  if (rule.mode === AccessMode.FREE) {
    return { allowed: true, reason: 'free' };
  }
  if (rule.mode === AccessMode.FREE_UNTIL && rule.freeUntilIso) {
    if (isBeforeOrOnLagos(nowIso, rule.freeUntilIso)) {
      return { allowed: true, reason: 'free_window' };
    }
  }
  return {
    allowed: false,
    reason: 'payment_required',
    amountDueKobo: rule.priceKobo,
  };
}

/**
 * Generates a cryptographically random numeric Parent Result PIN (default 6 digits).
 * Works in both browser and Node 22 via Web Crypto API.
 */
export function generateParentPin(length = DEFAULT_PIN_LENGTH): string {
  const digits = Math.max(4, Math.min(12, Math.floor(length)));
  const max = 10 ** digits;
  const min = 10 ** (digits - 1);
  const span = max - min;
  const buf = new Uint32Array(1);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(buf);
    return String(min + (buf[0] % span));
  }
  return String(min + (Date.now() % span));
}

export function normalizeLookupText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeClassKey(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * Matches a student by full/partial name tokens (order-independent) and class label.
 * e.g. "Yusuf Adebayo" + "JSS 1" matches Student { surname: "Adebayo", firstName: "Yusuf", class: "JSS1" }.
 */
export function matchesStudentByNameAndClass(
  student: Student,
  studentNameInput: string,
  classNameInput: string,
  resolvedClassName?: string
): boolean {
  const inputClassKey = normalizeClassKey(classNameInput);
  if (!inputClassKey) return false;

  const studentClassKeys = [
    normalizeClassKey(resolvedClassName || ''),
    normalizeClassKey(student.classId || ''),
    normalizeClassKey(`${resolvedClassName || ''}${student.armName || ''}`),
  ].filter(Boolean);

  if (!studentClassKeys.includes(inputClassKey)) {
    return false;
  }

  const queryTokens = normalizeLookupText(studentNameInput)
    .split(' ')
    .filter((t) => t.length > 0);
  if (queryTokens.length === 0) return false;

  const studentNameNorm = normalizeLookupText(
    [student.surname, student.firstName, student.middleName].filter(Boolean).join(' ')
  );
  const studentTokens = studentNameNorm.split(' ').filter(Boolean);

  return queryTokens.every((qt) =>
    studentTokens.some((st) => st === qt || (qt.length >= 2 && st.startsWith(qt)))
  );
}

/**
 * Formats an ISO timestamp cleanly in Africa/Lagos timezone (WAT, UTC+1).
 */
export function formatLagosDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat('en-NG', {
      timeZone: 'Africa/Lagos',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(d);
  } catch {
    return toLagosDateString(d);
  }
}

export function formatLagosShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat('en-NG', {
      timeZone: 'Africa/Lagos',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(d);
  } catch {
    return toLagosDateString(d);
  }
}

