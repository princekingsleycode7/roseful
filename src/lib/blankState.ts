import { DEFAULT_JSS_GRADING_SCALE, DEFAULT_SSS_GRADING_SCALE } from '../domain/grading.js';
import {
  AccessMode,
  LevelBand,
  NotificationChannel,
  WorkspaceState,
} from '../domain/types.js';

function deriveInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'CL';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function deriveSlug(name: string): string {
  return (
    name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'school'
  );
}

function deriveCode(name: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 0 && !['of', 'the', 'and'].includes(w.toLowerCase()));
  if (words.length >= 2) {
    return words
      .slice(0, 3)
      .map((w) => w[0].toUpperCase())
      .join('');
  }
  return (words[0] || 'SCH').slice(0, 3).toUpperCase();
}

export function createBlankSchoolState(
  schoolId: string,
  schoolName: string,
  adminEmail: string
): WorkspaceState {
  const safeName = schoolName.trim() || 'New School';
  const safeId = schoolId.trim() || `school-${Date.now()}`;
  const slug = deriveSlug(safeName);
  const code = deriveCode(safeName);
  const logoText = deriveInitials(safeName);

  return {
    school: {
      id: safeId,
      name: safeName,
      slug,
      code,
      motto: '',
      address: '',
      phone: '',
      email: adminEmail.trim().toLowerCase(),
      primaryColor: '#141517',
      accentColor: '#4c8bf5',
      logoText,
      timezone: 'Africa/Lagos',
      requireMfaForAdmins: false,
      resultPinLength: 6,
      resultOtpExpiryMinutes: 60,
      resultMaxLookupAttempts: 3,
      ownerId: safeId,
    },
    sessions: [
      {
        id: 'sess-2627',
        name: '2026/2027',
        startsOn: '2026-09-14',
        endsOn: '2027-07-23',
        isCurrent: true,
      },
    ],
    terms: [
      {
        id: 'term-1',
        sessionId: 'sess-2627',
        termNumber: 1,
        name: 'First Term',
        startsOn: '2026-09-14',
        endsOn: '2026-12-18',
        nextTermBeginsOn: '2027-01-11',
        isCurrent: true,
      },
    ],
    classes: [],
    subjects: [],
    assessmentSchemes: [
      {
        id: 'scheme-sss',
        name: 'SSS Standard (20 / 20 / 60)',
        levelBand: LevelBand.SENIOR,
        totalMax: 100,
        isDefault: true,
        components: [
          { key: 'ca1', label: 'CA 1', maxScore: 20 },
          { key: 'ca2', label: 'CA 2', maxScore: 20 },
          { key: 'exam', label: 'Exam', maxScore: 60 },
        ],
      },
      {
        id: 'scheme-jss',
        name: 'JSS Standard (20 / 20 / 60)',
        levelBand: LevelBand.JUNIOR,
        totalMax: 100,
        isDefault: true,
        components: [
          { key: 'ca1', label: 'CA 1', maxScore: 20 },
          { key: 'ca2', label: 'CA 2', maxScore: 20 },
          { key: 'exam', label: 'Exam', maxScore: 60 },
        ],
      },
    ],
    gradingScales: [DEFAULT_SSS_GRADING_SCALE, DEFAULT_JSS_GRADING_SCALE],
    guardians: [],
    students: [],
    staff: [],
    scoreSheets: [],
    reportCards: [],
    accessRules: [
      {
        id: `rule-${safeId}-t1`,
        schoolId: safeId,
        termId: 'term-1',
        mode: AccessMode.FREE,
        freeUntilIso: '2027-01-15T22:59:59Z',
        priceKobo: 0,
        enforceFeeHold: false,
      },
    ],
    entitlements: [],
    accessAttempts: [],
    feeStructures: [],
    invoices: [],
    payments: [],
    ledgerEntries: [],
    templates: [
      {
        id: 'tpl-fee-due',
        eventType: 'fee_reminder',
        channel: NotificationChannel.WHATSAPP,
        subject: 'School Fees Reminder',
        body: 'Dear {{guardian}}, {{student}} has an outstanding balance of {{balance}} for {{term}} due {{dueDate}}.',
        active: true,
      },
      {
        id: 'tpl-result-pub',
        eventType: 'result_published',
        channel: NotificationChannel.SMS,
        subject: 'Results Published',
        body: '{{school}}: {{term}} results for {{student}} ({{admissionNo}}) are now published.',
        active: true,
      },
      {
        id: 'tpl-receipt',
        eventType: 'payment_receipt',
        channel: NotificationChannel.EMAIL,
        subject: 'Payment Receipt {{receiptNo}}',
        body: 'Thank you {{guardian}}. We received {{amount}} for {{student}}. Receipt: {{receiptNo}}.',
        active: true,
      },
    ],
    outbox: [],
    attendance: [],
    timetable: [],
    auditLog: [],
    healthNotes: [],
    mfaVerifiedSession: false,
  };
}
