export enum AppRole {
  OWNER = 'owner',
  PRINCIPAL = 'principal',
  ADMIN_OFFICER = 'admin_officer',
  BURSAR = 'bursar',
  FORM_TEACHER = 'form_teacher',
  SUBJECT_TEACHER = 'subject_teacher',
  PARENT = 'parent',
  STUDENT = 'student',
}

export enum SheetStatus {
  DRAFT = 'draft',
  SUBMITTED = 'submitted',
  FORM_REVIEWED = 'form_reviewed',
  APPROVED = 'approved',
  PUBLISHED = 'published',
  REJECTED = 'rejected',
}

export enum SheetMode {
  STUDENT_MULTI_SUBJECT = 'student_multi_subject',
  CLASS_SUBJECT = 'class_subject',
}

export enum LevelBand {
  JUNIOR = 'junior',
  SENIOR = 'senior',
}

export enum Track {
  JUNIOR = 'junior',
  SCIENCE = 'science',
  ARTS = 'arts',
  COMMERCIAL = 'commercial',
}

export enum AccessMode {
  FREE = 'free',
  PAID = 'paid',
  FREE_UNTIL = 'free_until',
}

export enum LedgerEntryType {
  INVOICE_CHARGE = 'invoice_charge',
  PAYMENT_RECEIPT = 'payment_receipt',
  DISCOUNT = 'discount',
  WAIVER = 'waiver',
  CREDIT = 'credit',
  REFUND = 'refund',
  REVERSAL = 'reversal',
}

export enum NotificationChannel {
  WHATSAPP = 'whatsapp',
  SMS = 'sms',
  EMAIL = 'email',
}

export interface SchoolConfig {
  id: string;
  name: string;
  slug: string;
  code: string;
  motto: string;
  address: string;
  phone: string;
  email: string;
  primaryColor: string;
  accentColor: string;
  logoText: string;
  logoDataUrl?: string;
  timezone: 'Africa/Lagos';
  requireMfaForAdmins: boolean;
  resultPinLength: number; // default 6
  resultOtpExpiryMinutes: number; // default 60
  resultMaxLookupAttempts: number; // default 3
  ownerId: string;
}

export interface AcademicSession {
  id: string;
  name: string;
  startsOn: string;
  endsOn: string;
  isCurrent: boolean;
}

export interface AcademicTerm {
  id: string;
  sessionId: string;
  termNumber: 1 | 2 | 3;
  name: string;
  startsOn: string;
  endsOn: string;
  nextTermBeginsOn: string;
  isCurrent: boolean;
  resultsPublishedAt?: string;
}

export interface SchoolClass {
  id: string;
  name: string;
  levelBand: LevelBand;
  sortOrder: number;
  arms: string[];
}

export interface Subject {
  id: string;
  code: string;
  name: string;
  levelBand: LevelBand | 'both';
  track: 'core' | 'science' | 'arts' | 'commercial' | 'elective';
}

export interface AssessmentComponent {
  key: string;
  label: string;
  maxScore: number;
}

export interface AssessmentScheme {
  id: string;
  name: string;
  levelBand: LevelBand;
  components: AssessmentComponent[];
  totalMax: number;
  isDefault: boolean;
}

export interface GradeBand {
  grade: string;
  min: number;
  max: number;
  remark: string;
  points: number;
}

export interface GradingScale {
  id: string;
  name: string;
  levelBand: LevelBand;
  roundingMode: 'half_up' | 'floor' | 'none';
  bands: GradeBand[];
  isDefault: boolean;
}

export interface Guardian {
  id: string;
  fullName: string;
  phone: string;
  email: string;
  relationship: string;
  preferredChannel: NotificationChannel;
  ndpaConsentAt?: string;
  channelConsent: {
    whatsapp: boolean;
    sms: boolean;
    email: boolean;
  };
}

export interface Student {
  id: string;
  schoolId: string;
  admissionNumber: string;
  surname: string;
  firstName: string;
  middleName?: string;
  gender: 'M' | 'F';
  dob: string;
  classId: string;
  armName: string;
  track: Track;
  status: 'active' | 'promoted' | 'transferred' | 'withdrawn' | 'graduated' | 'alumni';
  guardianId: string;
  admittedOn: string;
  subjectIds: string[];
  hasFeeHold?: boolean;
  hasWaiver?: boolean;
  waiverReason?: string;
  pinHash?: string;
}

export interface StaffMember {
  id: string;
  schoolId: string;
  staffCode: string;
  fullName: string;
  email: string;
  phone: string;
  role: AppRole;
  jobTitle: string;
  assignedClassIds: string[];
  assignedSubjectIds: string[];
  formClassId?: string;
  formArm?: string;
  status: 'active' | 'leave' | 'inactive';
}

export interface ExtractedCell {
  key: string; // e.g. 'ca1', 'ca2', 'exam'
  value: number | null;
  confidence: number; // 0..1
  unreadable: boolean;
  blankOrAbsent: 'present' | 'blank' | 'absent';
  flag?: string;
  resolved: boolean;
}

export interface ScoreSheetRow {
  rowNumber: number;
  studentId: string;
  admissionNumber: string;
  studentName: string;
  subjectId: string;
  subjectName: string;
  cells: ExtractedCell[];
  rowFlag?: string;
}

export interface ScoreSheet {
  id: string;
  schoolId: string;
  termId: string;
  mode: SheetMode;
  classId: string;
  armName: string;
  studentId?: string; // used for pilot single-student multi-subject sheet
  subjectId?: string; // used for class_subject mode
  assessmentSchemeId: string;
  status: SheetStatus;
  qrToken: string;
  version: number;
  rows: ScoreSheetRow[];
  imagePreviewDataUrl?: string;
  extractionMeta?: {
    provider: string;
    model: string;
    extractedAt: string;
    rawJson: string;
    promptVersion: string;
  };
  rejectionReason?: string;
  submittedBy?: string;
  reviewedBy?: string;
  approvedBy?: string;
  approvedAt?: string;
  publishedAt?: string;
  updatedAt: string;
}

export interface ReportCardSubjectLine {
  subjectId: string;
  subjectName: string;
  scores: Record<string, number | null>;
  total: number;
  roundedTotal: number;
  grade: string;
  remark: string;
  classAverage: number;
}

export interface ReportCard {
  id: string;
  schoolId: string;
  termId: string;
  studentId: string;
  admissionNumber: string;
  studentName: string;
  classId: string;
  className: string;
  armName: string;
  version: number;
  status: 'current' | 'replaced';
  supersedesId?: string;
  subjects: ReportCardSubjectLine[];
  totalScore: number;
  averageScore: number;
  position: number;
  classSize: number;
  formTeacherRemark: string;
  principalRemark: string;
  attendancePresent: number;
  attendanceTotal: number;
  verificationCode: string;
  publishedAt: string;
  correctionReason?: string;
}

export interface AccessRule {
  id: string;
  schoolId: string;
  termId: string;
  classId?: string;
  mode: AccessMode;
  freeUntilIso?: string;
  priceKobo: number;
  enforceFeeHold: boolean;
}

export interface AccessEntitlement {
  id: string;
  schoolId: string;
  termId: string;
  studentId: string;
  source: 'payment' | 'waiver' | 'free_window';
  paymentReference?: string;
  waiverReason?: string;
  grantedBy?: string;
  grantedAt: string;
}

export interface AccessAttempt {
  id: string;
  admissionNumberHash: string;
  deviceHash: string;
  outcome: 'ok' | 'invalid_credentials' | 'rate_limited' | 'not_published' | 'fee_held' | 'payment_required';
  createdAt: string;
}

export interface FeeItem {
  id: string;
  label: string;
  amountKobo: number;
  isOptional: boolean;
}

export interface FeeStructure {
  id: string;
  schoolId: string;
  termId: string;
  classId: string;
  name: string;
  dueDate: string;
  items: FeeItem[];
}

export interface InvoiceLine {
  id: string;
  label: string;
  amountKobo: number;
  lineType: 'fee_item' | 'optional' | 'discount' | 'scholarship' | 'arrears_bf' | 'credit_applied';
}

export interface Invoice {
  id: string;
  schoolId: string;
  termId: string;
  studentId: string;
  studentName: string;
  admissionNumber: string;
  classId: string;
  invoiceNumber: string;
  dueDate: string;
  lines: InvoiceLine[];
  subtotalKobo: number;
  discountKobo: number;
  arrearsKobo: number;
  totalKobo: number;
  paidKobo: number;
  creditKobo: number;
  balanceKobo: number;
  status: 'draft' | 'issued' | 'partial' | 'paid' | 'void';
  createdAt: string;
}

export interface PaymentRecord {
  id: string;
  schoolId: string;
  invoiceId: string;
  studentId: string;
  amountKobo: number;
  currency: 'NGN';
  method: 'paystack' | 'transfer' | 'cash' | 'bank_teller';
  providerReference: string;
  evidenceNote?: string;
  status: 'pending' | 'verified' | 'reversed';
  receiptNumber?: string;
  recordedBy: string;
  reversalApprovedBy?: string;
  createdAt: string;
}

export interface LedgerEntry {
  id: string;
  schoolId: string;
  studentId?: string;
  invoiceId?: string;
  paymentId?: string;
  entryType: LedgerEntryType;
  amountKobo: number; // signed integer kobo
  reversesEntryId?: string;
  referenceKey: string;
  description: string;
  actorUserId: string;
  createdAt: string;
}

export interface NotificationTemplate {
  id: string;
  eventType: string;
  channel: NotificationChannel;
  subject: string;
  body: string;
  active: boolean;
}

export interface NotificationOutboxItem {
  id: string;
  schoolId: string;
  dedupeKey: string;
  eventType: string;
  studentId?: string;
  guardianId?: string;
  recipient: string;
  channel: NotificationChannel;
  fallbackChannels: NotificationChannel[];
  subject: string;
  body: string;
  status: 'pending' | 'sent' | 'failed' | 'cancelled_stale' | 'not_connected';
  scheduledFor: string;
  attempts: number;
  lastError?: string;
  createdAt: string;
}

export interface AttendanceRecord {
  id: string;
  schoolId: string;
  termId: string;
  classId: string;
  armName: string;
  studentId: string;
  date: string;
  status: 'present' | 'absent' | 'late' | 'excused';
  note?: string;
}

export interface TimetableSlot {
  id: string;
  classId: string;
  day: 'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri';
  period: number;
  timeRange: string;
  subjectName: string;
  teacherName: string;
}

export interface ExamTimetableSlot {
  id: string;
  classId: string;
  dayLabel: string; // e.g. 'Mon 12 Jan' or 'Day 1'
  session: 'Morning' | 'Midday' | 'Afternoon';
  timeRange: string;
  subjectName: string;
  room?: string;
}

export interface AuditLogEntry {
  id: string;
  schoolId: string;
  actorUserId: string;
  actorName: string;
  actorRole: AppRole;
  action: string;
  entityType: string;
  entityId?: string;
  summary: string;
  reason?: string;
  createdAt: string;
}

export interface HealthNote {
  id: string;
  studentId: string;
  category: 'health' | 'discipline';
  note: string;
  recordedBy: string;
  createdAt: string;
}

export interface AiChatMessage {
  id: string;
  role: 'assistant' | 'user';
  text: string;
  createdAt: string; // ISO timestamp
  viaVoice?: boolean;
  scope?: 'class' | 'exam' | 'system';
}

export interface WorkspaceState {
  school: SchoolConfig;
  sessions: AcademicSession[];
  terms: AcademicTerm[];
  classes: SchoolClass[];
  subjects: Subject[];
  assessmentSchemes: AssessmentScheme[];
  gradingScales: GradingScale[];
  guardians: Guardian[];
  students: Student[];
  staff: StaffMember[];
  scoreSheets: ScoreSheet[];
  reportCards: ReportCard[];
  accessRules: AccessRule[];
  entitlements: AccessEntitlement[];
  accessAttempts: AccessAttempt[];
  feeStructures: FeeStructure[];
  invoices: Invoice[];
  payments: PaymentRecord[];
  ledgerEntries: LedgerEntry[];
  templates: NotificationTemplate[];
  outbox: NotificationOutboxItem[];
  attendance: AttendanceRecord[];
  timetable: TimetableSlot[];
  examTimetable?: ExamTimetableSlot[];
  timetableChatHistory?: Record<string, AiChatMessage[]>;
  aiAssistantHistory?: AiChatMessage[];
  auditLog: AuditLogEntry[];
  healthNotes: HealthNote[];
  mfaVerifiedSession: boolean;
}
