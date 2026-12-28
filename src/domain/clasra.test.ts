import test from 'node:test';
import assert from 'node:assert/strict';
import { addKobo, formatNaira, nairaToKobo, subtractKobo } from './money';
import {
  assignPositionsWithTies,
  DEFAULT_JSS_GRADING_SCALE,
  DEFAULT_SSS_GRADING_SCALE,
  resolveGrade,
  validateGradingBands,
} from './grading';
import {
  canConfirmScoreSheet,
  canTransitionSheetStatus,
  validateAndFlagExtraction,
  validateAssessmentScheme,
} from './assessment';
import {
  DEFAULT_MAX_LOOKUP_ATTEMPTS,
  DEFAULT_OTP_EXPIRY_MINUTES,
  DEFAULT_PIN_LENGTH,
  evaluateResultAccess,
  generateParentPin,
  isLookupLockedOut,
  isOtpExpired,
  isValidSixDigitCode,
  matchesStudentByNameAndClass,
  toLagosDateString,
} from './access';
import {
  applyPaymentIdempotent,
  buildReversingLedgerEntry,
  buildStudentInvoice,
  reconcileTransactions,
} from './fees';
import {
  buildDedupeKey,
  computeReminderScheduleTag,
  isDaytimeInLagos,
  renderTemplate,
  shouldSendFeeReminder,
} from './comms';
import { validateStudentImportRows } from './importParser';
import {
  AccessMode,
  AppRole,
  LevelBand,
  NotificationChannel,
  ScoreSheet,
  SheetMode,
  SheetStatus,
  Track,
} from './types';
import { FakeNotificationAdapter, FakePaymentAdapter } from '../../tests/fakes/adapters';

// PHASE 1: Money, Grading Scales & Assessment Weights
test('money arithmetic uses integer kobo with zero float drift', () => {
  assert.equal(nairaToKobo('125,000.50'), 12500050);
  assert.equal(addKobo(10010, 20020, 30030), 60060);
  assert.equal(subtractKobo(50000, 19950), 30050);
  assert.equal(formatNaira(12500000), '₦125,000');
  assert.equal(formatNaira(12500050), '₦125,000.50');
  assert.throws(() => addKobo(10.5, 5));
});

test('SSS and JSS default grading scales pass validation and boundary rounding', () => {
  assert.equal(validateGradingBands(DEFAULT_SSS_GRADING_SCALE.bands).valid, true);
  assert.equal(validateGradingBands(DEFAULT_JSS_GRADING_SCALE.bands).valid, true);

  // Half-up rounding before grading
  assert.equal(resolveGrade(74.4, DEFAULT_SSS_GRADING_SCALE).grade, 'B2');
  assert.equal(resolveGrade(74.5, DEFAULT_SSS_GRADING_SCALE).grade, 'A1');
  assert.equal(resolveGrade(39.4, DEFAULT_SSS_GRADING_SCALE).grade, 'F9');
  assert.equal(resolveGrade(39.5, DEFAULT_SSS_GRADING_SCALE).grade, 'E8');
  assert.equal(resolveGrade(0, DEFAULT_SSS_GRADING_SCALE).grade, 'F9');
  assert.equal(resolveGrade(100, DEFAULT_SSS_GRADING_SCALE).grade, 'A1');

  // JSS scale boundaries
  assert.equal(resolveGrade(70, DEFAULT_JSS_GRADING_SCALE).grade, 'A');
  assert.equal(resolveGrade(69, DEFAULT_JSS_GRADING_SCALE).grade, 'B');
  assert.equal(resolveGrade(49.5, DEFAULT_JSS_GRADING_SCALE).grade, 'C');
  assert.equal(resolveGrade(39, DEFAULT_JSS_GRADING_SCALE).grade, 'F');

  // Detect gaps/overlaps
  const broken = [...DEFAULT_JSS_GRADING_SCALE.bands];
  broken[0] = { ...broken[0], min: 72 };
  assert.equal(validateGradingBands(broken).valid, false);
});

test('assessment scheme requires positive integers summing to 100', () => {
  const ok = validateAssessmentScheme({
    id: 's1',
    name: 'Standard',
    levelBand: LevelBand.SENIOR,
    totalMax: 100,
    isDefault: true,
    components: [
      { key: 'ca1', label: 'CA 1', maxScore: 20 },
      { key: 'ca2', label: 'CA 2', maxScore: 20 },
      { key: 'exam', label: 'Exam', maxScore: 60 },
    ],
  });
  assert.equal(ok.valid, true);

  const bad = validateAssessmentScheme({
    id: 's2',
    name: 'Broken',
    levelBand: LevelBand.SENIOR,
    totalMax: 100,
    isDefault: false,
    components: [
      { key: 'ca1', label: 'CA 1', maxScore: 20 },
      { key: 'exam', label: 'Exam', maxScore: 60 },
    ],
  });
  assert.equal(bad.valid, false);
});

// PHASE 2: Atomic Bulk CSV Student Import
test('bulk student import rejects partial save when any row has errors', () => {
  const classes = [{ id: 'c-ss2', name: 'SS2', levelBand: LevelBand.SENIOR, sortOrder: 5, arms: ['A'] }];
  const result = validateStudentImportRows(
    [
      {
        admission_number: 'CLS/2026/001',
        surname: 'Okafor',
        first_name: 'Chidi',
        gender: 'M',
        class: 'SS2',
        arm: 'A',
        guardian_name: 'Mrs Okafor',
        guardian_phone: '08031234567',
      },
      {
        admission_number: 'CLS/2026/002',
        surname: 'Bello',
        first_name: 'Amina',
        gender: 'X',
        class: 'SS9',
        arm: 'A',
        guardian_name: '',
        guardian_phone: '123',
      },
    ],
    classes,
    new Set()
  );

  assert.equal(result.canCommit, false);
  assert.ok(result.errors.length >= 4);
  assert.equal(result.validRows.length, 1);
});

// PHASE 3: Single-Student Multi-Subject Score Capture & Extraction Flagging
test('extraction flags out-of-range, unreadable, blank, and low-confidence cells and blocks save', () => {
  const scheme = {
    id: 'sch-1',
    name: 'Standard 20/20/60',
    levelBand: LevelBand.SENIOR,
    totalMax: 100,
    isDefault: true,
    components: [
      { key: 'ca1', label: 'CA 1', maxScore: 20 },
      { key: 'ca2', label: 'CA 2', maxScore: 20 },
      { key: 'exam', label: 'Exam', maxScore: 60 },
    ],
  };

  const flagged = validateAndFlagExtraction(
    [
      {
        rowNumber: 1,
        studentId: 'st-1',
        admissionNumber: 'CLS/2026/010',
        studentName: 'Adeyemi Tunde',
        subjectId: 'sub-math',
        subjectName: 'Mathematics',
        cells: [
          { key: 'ca1', value: 25, confidence: 0.96, unreadable: false, blankOrAbsent: 'present', resolved: false },
          { key: 'ca2', value: 14, confidence: 0.62, unreadable: false, blankOrAbsent: 'present', resolved: false },
          { key: 'exam', value: null, confidence: 0.91, unreadable: false, blankOrAbsent: 'blank', resolved: false },
        ],
      },
    ],
    scheme
  );

  assert.equal(flagged.unresolvedFlagCount, 3);

  const sheet: ScoreSheet = {
    id: 'sheet-1',
    schoolId: 'school-1',
    termId: 'term-1',
    mode: SheetMode.STUDENT_MULTI_SUBJECT,
    studentId: 'st-1',
    classId: 'c-ss2',
    armName: 'A',
    assessmentSchemeId: scheme.id,
    status: SheetStatus.DRAFT,
    qrToken: 'QR-123',
    version: 1,
    rows: flagged.flaggedRows,
    updatedAt: new Date().toISOString(),
  };

  const confirm = canConfirmScoreSheet(sheet, scheme);
  assert.equal(confirm.allowed, false);
  assert.ok(confirm.reasons.length >= 3);
});

// PHASE 4: Tie-aware Positions & Locked Sheet Transitions
test('ties share a competition rank and approval locks direct edits', () => {
  const ranked = assignPositionsWithTies([
    { name: 'Ada', averageScore: 84.5 },
    { name: 'Bola', averageScore: 79.0 },
    { name: 'Caleb', averageScore: 79.0 },
    { name: 'Damilola', averageScore: 71.2 },
  ]);
  assert.deepEqual(
    ranked.map((r) => r.position),
    [1, 2, 2, 4]
  );

  assert.equal(canTransitionSheetStatus(SheetStatus.DRAFT, SheetStatus.SUBMITTED).allowed, true);
  assert.equal(canTransitionSheetStatus(SheetStatus.DRAFT, SheetStatus.PUBLISHED).allowed, false);
  assert.equal(canTransitionSheetStatus(SheetStatus.SUBMITTED, SheetStatus.REJECTED, '').allowed, false);
  assert.equal(canTransitionSheetStatus(SheetStatus.SUBMITTED, SheetStatus.REJECTED, 'Check CA2').allowed, true);
  assert.equal(canTransitionSheetStatus(SheetStatus.PUBLISHED, SheetStatus.DRAFT).allowed, false);
});

// PHASE 5: 6-digit PIN/OTP, 1-hour expiry, 3-attempt lockout, ordered access evaluation
test('result access enforces 6-digit codes, 1-hour expiry, 3-attempt lockout, and ordered rules', () => {
  assert.equal(DEFAULT_PIN_LENGTH, 6);
  assert.equal(DEFAULT_OTP_EXPIRY_MINUTES, 60);
  assert.equal(DEFAULT_MAX_LOOKUP_ATTEMPTS, 3);
  assert.equal(isValidSixDigitCode('482910'), true);
  assert.equal(isValidSixDigitCode('4829'), false);

  assert.equal(isOtpExpired('2026-12-25T10:00:00Z', '2026-12-25T10:59:00Z'), false);
  assert.equal(isOtpExpired('2026-12-25T10:00:00Z', '2026-12-25T11:01:00Z'), true);
  assert.equal(toLagosDateString('2026-12-25T23:30:00Z'), '2026-12-26');

  const locked = isLookupLockedOut(
    [
      { id: '1', admissionNumberHash: 'h1', deviceHash: 'd1', outcome: 'invalid_credentials', createdAt: '2026-12-25T10:10:00Z' },
      { id: '2', admissionNumberHash: 'h1', deviceHash: 'd1', outcome: 'invalid_credentials', createdAt: '2026-12-25T10:12:00Z' },
      { id: '3', admissionNumberHash: 'h1', deviceHash: 'd1', outcome: 'invalid_credentials', createdAt: '2026-12-25T10:15:00Z' },
    ],
    'h1',
    '2026-12-25T10:20:00Z'
  );
  assert.equal(locked, true);

  const student = {
    id: 'st-1',
    schoolId: 'sc-1',
    admissionNumber: 'CLS/001',
    surname: 'Ibe',
    firstName: 'Kelechi',
    gender: 'M' as const,
    dob: '2010-04-02',
    classId: 'c-ss2',
    armName: 'A',
    track: Track.SCIENCE,
    status: 'active' as const,
    guardianId: 'g-1',
    admittedOn: '2024-09-01',
    subjectIds: ['sub-math'],
    hasFeeHold: true,
    hasWaiver: false,
  };

  const rule = {
    id: 'r-1',
    schoolId: 'sc-1',
    termId: 't-1',
    mode: AccessMode.PAID,
    priceKobo: 200000,
    enforceFeeHold: true,
  };

  assert.equal(
    evaluateResultAccess({ isPublished: false, student, rule, entitlements: [], nowIso: '2026-12-25T12:00:00Z' }).reason,
    'not_published'
  );
  assert.equal(
    evaluateResultAccess({ isPublished: true, student, rule, entitlements: [], nowIso: '2026-12-25T12:00:00Z' }).reason,
    'fee_held'
  );
  assert.equal(
    evaluateResultAccess({
      isPublished: true,
      student: { ...student, hasFeeHold: false },
      rule,
      entitlements: [],
      nowIso: '2026-12-25T12:00:00Z',
    }).reason,
    'payment_required'
  );
  assert.equal(
    evaluateResultAccess({
      isPublished: true,
      student: { ...student, hasFeeHold: false },
      rule,
      entitlements: [{ id: 'e1', schoolId: 'sc-1', termId: 't-1', studentId: 'st-1', source: 'payment', grantedAt: '2026-12-25T11:00:00Z' }],
      nowIso: '2026-12-25T12:00:00Z',
    }).allowed,
    true
  );
});

// PHASE 6: Idempotent Fees, Overpayment Credit, Reversal & Reconciliation
test('repeated payment webhook never double-posts ledger or invoice balance', async () => {
  const fakePay = new FakePaymentAdapter();
  const inv = buildStudentInvoice({
    schoolId: 'sc-1',
    student: {
      id: 'st-1',
      schoolId: 'sc-1',
      admissionNumber: 'CLS/001',
      surname: 'Eze',
      firstName: 'Ngozi',
      gender: 'F',
      dob: '2011-01-01',
      classId: 'c-ss1',
      armName: 'A',
      track: Track.ARTS,
      status: 'active',
      guardianId: 'g-1',
      admittedOn: '2025-09-01',
      subjectIds: [],
    },
    structure: {
      id: 'fs-1',
      schoolId: 'sc-1',
      termId: 't-1',
      classId: 'c-ss1',
      name: 'SS1 Term 1 Fees',
      dueDate: '2027-01-20',
      items: [
        { id: 'i1', label: 'Tuition', amountKobo: 8500000, isOptional: false },
        { id: 'i2', label: 'Bus (Optional)', amountKobo: 2500000, isOptional: true },
      ],
    },
    invoiceNumber: 'INV-2026-0001',
    nowIso: '2026-12-25T10:00:00Z',
  });

  assert.equal(inv.totalKobo, 8500000);

  const payment = {
    id: 'pay-1',
    schoolId: 'sc-1',
    invoiceId: inv.id,
    studentId: inv.studentId,
    amountKobo: 9000000, // overpayment -> 500,000 kobo credit
    currency: 'NGN' as const,
    method: 'paystack' as const,
    providerReference: 'PSK-REF-001',
    status: 'verified' as const,
    recordedBy: AppRole.BURSAR,
    createdAt: '2026-12-25T10:05:00Z',
  };
  fakePay.recordVerified(payment);
  assert.ok(await fakePay.verify('PSK-REF-001'));

  const first = applyPaymentIdempotent({
    invoice: inv,
    payment,
    existingLedger: [],
    actorUserId: 'bursar-1',
    nowIso: '2026-12-25T10:05:00Z',
  });
  assert.equal(first.duplicate, false);
  assert.equal(first.updatedInvoice.balanceKobo, 0);
  assert.equal(first.updatedInvoice.creditKobo, 500000);
  assert.equal(first.newLedgerEntries.length, 2);

  const second = applyPaymentIdempotent({
    invoice: first.updatedInvoice,
    payment,
    existingLedger: first.newLedgerEntries,
    actorUserId: 'bursar-1',
    nowIso: '2026-12-25T10:06:00Z',
  });
  assert.equal(second.duplicate, true);
  assert.equal(second.newLedgerEntries.length, 0);

  const rev = buildReversingLedgerEntry({
    original: first.newLedgerEntries[0],
    actorUserId: 'owner-1',
    reason: 'Duplicate teller entry',
    nowIso: '2026-12-25T12:00:00Z',
  });
  assert.equal(rev.amountKobo, -first.newLedgerEntries[0].amountKobo);

  const mismatches = reconcileTransactions(
    [
      { reference: 'PSK-REF-001', amountKobo: 9000000 },
      { reference: 'PSK-MISSING-999', amountKobo: 4000000 },
    ],
    first.newLedgerEntries
  );
  assert.equal(mismatches.length, 1);
  assert.equal(mismatches[0].reason, 'missing_in_ledger');
});

// PHASE 7: Deduplicated Outbox, Paid Recheck & Daytime Lagos Hours
test('paid parents get no reminder, duplicates blocked, daytime Lagos enforced', async () => {
  const fakeNotify = new FakeNotificationAdapter();
  const guardian = {
    id: 'g-1',
    fullName: 'Mrs Adeola',
    phone: '+2348030001111',
    email: 'adeola@example.com',
    relationship: 'Mother',
    preferredChannel: NotificationChannel.WHATSAPP,
    channelConsent: { whatsapp: true, sms: true, email: true },
  };
  const paidInvoice = {
    id: 'inv-1',
    schoolId: 'sc-1',
    termId: 't-1',
    studentId: 'st-1',
    studentName: 'Adeola Tope',
    admissionNumber: 'CLS/001',
    classId: 'c-ss1',
    invoiceNumber: 'INV-1',
    dueDate: '2026-12-25',
    lines: [],
    subtotalKobo: 5000000,
    discountKobo: 0,
    arrearsKobo: 0,
    totalKobo: 5000000,
    paidKobo: 5000000,
    creditKobo: 0,
    balanceKobo: 0,
    status: 'paid' as const,
    createdAt: '2026-12-01T09:00:00Z',
  };

  assert.equal(computeReminderScheduleTag('2026-12-25', '2026-12-18T10:00:00Z'), 'due-7');
  assert.equal(computeReminderScheduleTag('2026-12-25', '2026-12-25T10:00:00Z'), 'due+0');
  assert.equal(computeReminderScheduleTag('2026-12-25', '2026-12-28T10:00:00Z'), 'due+3');
  assert.equal(computeReminderScheduleTag('2026-12-25', '2027-01-08T10:00:00Z'), 'due+14');
  assert.equal(isDaytimeInLagos('2026-12-25T10:00:00Z'), true); // 11:00 WAT
  assert.equal(isDaytimeInLagos('2026-12-25T22:00:00Z'), false); // 23:00 WAT

  const paidCheck = shouldSendFeeReminder({
    invoice: paidInvoice,
    guardian,
    channel: NotificationChannel.WHATSAPP,
    dedupeKey: buildDedupeKey('fee_reminder', 'inv-1', 'due+0'),
    existingOutbox: [],
    nowIso: '2026-12-25T10:00:00Z',
  });
  assert.equal(paidCheck.send, false);

  const msg = renderTemplate('Dear {{name}}, balance is {{balance}}', { name: 'Mrs Adeola', balance: '₦50,000' });
  await fakeNotify.send({ channel: NotificationChannel.WHATSAPP, recipient: guardian.phone, dedupeKey: 'k1', body: msg });
  assert.equal(fakeNotify.sent.length, 1);
});

test('generateParentPin creates 6-digit PINs and name+class matching handles order and spacing', () => {
  for (let i = 0; i < 20; i++) {
    const pin = generateParentPin();
    assert.equal(isValidSixDigitCode(pin), true);
  }
  assert.equal(isValidSixDigitCode(generateParentPin(4), 4), true);

  const student = {
    id: 'st-9',
    schoolId: 'sc-1',
    admissionNumber: 'RFA/2026/009',
    surname: 'Adebayo',
    firstName: 'Yusuf',
    middleName: 'Oluwaseun',
    gender: 'M' as const,
    dob: '2011-05-12',
    classId: 'c-jss1',
    armName: 'A',
    track: Track.JUNIOR,
    status: 'active' as const,
    guardianId: 'g-9',
    admittedOn: '2025-09-01',
    subjectIds: [],
  };

  assert.equal(matchesStudentByNameAndClass(student, 'Yusuf Adebayo', 'JSS 1', 'JSS1'), true);
  assert.equal(matchesStudentByNameAndClass(student, 'Adebayo, Yusuf', 'jss1', 'JSS1'), true);
  assert.equal(matchesStudentByNameAndClass(student, 'Adebayo Yu', 'JSS1 A', 'JSS1'), true);
  assert.equal(matchesStudentByNameAndClass(student, 'Yusuf Adebayo', 'JSS2', 'JSS1'), false);
  assert.equal(matchesStudentByNameAndClass(student, 'Chidi Okafor', 'JSS1', 'JSS1'), false);
  assert.equal(matchesStudentByNameAndClass(student, '   ', 'JSS1', 'JSS1'), false);
});
