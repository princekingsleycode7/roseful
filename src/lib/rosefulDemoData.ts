import { DEFAULT_JSS_GRADING_SCALE, DEFAULT_SSS_GRADING_SCALE, resolveGrade } from '../domain/grading.js';
import {
  AccessAttempt,
  AccessEntitlement,
  AccessMode,
  AppRole,
  AttendanceRecord,
  AuditLogEntry,
  FeeStructure,
  Guardian,
  HealthNote,
  Invoice,
  LedgerEntry,
  LedgerEntryType,
  LevelBand,
  NotificationChannel,
  NotificationOutboxItem,
  PaymentRecord,
  ReportCard,
  ReportCardSubjectLine,
  SchoolClass,
  ScoreSheet,
  ScoreSheetRow,
  SheetMode,
  SheetStatus,
  StaffMember,
  Student,
  Subject,
  TimetableSlot,
  Track,
  WorkspaceState,
} from '../domain/types.js';

export const ROSEFUL_DEMO_EMAIL = 'roseful@gmail.com';

// Deterministic pseudo-random generator so demo records are consistent across reloads
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SURNAMES = [
  'Okafor', 'Adeyemi', 'Bello', 'Nwosu', 'Eze', 'Balogun', 'Ibrahim', 'Adebayo',
  'Okonkwo', 'Ogunleye', 'Suleiman', 'Chukwu', 'Ajayi', 'Lawal', 'Umeh', 'Danjuma',
  'Fashola', 'Oladipo', 'Nnamdi', 'Garba', 'Kalu', 'Ojo', 'Yusuf', 'Akindele',
  'Onuoha', 'Abubakar', 'Akinola', 'Eke', 'Sanusi', 'Obi', 'Olatunji', 'Idris',
  'Nwachukwu', 'Shittu', 'Uche', 'Adeleke', 'Ogbonna', 'Tijani', 'Alabi', 'Anyanwu',
];

const FEMALE_FIRST = [
  'Chisom', 'Toluwani', 'Amina', 'Adaeze', 'Temitope', 'Zainab', 'Ngozi', 'Ifeoma',
  'Folasade', 'Kemi', 'Chidinma', 'Halima', 'Damilola', 'Uchenna', 'Bimpe', 'Rukayat',
  'Amarachi', 'Seyi', 'Mariam', 'Ebere', 'Oyindamola', 'Hauwa', 'Chinelo', 'Simisola',
  'Kelechi', 'Jumoke', 'Sadiya', 'Nneka', 'Eniola', 'Racheal',
];

const MALE_FIRST = [
  'Ibrahim', 'David', 'Chinedu', 'Tunde', 'Emeka', 'Yusuf', 'Samuel', 'Oluwaseun',
  'Kenechukwu', 'Sadiq', 'Daniel', 'Femi', 'Tochukwu', 'Umar', 'Victor', 'Kunle',
  'Somto', 'Mustapha', 'Joshua', 'Sola', 'Chukwuma', 'Bashir', 'Michael', 'Dele',
  'Obinna', 'Farouk', 'Peter', 'Mayowa', 'Ugochukwu', 'Kabir',
];

const TEACHER_REMARKS_HIGH = [
  'An outstanding term. Shows remarkable curiosity and leadership in class.',
  'Consistently diligent and respectful. Keep reaching higher.',
  'Strong analytical grasp across core subjects. Excellent focus.',
];

const TEACHER_REMARKS_MID = [
  'Good steady progress this term. More exam revision will lift grades further.',
  'Pleasant and cooperative learner with solid potential for distinction.',
  'Steady performance. Encouraged to participate more actively in discussions.',
];

const TEACHER_REMARKS_LOW = [
  'Needs closer study routine and extra coaching in core subjects next term.',
  'Encouraged to attend afternoon tutorials and seek help early.',
  'Capable of much better results with consistent homework habits.',
];

function principalRemarkForAverage(avg: number): string {
  if (avg >= 78) return 'Brilliant performance. Promising scholar — maintain this standard.';
  if (avg >= 65) return 'Commendable effort. Well positioned for even stronger results.';
  if (avg >= 52) return 'Satisfactory result. Greater consistency will yield higher grades.';
  return 'Below expected target. Parent-teacher review recommended next term.';
}

function makeTeacherRemark(avg: number, rand: () => number): string {
  const pool = avg >= 72 ? TEACHER_REMARKS_HIGH : avg >= 55 ? TEACHER_REMARKS_MID : TEACHER_REMARKS_LOW;
  return pool[Math.floor(rand() * pool.length)];
}

export function createRosefulDemoState(
  schoolId = 'sch-6a56a67c33a3',
  schoolName = 'ROSEFUL ACADEMY',
  adminEmail = ROSEFUL_DEMO_EMAIL
): WorkspaceState {
  const rand = mulberry32(20261226);
  const code = 'RFA';
  const termId = 'term-1';
  const sessionId = 'sess-2627';
  const publishedIso = '2026-12-20T10:30:00Z';

  const classes: SchoolClass[] = [
    { id: 'cls-jss1', name: 'JSS1', levelBand: LevelBand.JUNIOR, sortOrder: 1, arms: ['A', 'B'] },
    { id: 'cls-jss2', name: 'JSS2', levelBand: LevelBand.JUNIOR, sortOrder: 2, arms: ['A', 'B'] },
    { id: 'cls-jss3', name: 'JSS3', levelBand: LevelBand.JUNIOR, sortOrder: 3, arms: ['A', 'B'] },
    { id: 'cls-ss1', name: 'SS1', levelBand: LevelBand.SENIOR, sortOrder: 4, arms: ['Science', 'Arts', 'Commercial'] },
    { id: 'cls-ss2', name: 'SS2', levelBand: LevelBand.SENIOR, sortOrder: 5, arms: ['Science', 'Arts', 'Commercial'] },
    { id: 'cls-ss3', name: 'SS3', levelBand: LevelBand.SENIOR, sortOrder: 6, arms: ['Science', 'Arts', 'Commercial'] },
  ];

  const subjects: Subject[] = [
    { id: 'sub-mth', code: 'MTH', name: 'Mathematics', levelBand: 'both', track: 'core' },
    { id: 'sub-eng', code: 'ENG', name: 'English Language', levelBand: 'both', track: 'core' },
    { id: 'sub-civ', code: 'CIV', name: 'Civic Education', levelBand: 'both', track: 'core' },
    { id: 'sub-bsc', code: 'BSC', name: 'Basic Science', levelBand: LevelBand.JUNIOR, track: 'core' },
    { id: 'sub-btech', code: 'BTC', name: 'Basic Technology', levelBand: LevelBand.JUNIOR, track: 'core' },
    { id: 'sub-sos', code: 'SOS', name: 'Social Studies', levelBand: LevelBand.JUNIOR, track: 'core' },
    { id: 'sub-bst', code: 'BUS', name: 'Business Studies', levelBand: LevelBand.JUNIOR, track: 'core' },
    { id: 'sub-phy', code: 'PHY', name: 'Physics', levelBand: LevelBand.SENIOR, track: 'science' },
    { id: 'sub-chm', code: 'CHM', name: 'Chemistry', levelBand: LevelBand.SENIOR, track: 'science' },
    { id: 'sub-bio', code: 'BIO', name: 'Biology', levelBand: LevelBand.SENIOR, track: 'science' },
    { id: 'sub-lit', code: 'LIT', name: 'Literature in English', levelBand: LevelBand.SENIOR, track: 'arts' },
    { id: 'sub-gov', code: 'GOV', name: 'Government', levelBand: LevelBand.SENIOR, track: 'arts' },
    { id: 'sub-ecn', code: 'ECN', name: 'Economics', levelBand: LevelBand.SENIOR, track: 'commercial' },
    { id: 'sub-acc', code: 'ACC', name: 'Financial Accounting', levelBand: LevelBand.SENIOR, track: 'commercial' },
  ];

  const subjectById = new Map(subjects.map((s) => [s.id, s]));

  const schemeSss = {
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
  };

  const schemeJss = {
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
  };

  const staff: StaffMember[] = [
    {
      id: 'stf-1',
      schoolId,
      staffCode: 'RFA-STF-001',
      fullName: 'Mrs. Folashade Olatunji',
      email: 'principal@rosefulacademy.edu.ng',
      phone: '+2348037124401',
      role: AppRole.PRINCIPAL,
      jobTitle: 'Principal',
      assignedClassIds: classes.map((c) => c.id),
      assignedSubjectIds: [],
      status: 'active',
    },
    {
      id: 'stf-2',
      schoolId,
      staffCode: 'RFA-STF-002',
      fullName: 'Mr. Chukwudi Eze',
      email: 'admin@rosefulacademy.edu.ng',
      phone: '+2348037124402',
      role: AppRole.ADMIN_OFFICER,
      jobTitle: 'Admin Officer',
      assignedClassIds: classes.map((c) => c.id),
      assignedSubjectIds: [],
      status: 'active',
    },
    {
      id: 'stf-3',
      schoolId,
      staffCode: 'RFA-STF-003',
      fullName: 'Mrs. Grace Akindele',
      email: 'bursar@rosefulacademy.edu.ng',
      phone: '+2348037124403',
      role: AppRole.BURSAR,
      jobTitle: 'School Bursar',
      assignedClassIds: classes.map((c) => c.id),
      assignedSubjectIds: [],
      status: 'active',
    },
    {
      id: 'stf-4',
      schoolId,
      staffCode: 'RFA-STF-004',
      fullName: 'Mr. Segun Balogun',
      email: 's.balogun@rosefulacademy.edu.ng',
      phone: '+2348037124404',
      role: AppRole.FORM_TEACHER,
      jobTitle: 'Senior Mathematics Teacher',
      assignedClassIds: ['cls-ss1', 'cls-ss2', 'cls-ss3'],
      assignedSubjectIds: ['sub-mth', 'sub-phy'],
      formClassId: 'cls-ss2',
      formArm: 'Science',
      status: 'active',
    },
    {
      id: 'stf-5',
      schoolId,
      staffCode: 'RFA-STF-005',
      fullName: 'Miss Halima Danjuma',
      email: 'h.danjuma@rosefulacademy.edu.ng',
      phone: '+2348037124405',
      role: AppRole.FORM_TEACHER,
      jobTitle: 'Biology & Chemistry Teacher',
      assignedClassIds: ['cls-ss1', 'cls-ss2', 'cls-ss3'],
      assignedSubjectIds: ['sub-chm', 'sub-bio'],
      formClassId: 'cls-ss1',
      formArm: 'Science',
      status: 'active',
    },
    {
      id: 'stf-6',
      schoolId,
      staffCode: 'RFA-STF-006',
      fullName: 'Mrs. Amaka Okonkwo',
      email: 'a.okonkwo@rosefulacademy.edu.ng',
      phone: '+2348037124406',
      role: AppRole.SUBJECT_TEACHER,
      jobTitle: 'English & Literature Teacher',
      assignedClassIds: ['cls-ss1', 'cls-ss2', 'cls-ss3', 'cls-jss3'],
      assignedSubjectIds: ['sub-eng', 'sub-lit'],
      status: 'active',
    },
    {
      id: 'stf-7',
      schoolId,
      staffCode: 'RFA-STF-007',
      fullName: 'Mr. Tunde Adeyemi',
      email: 't.adeyemi@rosefulacademy.edu.ng',
      phone: '+2348037124407',
      role: AppRole.FORM_TEACHER,
      jobTitle: 'Economics & Accounting Teacher',
      assignedClassIds: ['cls-ss1', 'cls-ss2', 'cls-ss3'],
      assignedSubjectIds: ['sub-ecn', 'sub-acc'],
      formClassId: 'cls-ss2',
      formArm: 'Commercial',
      status: 'active',
    },
    {
      id: 'stf-8',
      schoolId,
      staffCode: 'RFA-STF-008',
      fullName: 'Mrs. Ngozi Kalu',
      email: 'n.kalu@rosefulacademy.edu.ng',
      phone: '+2348037124408',
      role: AppRole.FORM_TEACHER,
      jobTitle: 'JSS Science Coordinator',
      assignedClassIds: ['cls-jss1', 'cls-jss2', 'cls-jss3'],
      assignedSubjectIds: ['sub-bsc', 'sub-btech'],
      formClassId: 'cls-jss2',
      formArm: 'A',
      status: 'active',
    },
    {
      id: 'stf-9',
      schoolId,
      staffCode: 'RFA-STF-009',
      fullName: 'Mr. Musa Ibrahim',
      email: 'm.ibrahim@rosefulacademy.edu.ng',
      phone: '+2348037124409',
      role: AppRole.SUBJECT_TEACHER,
      jobTitle: 'Government & Civic Teacher',
      assignedClassIds: ['cls-jss1', 'cls-jss2', 'cls-jss3', 'cls-ss1', 'cls-ss2', 'cls-ss3'],
      assignedSubjectIds: ['sub-gov', 'sub-civ', 'sub-sos'],
      status: 'active',
    },
    {
      id: 'stf-10',
      schoolId,
      staffCode: 'RFA-STF-010',
      fullName: 'Miss Kemi Fashola',
      email: 'k.fashola@rosefulacademy.edu.ng',
      phone: '+2348037124410',
      role: AppRole.FORM_TEACHER,
      jobTitle: 'JSS1 Form Teacher',
      assignedClassIds: ['cls-jss1', 'cls-jss2'],
      assignedSubjectIds: ['sub-mth', 'sub-bst'],
      formClassId: 'cls-jss1',
      formArm: 'A',
      status: 'active',
    },
  ];

  // Fee Structures (one per class)
  const feeStructures: FeeStructure[] = classes.map((cls) => {
    const isSenior = cls.levelBand === LevelBand.SENIOR;
    const tuition = isSenior ? 9500000 : 7500000;
    const tech = isSenior ? 2000000 : 1500000;
    const exam = isSenior ? 1800000 : 1300000;
    const pta = 1200000;
    return {
      id: `fee-${cls.id}-t1`,
      schoolId,
      termId,
      classId: cls.id,
      name: `${cls.name} First Term Fees`,
      dueDate: '2026-12-10',
      items: [
        { id: `${cls.id}-tuition`, label: 'Tuition Fee', amountKobo: tuition, isOptional: false },
        { id: `${cls.id}-tech`, label: 'ICT & Lab Levy', amountKobo: tech, isOptional: false },
        { id: `${cls.id}-exam`, label: 'Examination & Materials', amountKobo: exam, isOptional: false },
        { id: `${cls.id}-pta`, label: 'PTA Development Levy', amountKobo: pta, isOptional: false },
      ],
    };
  });

  // Generate 120 students (20 per class) + 120 guardians + 120 invoices + payments + ledger
  const guardians: Guardian[] = [];
  const students: Student[] = [];
  const invoices: Invoice[] = [];
  const payments: PaymentRecord[] = [];
  const ledgerEntries: LedgerEntry[] = [];
  const attendance: AttendanceRecord[] = [];
  const entitlements: AccessEntitlement[] = [];
  const outbox: NotificationOutboxItem[] = [];

  const channels: NotificationChannel[] = [
    NotificationChannel.WHATSAPP,
    NotificationChannel.SMS,
    NotificationChannel.EMAIL,
  ];
  const payMethods: Array<PaymentRecord['method']> = ['paystack', 'transfer', 'bank_teller', 'cash'];

  let studentSeq = 1;
  let ledgerSeq = 1;

  for (const cls of classes) {
    const structure = feeStructures.find((f) => f.classId === cls.id)!;
    const totalFeeKobo = structure.items.reduce((sum, item) => sum + item.amountKobo, 0);
    const isSenior = cls.levelBand === LevelBand.SENIOR;

    for (let i = 0; i < 20; i++) {
      const idxStr = String(studentSeq).padStart(3, '0');
      const surname = SURNAMES[(studentSeq * 7 + i * 3) % SURNAMES.length];
      const gender: 'M' | 'F' = studentSeq % 2 === 0 ? 'F' : 'M';
      const firstName =
        gender === 'F'
          ? FEMALE_FIRST[(studentSeq * 5 + i) % FEMALE_FIRST.length]
          : MALE_FIRST[(studentSeq * 5 + i) % MALE_FIRST.length];
      const armName = cls.arms[i % cls.arms.length];

      const track = !isSenior
        ? Track.JUNIOR
        : armName === 'Science'
          ? Track.SCIENCE
          : armName === 'Arts'
            ? Track.ARTS
            : Track.COMMERCIAL;

      const subjectIds = !isSenior
        ? ['sub-mth', 'sub-eng', 'sub-civ', 'sub-bsc', 'sub-btech', 'sub-sos', 'sub-bst']
        : track === Track.SCIENCE
          ? ['sub-mth', 'sub-eng', 'sub-civ', 'sub-phy', 'sub-chm', 'sub-bio']
          : track === Track.ARTS
            ? ['sub-mth', 'sub-eng', 'sub-civ', 'sub-lit', 'sub-gov', 'sub-ecn']
            : ['sub-mth', 'sub-eng', 'sub-civ', 'sub-ecn', 'sub-acc', 'sub-gov'];

      const birthYear = 2015 - cls.sortOrder;
      const birthMonth = String(((studentSeq * 3) % 12) + 1).padStart(2, '0');
      const birthDay = String(((studentSeq * 7) % 27) + 1).padStart(2, '0');

      const gId = `g-${idxStr}`;
      const prefChannel = channels[studentSeq % channels.length];
      const phoneTail = String(1000000 + studentSeq * 7919).slice(0, 7);
      const guardianPrefix = gender === 'F' ? 'Mrs.' : 'Mr.';
      const gFirst = gender === 'F' ? FEMALE_FIRST[(studentSeq + 9) % FEMALE_FIRST.length] : MALE_FIRST[(studentSeq + 4) % MALE_FIRST.length];

      guardians.push({
        id: gId,
        fullName: `${guardianPrefix} ${gFirst} ${surname}`,
        phone: `+23480${(studentSeq % 9) + 1}${phoneTail}`,
        email: `${surname.toLowerCase()}.${gFirst.toLowerCase()}${studentSeq}@example.com`,
        relationship: studentSeq % 2 === 0 ? 'Mother' : 'Father',
        preferredChannel: prefChannel,
        ndpaConsentAt: '2026-09-14T09:00:00Z',
        channelConsent: {
          whatsapp: true,
          sms: true,
          email: true,
        },
      });

      // Realistic payment bucket: ~62% paid, ~23% partial, ~15% unpaid
      const bucket = rand();
      const hasWaiver = studentSeq === 14 || studentSeq === 52 || studentSeq === 91;
      const paidKobo =
        hasWaiver
          ? totalFeeKobo
          : bucket < 0.62
            ? totalFeeKobo
            : bucket < 0.85
              ? Math.round((totalFeeKobo * (0.4 + rand() * 0.35)) / 100000) * 100000
              : 0;
      const balanceKobo = Math.max(0, totalFeeKobo - paidKobo);
      const status: Invoice['status'] =
        balanceKobo === 0 ? 'paid' : paidKobo > 0 ? 'partial' : 'issued';
      const hasFeeHold = balanceKobo > 0 && !hasWaiver && studentSeq % 3 !== 0;

      const sId = `st-${idxStr}`;
      const admNo = `${code}/2026/${idxStr}`;

      students.push({
        id: sId,
        schoolId,
        admissionNumber: admNo,
        surname,
        firstName,
        gender,
        dob: `${birthYear}-${birthMonth}-${birthDay}`,
        classId: cls.id,
        armName,
        track,
        status: 'active',
        guardianId: gId,
        admittedOn: `${2027 - Math.max(1, Math.min(4, cls.sortOrder))}-09-10`,
        subjectIds,
        hasFeeHold,
        hasWaiver,
        waiverReason: hasWaiver ? 'Roseful academic scholarship' : undefined,
        pinHash: String(100000 + ((studentSeq * 48271) % 899999)),
      });

      const invId = `inv-${idxStr}`;
      const invNo = `INV-2026-${String(1000 + studentSeq)}`;
      const invCreated = '2026-09-15T08:00:00Z';

      invoices.push({
        id: invId,
        schoolId,
        termId,
        studentId: sId,
        studentName: `${surname} ${firstName}`,
        admissionNumber: admNo,
        classId: cls.id,
        invoiceNumber: invNo,
        dueDate: '2026-12-10',
        lines: structure.items.map((it) => ({
          id: `${invId}-${it.id}`,
          label: it.label,
          amountKobo: it.amountKobo,
          lineType: 'fee_item',
        })),
        subtotalKobo: totalFeeKobo,
        discountKobo: hasWaiver ? totalFeeKobo : 0,
        arrearsKobo: 0,
        totalKobo: totalFeeKobo,
        paidKobo,
        creditKobo: 0,
        balanceKobo,
        status,
        createdAt: invCreated,
      });

      ledgerEntries.push({
        id: `led-${ledgerSeq++}`,
        schoolId,
        studentId: sId,
        invoiceId: invId,
        entryType: LedgerEntryType.INVOICE_CHARGE,
        amountKobo: totalFeeKobo,
        referenceKey: `inv:${invId}`,
        description: `First Term invoice ${invNo} (${cls.name})`,
        actorUserId: 'stf-3',
        createdAt: invCreated,
      });

      if (hasWaiver) {
        ledgerEntries.push({
          id: `led-${ledgerSeq++}`,
          schoolId,
          studentId: sId,
          invoiceId: invId,
          entryType: LedgerEntryType.WAIVER,
          amountKobo: -totalFeeKobo,
          referenceKey: `waiver:${invId}`,
          description: `Scholarship waiver applied for ${surname} ${firstName}`,
          actorUserId: 'stf-1',
          createdAt: '2026-09-20T10:00:00Z',
        });
        entitlements.push({
          id: `ent-${idxStr}`,
          schoolId,
          termId,
          studentId: sId,
          source: 'waiver',
          waiverReason: 'Roseful academic scholarship',
          grantedBy: 'Mrs. Folashade Olatunji',
          grantedAt: '2026-09-20T10:00:00Z',
        });
      } else if (paidKobo > 0) {
        const payId = `pay-${idxStr}`;
        const method = payMethods[studentSeq % payMethods.length];
        const refPrefix = method === 'paystack' ? 'PSK' : method === 'transfer' ? 'TRF' : method === 'bank_teller' ? 'TLR' : 'CSH';
        const ref = `${refPrefix}-2026-${10000 + studentSeq * 37}`;
        const payDay = String(((studentSeq * 2) % 25) + 1).padStart(2, '0');
        const payMonth = studentSeq % 3 === 0 ? '10' : studentSeq % 3 === 1 ? '11' : '12';
        const paidAt = `2026-${payMonth}-${Math.min(18, Number(payDay)).toString().padStart(2, '0')}T11:${String((studentSeq * 7) % 59).padStart(2, '0')}:00Z`;

        payments.push({
          id: payId,
          schoolId,
          invoiceId: invId,
          studentId: sId,
          amountKobo: paidKobo,
          currency: 'NGN',
          method,
          providerReference: ref,
          evidenceNote: method === 'bank_teller' ? 'Teller confirmed at Bursary' : method === 'transfer' ? 'Bank alert matched' : undefined,
          status: 'verified',
          receiptNumber: `RCP-2026-${idxStr}`,
          recordedBy: 'Mrs. Grace Akindele',
          createdAt: paidAt,
        });

        ledgerEntries.push({
          id: `led-${ledgerSeq++}`,
          schoolId,
          studentId: sId,
          invoiceId: invId,
          paymentId: payId,
          entryType: LedgerEntryType.PAYMENT_RECEIPT,
          amountKobo: -paidKobo,
          referenceKey: `pay:${ref}`,
          description: `${method.replace('_', ' ').toUpperCase()} payment ${ref} for ${invNo}`,
          actorUserId: 'stf-3',
          createdAt: paidAt,
        });

        if (balanceKobo === 0) {
          entitlements.push({
            id: `ent-${idxStr}`,
            schoolId,
            termId,
            studentId: sId,
            source: 'payment',
            paymentReference: ref,
            grantedAt: paidAt,
          });
        }
      }

      // Daily attendance record
      const attRoll = rand();
      const attStatus: AttendanceRecord['status'] =
        attRoll < 0.86 ? 'present' : attRoll < 0.93 ? 'late' : attRoll < 0.98 ? 'absent' : 'excused';
      attendance.push({
        id: `att-${idxStr}`,
        schoolId,
        termId,
        classId: cls.id,
        armName,
        studentId: sId,
        date: '2026-12-18',
        status: attStatus,
        note: attStatus === 'absent' ? 'Parent notified' : undefined,
      });

      studentSeq++;
    }
  }

  // Build published report cards for 108 students (18 per class) with real grades & competition ranking
  const reportCards: ReportCard[] = [];
  for (const cls of classes) {
    const classStudents = students.filter((s) => s.classId === cls.id);
    const scale = cls.levelBand === LevelBand.SENIOR ? DEFAULT_SSS_GRADING_SCALE : DEFAULT_JSS_GRADING_SCALE;
    const publishedCohort = classStudents.slice(0, 18); // 18 * 6 = 108 current report cards

    // Raw subject scores per student
    const studentRaw: Array<{
      student: Student;
      lines: Array<{ subjectId: string; subjectName: string; ca1: number; ca2: number; exam: number; total: number }>;
    }> = [];
    const subjectTotals = new Map<string, number[]>();

    for (const st of publishedCohort) {
      // Student aptitude baseline gives realistic spread (44..94)
      const aptitude = 0.42 + rand() * 0.52;
      const lines = st.subjectIds.map((subId) => {
        const sub = subjectById.get(subId);
        const ca1 = Math.max(4, Math.min(20, Math.round((aptitude * 18 + (rand() - 0.5) * 4))));
        const ca2 = Math.max(4, Math.min(20, Math.round((aptitude * 18 + (rand() - 0.5) * 4))));
        const exam = Math.max(18, Math.min(60, Math.round((aptitude * 56 + (rand() - 0.5) * 10))));
        const total = ca1 + ca2 + exam;
        if (!subjectTotals.has(subId)) subjectTotals.set(subId, []);
        subjectTotals.get(subId)!.push(total);
        return {
          subjectId: subId,
          subjectName: sub?.name || subId,
          ca1,
          ca2,
          exam,
          total,
        };
      });
      studentRaw.push({ student: st, lines });
    }

    const avgBySubject = new Map<string, number>();
    subjectTotals.forEach((vals, subId) => {
      avgBySubject.set(subId, Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10);
    });

    const scored = studentRaw.map(({ student, lines }) => {
      const subjectLines: ReportCardSubjectLine[] = lines.map((ln) => {
        const graded = resolveGrade(ln.total, scale);
        return {
          subjectId: ln.subjectId,
          subjectName: ln.subjectName,
          scores: { ca1: ln.ca1, ca2: ln.ca2, exam: ln.exam },
          total: ln.total,
          roundedTotal: graded.roundedScore,
          grade: graded.grade,
          remark: graded.remark,
          classAverage: avgBySubject.get(ln.subjectId) || ln.total,
        };
      });
      const totalScore = subjectLines.reduce((sum, x) => sum + x.roundedTotal, 0);
      const averageScore = Math.round((totalScore / subjectLines.length) * 100) / 100;
      return { student, subjectLines, totalScore, averageScore };
    });

    // Competition ranking (ties share position)
    scored.sort((a, b) => b.averageScore - a.averageScore);
    let currentRank = 1;
    scored.forEach((item, idx) => {
      if (idx > 0 && item.averageScore < scored[idx - 1].averageScore) {
        currentRank = idx + 1;
      }
      const admTail = item.student.admissionNumber.split('/').pop() || String(idx + 1).padStart(3, '0');
      const attPresent = 54 + Math.floor(rand() * 12);
      reportCards.push({
        id: `rc-${item.student.id}-t1-v1`,
        schoolId,
        termId,
        studentId: item.student.id,
        admissionNumber: item.student.admissionNumber,
        studentName: `${item.student.surname} ${item.student.firstName}`,
        classId: cls.id,
        className: cls.name,
        armName: item.student.armName,
        version: 1,
        status: 'current',
        subjects: item.subjectLines,
        totalScore: item.totalScore,
        averageScore: item.averageScore,
        position: currentRank,
        classSize: publishedCohort.length,
        formTeacherRemark: makeTeacherRemark(item.averageScore, rand),
        principalRemark: principalRemarkForAverage(item.averageScore),
        attendancePresent: attPresent,
        attendanceTotal: 66,
        verificationCode: `VRF-${code}-2026-${admTail}-V1`,
        publishedAt: publishedIso,
      });
    });
  }

  // Score Sheets (mix of statuses so Capture & Results workflows shine during live demo!)
  const scoreSheets: ScoreSheet[] = [];
  const makeCleanRow = (st: Student, subId: string, rowNumber: number): ScoreSheetRow => {
    const sub = subjectById.get(subId);
    const ca1 = 10 + Math.floor(rand() * 10);
    const ca2 = 10 + Math.floor(rand() * 10);
    const exam = 32 + Math.floor(rand() * 26);
    return {
      rowNumber,
      studentId: st.id,
      admissionNumber: st.admissionNumber,
      studentName: `${st.surname} ${st.firstName}`,
      subjectId: subId,
      subjectName: sub?.name || subId,
      cells: [
        { key: 'ca1', value: ca1, confidence: 0.96, unreadable: false, blankOrAbsent: 'present', resolved: true },
        { key: 'ca2', value: ca2, confidence: 0.95, unreadable: false, blankOrAbsent: 'present', resolved: true },
        { key: 'exam', value: exam, confidence: 0.94, unreadable: false, blankOrAbsent: 'present', resolved: true },
      ],
    };
  };

  // 1) Draft sheet with flagged cells (perfect for showing Capture correction flow!)
  const ss2Remaining = students.filter((s) => s.classId === 'cls-ss2');
  const demoDraftStudent = ss2Remaining[18];
  if (demoDraftStudent) {
    scoreSheets.push({
      id: 'sheet-rfa-draft-1',
      schoolId,
      termId,
      mode: SheetMode.STUDENT_MULTI_SUBJECT,
      classId: demoDraftStudent.classId,
      armName: demoDraftStudent.armName,
      studentId: demoDraftStudent.id,
      assessmentSchemeId: 'scheme-sss',
      status: SheetStatus.DRAFT,
      qrToken: 'RFA-T1-SS2-D01',
      version: 1,
      rows: demoDraftStudent.subjectIds.map((subId, idx) => {
        const row = makeCleanRow(demoDraftStudent, subId, idx + 1);
        if (idx === 1) {
          row.cells[0] = { key: 'ca1', value: 24, confidence: 0.91, unreadable: false, blankOrAbsent: 'present', flag: 'Exceeds max 20', resolved: false };
        }
        if (idx === 3) {
          row.cells[2] = { key: 'exam', value: null, confidence: 0.42, unreadable: true, blankOrAbsent: 'blank', flag: 'Unclear handwriting', resolved: false };
        }
        return row;
      }),
      updatedAt: '2026-12-23T14:20:00Z',
    });
  }

  // 2) Draft class-subject sheet with 2 flagged rows
  const jss2Cohort = students.filter((s) => s.classId === 'cls-jss2').slice(0, 10);
  scoreSheets.push({
    id: 'sheet-rfa-draft-2',
    schoolId,
    termId,
    mode: SheetMode.CLASS_SUBJECT,
    classId: 'cls-jss2',
    armName: 'A',
    subjectId: 'sub-mth',
    assessmentSchemeId: 'scheme-jss',
    status: SheetStatus.DRAFT,
    qrToken: 'RFA-T1-JSS2-MTH',
    version: 1,
    rows: jss2Cohort.map((st, idx) => {
      const row = makeCleanRow(st, 'sub-mth', idx + 1);
      if (idx === 2) {
        row.cells[1] = { key: 'ca2', value: null, confidence: 0.5, unreadable: false, blankOrAbsent: 'blank', flag: 'Missing score', resolved: false };
      }
      if (idx === 6) {
        row.cells[2] = { key: 'exam', value: 63, confidence: 0.88, unreadable: false, blankOrAbsent: 'present', flag: 'Exceeds max 60', resolved: false };
      }
      return row;
    }),
    updatedAt: '2026-12-24T09:15:00Z',
  });

  // 3) Submitted sheets awaiting Form Teacher / Principal review
  const ss1Cohort = students.filter((s) => s.classId === 'cls-ss1').slice(0, 10);
  scoreSheets.push({
    id: 'sheet-rfa-sub-1',
    schoolId,
    termId,
    mode: SheetMode.CLASS_SUBJECT,
    classId: 'cls-ss1',
    armName: 'Science',
    subjectId: 'sub-phy',
    assessmentSchemeId: 'scheme-sss',
    status: SheetStatus.SUBMITTED,
    qrToken: 'RFA-T1-SS1-PHY',
    version: 1,
    submittedBy: 'Mr. Segun Balogun',
    rows: ss1Cohort.map((st, idx) => makeCleanRow(st, 'sub-phy', idx + 1)),
    updatedAt: '2026-12-22T16:10:00Z',
  });

  const ss3Cohort = students.filter((s) => s.classId === 'cls-ss3').slice(0, 10);
  scoreSheets.push({
    id: 'sheet-rfa-sub-2',
    schoolId,
    termId,
    mode: SheetMode.CLASS_SUBJECT,
    classId: 'cls-ss3',
    armName: 'Arts',
    subjectId: 'sub-lit',
    assessmentSchemeId: 'scheme-sss',
    status: SheetStatus.FORM_REVIEWED,
    qrToken: 'RFA-T1-SS3-LIT',
    version: 1,
    submittedBy: 'Mrs. Amaka Okonkwo',
    reviewedBy: 'Mr. Musa Ibrahim',
    rows: ss3Cohort.map((st, idx) => makeCleanRow(st, 'sub-lit', idx + 1)),
    updatedAt: '2026-12-23T11:30:00Z',
  });

  // 4) Approved sheets ready to demonstrate Compute Grades
  const jss1Sample = students.filter((s) => s.classId === 'cls-jss1').slice(18, 20);
  for (const [idx, st] of jss1Sample.entries()) {
    scoreSheets.push({
      id: `sheet-rfa-app-${idx + 1}`,
      schoolId,
      termId,
      mode: SheetMode.STUDENT_MULTI_SUBJECT,
      classId: st.classId,
      armName: st.armName,
      studentId: st.id,
      assessmentSchemeId: 'scheme-jss',
      status: SheetStatus.APPROVED,
      qrToken: `RFA-T1-JSS1-A0${idx + 1}`,
      version: 1,
      submittedBy: 'Miss Kemi Fashola',
      approvedBy: 'Mrs. Folashade Olatunji',
      approvedAt: '2026-12-24T12:00:00Z',
      rows: st.subjectIds.map((subId, rIdx) => makeCleanRow(st, subId, rIdx + 1)),
      updatedAt: '2026-12-24T12:00:00Z',
    });
  }

  // 5) Published class sheets across all 6 classes
  for (const cls of classes) {
    const sample = students.filter((s) => s.classId === cls.id).slice(0, 6);
    scoreSheets.push({
      id: `sheet-rfa-pub-${cls.id}`,
      schoolId,
      termId,
      mode: SheetMode.CLASS_SUBJECT,
      classId: cls.id,
      armName: cls.arms[0],
      subjectId: 'sub-mth',
      assessmentSchemeId: cls.levelBand === LevelBand.SENIOR ? 'scheme-sss' : 'scheme-jss',
      status: SheetStatus.PUBLISHED,
      qrToken: `RFA-T1-${cls.name}-MTH`,
      version: 1,
      submittedBy: 'Mr. Segun Balogun',
      approvedBy: 'Mrs. Folashade Olatunji',
      approvedAt: '2026-12-19T14:00:00Z',
      publishedAt: publishedIso,
      rows: sample.map((st, idx) => makeCleanRow(st, 'sub-mth', idx + 1)),
      updatedAt: publishedIso,
    });
  }

  // Messages Outbox (realistic mix of sent receipts, pending reminders, not_connected alerts)
  const unpaidInvoices = invoices.filter((i) => i.balanceKobo > 0).slice(0, 6);
  unpaidInvoices.forEach((inv, idx) => {
    const st = students.find((s) => s.id === inv.studentId)!;
    const g = guardians.find((x) => x.id === st.guardianId)!;
    outbox.push({
      id: `out-fee-${idx + 1}`,
      schoolId,
      dedupeKey: `fee_reminder:${inv.id}:due+5`,
      eventType: 'fee_reminder',
      studentId: st.id,
      guardianId: g.id,
      recipient: g.preferredChannel === NotificationChannel.EMAIL ? g.email : g.phone,
      channel: g.preferredChannel,
      fallbackChannels: [NotificationChannel.SMS, NotificationChannel.EMAIL],
      subject: 'Roseful Academy Fee Reminder',
      body: `Dear ${g.fullName}, ${inv.studentName} has an outstanding balance of ₦${(inv.balanceKobo / 100).toLocaleString('en-NG')} for First Term.`,
      status: idx < 2 ? 'not_connected' : idx < 4 ? 'pending' : 'failed',
      scheduledFor: '2026-12-25T10:00:00Z',
      attempts: idx < 4 ? 1 : 2,
      lastError: idx < 2 ? 'Provider API key not configured on server' : idx >= 4 ? 'Temporary delivery timeout' : undefined,
      createdAt: '2026-12-25T09:00:00Z',
    });
  });

  // 4 sent payment receipts
  payments.slice(0, 4).forEach((p, idx) => {
    const st = students.find((s) => s.id === p.studentId)!;
    const g = guardians.find((x) => x.id === st.guardianId)!;
    outbox.push({
      id: `out-rcp-${idx + 1}`,
      schoolId,
      dedupeKey: `payment_receipt:${p.id}`,
      eventType: 'payment_receipt',
      studentId: st.id,
      guardianId: g.id,
      recipient: g.email,
      channel: NotificationChannel.EMAIL,
      fallbackChannels: [],
      subject: `Payment Receipt ${p.receiptNumber}`,
      body: `Thank you ${g.fullName}. Payment of ₦${(p.amountKobo / 100).toLocaleString('en-NG')} for ${st.surname} ${st.firstName} is confirmed.`,
      status: 'sent',
      scheduledFor: p.createdAt,
      attempts: 1,
      createdAt: p.createdAt,
    });
  });

  const timetable: TimetableSlot[] = [
    { id: 'tt-1', classId: 'cls-ss2', day: 'Mon', period: 1, timeRange: '08:00 - 08:45', subjectName: 'Mathematics', teacherName: 'Mr. Segun Balogun' },
    { id: 'tt-2', classId: 'cls-ss2', day: 'Mon', period: 2, timeRange: '08:45 - 09:30', subjectName: 'English Language', teacherName: 'Mrs. Amaka Okonkwo' },
    { id: 'tt-3', classId: 'cls-ss2', day: 'Mon', period: 3, timeRange: '10:00 - 10:45', subjectName: 'Physics', teacherName: 'Mr. Segun Balogun' },
    { id: 'tt-4', classId: 'cls-ss2', day: 'Tue', period: 1, timeRange: '08:00 - 08:45', subjectName: 'Chemistry', teacherName: 'Miss Halima Danjuma' },
    { id: 'tt-5', classId: 'cls-ss2', day: 'Tue', period: 2, timeRange: '08:45 - 09:30', subjectName: 'Biology', teacherName: 'Miss Halima Danjuma' },
    { id: 'tt-6', classId: 'cls-ss2', day: 'Wed', period: 1, timeRange: '08:00 - 08:45', subjectName: 'Civic Education', teacherName: 'Mr. Musa Ibrahim' },
    { id: 'tt-7', classId: 'cls-ss2', day: 'Thu', period: 1, timeRange: '08:00 - 08:45', subjectName: 'Economics', teacherName: 'Mr. Tunde Adeyemi' },
    { id: 'tt-8', classId: 'cls-ss2', day: 'Fri', period: 1, timeRange: '08:00 - 08:45', subjectName: 'Mathematics', teacherName: 'Mr. Segun Balogun' },
    { id: 'tt-9', classId: 'cls-jss2', day: 'Mon', period: 1, timeRange: '08:00 - 08:45', subjectName: 'Basic Science', teacherName: 'Mrs. Ngozi Kalu' },
    { id: 'tt-10', classId: 'cls-jss2', day: 'Tue', period: 1, timeRange: '08:00 - 08:45', subjectName: 'Business Studies', teacherName: 'Miss Kemi Fashola' },
  ];

  const healthNotes: HealthNote[] = [
    {
      id: 'hn-1',
      studentId: students[4].id,
      category: 'health',
      note: 'Mild asthma inhaler kept in school sickbay. Notify mother before long-distance sports.',
      recordedBy: 'Admin Officer',
      createdAt: '2026-09-22T09:15:00Z',
    },
    {
      id: 'hn-2',
      studentId: students[19].id,
      category: 'health',
      note: 'Peanut allergy — canteen meals flagged nut-free.',
      recordedBy: 'Admin Officer',
      createdAt: '2026-10-03T11:30:00Z',
    },
    {
      id: 'hn-3',
      studentId: students[34].id,
      category: 'health',
      note: 'Wears corrective lenses; front-row seating requested by guardian.',
      recordedBy: 'Form Teacher',
      createdAt: '2026-10-12T08:45:00Z',
    },
    {
      id: 'hn-4',
      studentId: students[61].id,
      category: 'discipline',
      note: 'Commended for assisting junior students during library study hours.',
      recordedBy: 'Principal',
      createdAt: '2026-11-18T14:00:00Z',
    },
    {
      id: 'hn-5',
      studentId: students[83].id,
      category: 'discipline',
      note: 'Two late arrivals logged; guardian contacted and schedule improved.',
      recordedBy: 'Form Teacher',
      createdAt: '2026-11-28T08:30:00Z',
    },
    {
      id: 'hn-6',
      studentId: students[104].id,
      category: 'health',
      note: 'Recovered from flu; cleared to resume full physical education.',
      recordedBy: 'School Nurse',
      createdAt: '2026-12-09T10:20:00Z',
    },
  ];

  const accessAttempts: AccessAttempt[] = [
    { id: 'acc-att-1', admissionNumberHash: 'rfa001', deviceHash: 'dev-a1', outcome: 'ok', createdAt: '2026-12-21T09:12:00Z' },
    { id: 'acc-att-2', admissionNumberHash: 'rfa012', deviceHash: 'dev-b2', outcome: 'ok', createdAt: '2026-12-21T10:05:00Z' },
    { id: 'acc-att-3', admissionNumberHash: 'rfa019', deviceHash: 'dev-c3', outcome: 'fee_held', createdAt: '2026-12-21T11:18:00Z' },
    { id: 'acc-att-4', admissionNumberHash: 'rfa027', deviceHash: 'dev-d4', outcome: 'invalid_credentials', createdAt: '2026-12-22T08:40:00Z' },
  ];

  const auditLog: AuditLogEntry[] = [
    {
      id: 'aud-rfa-1',
      schoolId,
      actorUserId: 'stf-1',
      actorName: 'Mrs. Folashade Olatunji',
      actorRole: AppRole.PRINCIPAL,
      action: 'results.published',
      entityType: 'report_card',
      summary: 'Published 108 First Term 2026/2027 report cards across JSS1–SS3.',
      createdAt: publishedIso,
    },
    {
      id: 'aud-rfa-2',
      schoolId,
      actorUserId: 'stf-3',
      actorName: 'Mrs. Grace Akindele',
      actorRole: AppRole.BURSAR,
      action: 'invoices.generated',
      entityType: 'invoice',
      summary: 'Generated 120 First Term invoices for JSS1–SS3 students.',
      createdAt: '2026-09-15T08:05:00Z',
    },
    {
      id: 'aud-rfa-3',
      schoolId,
      actorUserId: 'stf-2',
      actorName: 'Mr. Chukwudi Eze',
      actorRole: AppRole.ADMIN_OFFICER,
      action: 'students.enrolled',
      entityType: 'student',
      summary: 'Verified active roster of 120 students with NDPA guardian consent.',
      createdAt: '2026-09-14T15:00:00Z',
    },
    {
      id: 'aud-rfa-4',
      schoolId,
      actorUserId: 'stf-4',
      actorName: 'Mr. Segun Balogun',
      actorRole: AppRole.FORM_TEACHER,
      action: 'sheet.submitted',
      entityType: 'score_sheet',
      summary: 'Submitted SS1 Science Physics sheet (RFA-T1-SS1-PHY) for approval.',
      createdAt: '2026-12-22T16:10:00Z',
    },
    {
      id: 'aud-rfa-5',
      schoolId,
      actorUserId: 'stf-1',
      actorName: 'Mrs. Folashade Olatunji',
      actorRole: AppRole.PRINCIPAL,
      action: 'waiver.granted',
      entityType: 'student',
      summary: 'Applied Roseful academic scholarship waivers for 3 students.',
      createdAt: '2026-09-20T10:00:00Z',
    },
  ];

  return {
    school: {
      id: schoolId,
      name: schoolName || 'ROSEFUL ACADEMY',
      slug: 'roseful-academy',
      code,
      motto: 'Knowledge, Grace and Excellence',
      address: '22 Isaac John Street, GRA Ikeja, Lagos',
      phone: '+234 803 712 4408',
      email: adminEmail || ROSEFUL_DEMO_EMAIL,
      primaryColor: '#0f1117',
      accentColor: '#7f61f2',
      logoText: 'RA',
      timezone: 'Africa/Lagos',
      requireMfaForAdmins: false,
      resultPinLength: 6,
      resultOtpExpiryMinutes: 60,
      resultMaxLookupAttempts: 3,
      ownerId: schoolId,
    },
    sessions: [
      { id: sessionId, name: '2026/2027', startsOn: '2026-09-14', endsOn: '2027-07-23', isCurrent: true },
    ],
    terms: [
      {
        id: termId,
        sessionId,
        termNumber: 1,
        name: 'First Term',
        startsOn: '2026-09-14',
        endsOn: '2026-12-18',
        nextTermBeginsOn: '2027-01-11',
        isCurrent: true,
        resultsPublishedAt: publishedIso,
      },
      {
        id: 'term-2',
        sessionId,
        termNumber: 2,
        name: 'Second Term',
        startsOn: '2027-01-11',
        endsOn: '2027-04-09',
        nextTermBeginsOn: '2027-04-26',
        isCurrent: false,
      },
    ],
    classes,
    subjects,
    assessmentSchemes: [schemeSss, schemeJss],
    gradingScales: [DEFAULT_SSS_GRADING_SCALE, DEFAULT_JSS_GRADING_SCALE],
    guardians,
    students,
    staff,
    scoreSheets,
    reportCards,
    accessRules: [
      {
        id: `rule-${schoolId}-t1`,
        schoolId,
        termId,
        mode: AccessMode.FREE_UNTIL,
        freeUntilIso: '2027-01-15T22:59:59Z',
        priceKobo: 250000,
        enforceFeeHold: true,
      },
    ],
    entitlements,
    accessAttempts,
    feeStructures,
    invoices,
    payments,
    ledgerEntries,
    templates: [
      {
        id: 'tpl-fee-due',
        eventType: 'fee_reminder',
        channel: NotificationChannel.WHATSAPP,
        subject: 'Roseful Academy Fee Reminder',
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
    outbox,
    attendance,
    timetable,
    auditLog,
    healthNotes,
    mfaVerifiedSession: false,
  };
}
