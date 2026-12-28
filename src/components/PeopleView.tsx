import React, { useEffect, useMemo, useState } from 'react';
import Papa from 'papaparse';
import {
  AlertTriangle,
  CalendarCheck2,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  FileCheck2,
  KeyRound,
  RefreshCw,
  ShieldAlert,
  Upload,
  UserPlus,
  Wallet,
} from 'lucide-react';
import { ImportRowError, ParsedStudentImportRow, validateStudentImportRows } from '../domain/importParser';
import { formatLagosDateTime, formatLagosShortDate, generateParentPin } from '../domain/access';
import { formatOrdinal } from '../domain/grading';
import { formatNaira } from '../domain/money';
import { AppRole, Guardian, HealthNote, Student, Track, WorkspaceState } from '../domain/types';

interface PeopleViewProps {
  state: WorkspaceState;
  role: AppRole;
  initialStudentId?: string | null;
  onSelectedStudentChange?: (studentId: string | null) => void;
  onOpenVerify?: (verificationCode: string) => void;
  onOpenResultsTab?: () => void;
  onOpenFeesTab?: () => void;
  onAddStudent: (student: Student, guardian: Guardian) => void;
  onCommitImport: (rows: ParsedStudentImportRow[]) => void;
  onAddHealthNote: (studentId: string, category: 'health' | 'discipline', note: string) => void;
  onUpdateParentPin?: (studentId: string, newPin: string, applyToSiblings: boolean) => void;
}

const SAMPLE_CSV = `admission_number,surname,first_name,gender,class,arm,track,guardian_name,guardian_phone,guardian_email
CHC/2026/021,Oluwaseun,Teniola,F,SS2,Science,science,Mrs. Oluwaseun,+2348031112233,teni.mum@example.com
CHC/2026/022,Ibrahim,Yusuf,M,SS1,Arts,arts,Mr. Ibrahim,+2348024445566,ibrahim@example.com`;

export const PeopleView: React.FC<PeopleViewProps> = ({
  state,
  role,
  initialStudentId,
  onSelectedStudentChange,
  onOpenVerify,
  onOpenResultsTab,
  onOpenFeesTab,
  onAddStudent,
  onCommitImport,
  onAddHealthNote,
  onUpdateParentPin,
}) => {
  const [subTab, setSubTab] = useState<'students' | 'import' | 'staff' | 'restricted'>('students');
  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState('all');
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(initialStudentId || null);
  const [expandedCardId, setExpandedCardId] = useState<string | null>(null);
  const [inlineNoteCategory, setInlineNoteCategory] = useState<'health' | 'discipline'>('health');
  const [inlineNoteText, setInlineNoteText] = useState('');
  const [revealParentPin, setRevealParentPin] = useState(false);
  const [copiedPinFeedback, setCopiedPinFeedback] = useState<'pin' | 'share' | null>(null);
  const canManagePins =
    role === AppRole.OWNER || role === AppRole.PRINCIPAL || role === AppRole.ADMIN_OFFICER;

  useEffect(() => {
    if (initialStudentId) {
      setSubTab('students');
      setSelectedStudentId(initialStudentId);
      setExpandedCardId(null);
    } else if (initialStudentId === null) {
      setSelectedStudentId(null);
    }
  }, [initialStudentId]);

  const selectStudent = (id: string | null) => {
    setSelectedStudentId(id);
    setExpandedCardId(null);
    onSelectedStudentChange?.(id);
  };

  // Add student state
  const [showAdd, setShowAdd] = useState(false);
  const [admNo, setAdmNo] = useState('CHC/2026/020');
  const [surname, setSurname] = useState('');
  const [firstName, setFirstName] = useState('');
  const [gender, setGender] = useState<'M' | 'F'>('F');
  const [classId, setClassId] = useState(state.classes[4]?.id || state.classes[0]?.id || '');
  const [armName, setArmName] = useState('Science');
  const [guardianName, setGuardianName] = useState('');
  const [guardianPhone, setGuardianPhone] = useState('');
  const [ndpaConsent, setNdpaConsent] = useState(true);

  // Import state
  const [csvText, setCsvText] = useState('');
  const [importPreview, setImportPreview] = useState<{
    validRows: ParsedStudentImportRow[];
    errors: ImportRowError[];
    canCommit: boolean;
  } | null>(null);
  const [importDone, setImportDone] = useState('');

  // Restricted note state
  const canViewRestricted =
    role === AppRole.OWNER ||
    role === AppRole.PRINCIPAL ||
    role === AppRole.ADMIN_OFFICER ||
    role === AppRole.FORM_TEACHER;
  const [noteStudentId, setNoteStudentId] = useState(state.students[0]?.id || '');
  const [noteCategory, setNoteCategory] = useState<'health' | 'discipline'>('health');
  const [noteText, setNoteText] = useState('');

  const selectedStudent = useMemo(
    () => state.students.find((s) => s.id === selectedStudentId) || null,
    [state.students, selectedStudentId]
  );

  const filteredStudents = useMemo(() => {
    return state.students.filter((st) => {
      if (classFilter !== 'all' && st.classId !== classFilter) return false;
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return (
        st.admissionNumber.toLowerCase().includes(q) ||
        `${st.surname} ${st.firstName}`.toLowerCase().includes(q)
      );
    });
  }, [state.students, classFilter, search]);

  const handleParseCsv = (text: string) => {
    setCsvText(text);
    setImportDone('');
    if (!text.trim()) {
      setImportPreview(null);
      return;
    }
    const parsed = Papa.parse<Record<string, string>>(text.trim(), {
      header: true,
      skipEmptyLines: true,
    });
    const existingAdmissions = new Set(state.students.map((s) => s.admissionNumber.toUpperCase()));
    const result = validateStudentImportRows(parsed.data, state.classes, existingAdmissions);
    setImportPreview(result);
  };

  const handleCreateStudent = (e: React.FormEvent) => {
    e.preventDefault();
    if (!surname.trim() || !firstName.trim() || !admNo.trim()) return;
    const gId = `g-${Date.now()}`;
    const selectedClass = state.classes.find((c) => c.id === classId);
    const guardian: Guardian = {
      id: gId,
      fullName: guardianName.trim() || 'Parent / Guardian',
      phone: guardianPhone.trim() || '+2348000000000',
      email: `${surname.toLowerCase()}@example.com`,
      relationship: 'Guardian',
      preferredChannel: 'whatsapp' as any,
      ndpaConsentAt: ndpaConsent ? new Date().toISOString() : undefined,
      channelConsent: { whatsapp: ndpaConsent, sms: ndpaConsent, email: ndpaConsent },
    };
    const student: Student = {
      id: `st-${Date.now()}`,
      schoolId: state.school.id,
      admissionNumber: admNo.trim().toUpperCase(),
      surname: surname.trim(),
      firstName: firstName.trim(),
      gender,
      dob: '2011-01-01',
      classId,
      armName,
      track: selectedClass?.levelBand === 'junior' ? Track.JUNIOR : Track.SCIENCE,
      status: 'active',
      guardianId: gId,
      admittedOn: new Date().toISOString().slice(0, 10),
      subjectIds: state.subjects.slice(0, 3).map((s) => s.id),
      pinHash: generateParentPin(state.school.resultPinLength || 6),
    };
    onAddStudent(student, guardian);
    setSurname('');
    setFirstName('');
    setGuardianName('');
    setGuardianPhone('');
    setShowAdd(false);
  };

  return (
    <div className="space-y-5 min-w-0">
      {/* Sub-navigation tabs — fully responsive on mobile without clipping */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 min-w-0">
        <div className="grid grid-cols-2 sm:inline-flex items-center gap-1.5 bg-[#f4f6f9] p-1 rounded-2xl sm:rounded-full w-full sm:w-auto min-w-0">
          {[
            { id: 'students', label: `Students (${state.students.length})` },
            { id: 'import', label: 'CSV Import' },
            { id: 'staff', label: `Staff (${state.staff.length})` },
            { id: 'restricted', label: 'Health & Notes' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setSubTab(t.id as any);
                selectStudent(null);
              }}
              className={`px-3 sm:px-4 py-2 sm:py-1.5 rounded-xl sm:rounded-full text-xs font-semibold clasra-transition text-center truncate ${
                subTab === t.id ? 'bg-white text-[#141517] shadow-xs' : 'text-[#666b75] hover:text-[#141517]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {subTab === 'students' && !selectedStudent && (
          <button
            type="button"
            onClick={() => setShowAdd((v) => !v)}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-full bg-[#141517] text-white px-4 py-2.5 sm:py-2 text-xs font-semibold hover:opacity-90 clasra-transition shrink-0"
          >
            <UserPlus className="w-3.5 h-3.5" /> Admit Student
          </button>
        )}
      </div>

      {/* Add Student Drawer */}
      {subTab === 'students' && showAdd && (
        <form onSubmit={handleCreateStudent} className="clasra-kpi rounded-[26px] bg-[var(--clasra-sky)] p-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <input required placeholder="Admission No." value={admNo} onChange={(e) => setAdmNo(e.target.value)} className="rounded-xl bg-white border border-[#dbe4f2] px-3 py-2 text-sm font-mono-num" />
          <input required placeholder="Surname" value={surname} onChange={(e) => setSurname(e.target.value)} className="rounded-xl bg-white border border-[#dbe4f2] px-3 py-2 text-sm" />
          <input required placeholder="First name" value={firstName} onChange={(e) => setFirstName(e.target.value)} className="rounded-xl bg-white border border-[#dbe4f2] px-3 py-2 text-sm" />
          <select value={gender} onChange={(e) => setGender(e.target.value as 'M' | 'F')} className="rounded-xl bg-white border border-[#dbe4f2] px-3 py-2 text-sm">
            <option value="F">Female</option>
            <option value="M">Male</option>
          </select>
          <select value={classId} onChange={(e) => setClassId(e.target.value)} className="rounded-xl bg-white border border-[#dbe4f2] px-3 py-2 text-sm">
            {state.classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <input placeholder="Arm (e.g. Science)" value={armName} onChange={(e) => setArmName(e.target.value)} className="rounded-xl bg-white border border-[#dbe4f2] px-3 py-2 text-sm" />
          <input required placeholder="Guardian full name" value={guardianName} onChange={(e) => setGuardianName(e.target.value)} className="rounded-xl bg-white border border-[#dbe4f2] px-3 py-2 text-sm" />
          <input required placeholder="Guardian phone (+234...)" value={guardianPhone} onChange={(e) => setGuardianPhone(e.target.value)} className="rounded-xl bg-white border border-[#dbe4f2] px-3 py-2 text-sm" />
          <label className="sm:col-span-2 lg:col-span-3 flex items-center gap-2 text-xs text-[#3b475c]">
            <input type="checkbox" checked={ndpaConsent} onChange={(e) => setNdpaConsent(e.target.checked)} />
            Guardian NDPA 2023 data processing &amp; notification consent recorded
          </label>
          <div className="flex justify-end">
            <button type="submit" className="rounded-full bg-[#141517] text-white px-5 py-2 text-xs font-semibold">
              Save admission
            </button>
          </div>
        </form>
      )}

      {/* Students — Nested Detail Page */}
      {subTab === 'students' && selectedStudent && (() => {
        const cls = state.classes.find((c) => c.id === selectedStudent.classId);
        const guardian = state.guardians.find((g) => g.id === selectedStudent.guardianId);
        const enrolledSubjects = selectedStudent.subjectIds.map((id) => {
          const s = state.subjects.find((x) => x.id === id);
          return s ? s.name : id;
        });
        const studentNotes = state.healthNotes.filter((n) => n.studentId === selectedStudent.id);

        // Attached Report Cards (current first, newest first)
        const studentCards = state.reportCards
          .filter((rc) => rc.studentId === selectedStudent.id)
          .sort((a, b) => {
            if (a.status !== b.status) return a.status === 'current' ? -1 : 1;
            return b.publishedAt.localeCompare(a.publishedAt);
          });
        const currentCard = studentCards.find((rc) => rc.status === 'current') || null;

        // Pending / un-published score sheets that contain this student
        const studentSheets = state.scoreSheets.filter(
          (sh) =>
            sh.studentId === selectedStudent.id ||
            sh.rows.some((r) => r.studentId === selectedStudent.id)
        );

        // Invoices & payments attached to this student
        const studentInvoices = state.invoices.filter((i) => i.studentId === selectedStudent.id);
        const studentPayments = state.payments
          .filter((p) => p.studentId === selectedStudent.id)
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        const totalBilledKobo = studentInvoices.reduce((s, i) => s + i.totalKobo, 0);
        const totalPaidKobo = studentInvoices.reduce((s, i) => s + i.paidKobo, 0);
        const totalBalanceKobo = studentInvoices.reduce((s, i) => s + i.balanceKobo, 0);

        // Attendance summary
        const studentAttendance = state.attendance.filter((a) => a.studentId === selectedStudent.id);
        const attPresent = studentAttendance.filter((a) => a.status === 'present').length;
        const attAbsent = studentAttendance.filter((a) => a.status === 'absent').length;
        const attLate = studentAttendance.filter((a) => a.status === 'late').length;
        const attExcused = studentAttendance.filter((a) => a.status === 'excused').length;
        const attRate =
          studentAttendance.length > 0
            ? Math.round(((attPresent + attLate) / studentAttendance.length) * 100)
            : null;

        return (
          <div className="clasra-card rounded-[26px] p-5 sm:p-6 space-y-5">
            <button
              type="button"
              onClick={() => selectStudent(null)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#4b515c] hover:text-[#141517]"
            >
              <ChevronLeft className="w-4 h-4" /> Back to students
            </button>

            {/* Student Identity Header */}
            <div className="flex flex-wrap items-center justify-between gap-4 min-w-0">
              <div className="flex items-center gap-4 min-w-0">
                <div className="w-14 h-14 rounded-2xl bg-[#0f1117] text-white text-lg font-bold flex items-center justify-center shrink-0">
                  {selectedStudent.surname[0]}{selectedStudent.firstName[0]}
                </div>
                <div className="min-w-0">
                  <h2 className="font-display text-lg sm:text-xl font-bold text-[#141517] truncate">
                    {selectedStudent.surname} {selectedStudent.firstName}
                    {selectedStudent.middleName ? ` ${selectedStudent.middleName}` : ''}
                  </h2>
                  <p className="text-xs text-[#666b75] mt-0.5">
                    {selectedStudent.gender === 'F' ? 'Female' : 'Male'} · {cls?.name || selectedStudent.classId} {selectedStudent.armName} ·{' '}
                    <span className="font-mono-num">{selectedStudent.admissionNumber}</span>
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`rounded-full px-3 py-1 text-[11px] font-semibold ${
                    currentCard
                      ? 'bg-[var(--clasra-mint)] text-[#1c6b3a]'
                      : studentSheets.length > 0
                        ? 'bg-[var(--clasra-butter)] text-[#6b5614]'
                        : 'bg-[#f4f6f9] text-[#5c626d]'
                  }`}
                >
                  {currentCard
                    ? `Result Published (${currentCard.averageScore.toFixed(1)}%)`
                    : studentSheets.length > 0
                      ? `${studentSheets.length} Score Sheet(s) in Progress`
                      : 'No Result Attached'}
                </span>
                {selectedStudent.hasFeeHold && (
                  <span className="rounded-full bg-[#fef2f0] text-[#b83220] px-3 py-1 text-[11px] font-semibold">
                    Fee Hold
                  </span>
                )}
                {selectedStudent.hasWaiver && (
                  <span className="rounded-full bg-[var(--clasra-lavender)] text-[#312266] px-3 py-1 text-[11px] font-semibold">
                    Waiver Active
                  </span>
                )}
              </div>
            </div>

            {/* Key Facts Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              <div className="rounded-2xl bg-[#f6f7f9] p-3.5">
                <div className="text-[11px] text-[#8a909b]">Admission No.</div>
                <div className="text-xs sm:text-sm font-mono-num font-semibold text-[#141517] mt-0.5 truncate">
                  {selectedStudent.admissionNumber}
                </div>
              </div>
              <div className="rounded-2xl bg-[#f6f7f9] p-3.5">
                <div className="text-[11px] text-[#8a909b]">Status</div>
                <div className={`text-xs sm:text-sm font-semibold capitalize mt-0.5 ${selectedStudent.hasFeeHold ? 'text-[#c94a38]' : 'text-[#1c8549]'}`}>
                  {selectedStudent.hasFeeHold ? 'Fee hold' : selectedStudent.status}
                </div>
              </div>
              <div className="rounded-2xl bg-[#f6f7f9] p-3.5">
                <div className="text-[11px] text-[#8a909b]">Track</div>
                <div className="text-xs sm:text-sm font-semibold text-[#141517] capitalize mt-0.5">
                  {selectedStudent.track}
                </div>
              </div>
              <div className="rounded-2xl bg-[#f6f7f9] p-3.5">
                <div className="text-[11px] text-[#8a909b]">Date of Birth</div>
                <div className="text-xs sm:text-sm font-mono-num font-medium text-[#141517] mt-0.5">
                  {selectedStudent.dob}
                </div>
              </div>
              <div className="rounded-2xl bg-[#f6f7f9] p-3.5">
                <div className="text-[11px] text-[#8a909b]">Admitted On</div>
                <div className="text-xs sm:text-sm font-mono-num font-medium text-[#141517] mt-0.5">
                  {selectedStudent.admittedOn}
                </div>
              </div>
              <div className="rounded-2xl bg-[#f6f7f9] p-3.5">
                <div className="text-[11px] text-[#8a909b]">Subjects</div>
                <div className="text-xs sm:text-sm font-mono-num font-semibold text-[#141517] mt-0.5">
                  {selectedStudent.subjectIds.length} enrolled
                </div>
              </div>
            </div>

            {/* Attached Results & Report Cards Section */}
            <section className="clasra-subcard rounded-[22px] border-[#ddd4f9] bg-[#faf8ff] p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <FileCheck2 className="w-4 h-4 text-[#312266]" />
                  <h3 className="font-display text-base font-bold text-[#0f1117]">
                    Attached Results ({studentCards.length})
                  </h3>
                </div>
                {onOpenResultsTab && (
                  <button
                    type="button"
                    onClick={onOpenResultsTab}
                    className="text-xs font-semibold text-[#312266] hover:underline"
                  >
                    Open Results module
                  </button>
                )}
              </div>

              {studentCards.length === 0 ? (
                <div className="rounded-2xl bg-white p-4 space-y-1.5">
                  <p className="text-sm font-semibold text-[#141517]">
                    No published report card attached to this student yet.
                  </p>
                  {studentSheets.length > 0 ? (
                    <div className="text-xs text-[#666b75] space-y-1 pt-1">
                      <div className="font-semibold text-[#8c5d12]">
                        Found {studentSheets.length} score sheet(s) containing scores for this student:
                      </div>
                      {studentSheets.map((sh) => (
                        <div key={sh.id} className="font-mono-num text-[11px]">
                          {sh.qrToken} · <span className="capitalize">{sh.status.replace('_', ' ')}</span> ({sh.rows.length} rows)
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-[#666b75]">
                      Capture and approve score sheets for their class to publish a report card.
                    </p>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  {studentCards.map((rc) => {
                    const termName = state.terms.find((t) => t.id === rc.termId)?.name || 'Current Term';
                    const isExpanded = expandedCardId === rc.id || studentCards.length === 1;
                    return (
                      <div key={rc.id} className="rounded-2xl bg-white border border-[#ebe6fb] overflow-hidden">
                        <div className="p-4 flex flex-wrap items-center justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-sm font-bold text-[#0f1117]">
                                {termName} · {rc.className} {rc.armName}
                              </span>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold capitalize ${
                                  rc.status === 'current'
                                    ? 'bg-[var(--clasra-mint)] text-[#1c6b3a]'
                                    : 'bg-[#f4f6f9] text-[#5c626d]'
                                }`}
                              >
                                {rc.status} v{rc.version}
                              </span>
                            </div>
                            <div className="text-xs text-[#5a606d] mt-1 font-mono-num">
                              Avg: <strong className="text-[#0f1117]">{rc.averageScore.toFixed(1)}%</strong> · Position:{' '}
                              <strong className="text-[#0f1117]">{formatOrdinal(rc.position)}</strong> of {rc.classSize} · Code:{' '}
                              <span className="text-[#312266]">{rc.verificationCode}</span>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            {onOpenVerify ? (
                              <button
                                type="button"
                                onClick={() => onOpenVerify(rc.verificationCode)}
                                className="inline-flex items-center gap-1 rounded-full bg-[#0f1117] text-white px-3 py-1.5 text-[11px] font-semibold"
                              >
                                <ExternalLink className="w-3 h-3" /> Verify Page
                              </button>
                            ) : (
                              <a
                                href={`/verify?code=${encodeURIComponent(rc.verificationCode)}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 rounded-full bg-[#0f1117] text-white px-3 py-1.5 text-[11px] font-semibold"
                              >
                                <ExternalLink className="w-3 h-3" /> Verify Page
                              </a>
                            )}
                            {studentCards.length > 1 && (
                              <button
                                type="button"
                                onClick={() => setExpandedCardId(isExpanded ? null : rc.id)}
                                className="inline-flex items-center gap-1 rounded-full border border-[#dfe3ea] px-3 py-1.5 text-[11px] font-semibold text-[#141517]"
                              >
                                {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                                {isExpanded ? 'Hide scores' : 'Scores'}
                              </button>
                            )}
                          </div>
                        </div>

                        {isExpanded && (
                          <div className="border-t border-[#f0ecfb] p-4 space-y-3">
                            <div className="overflow-x-auto">
                              <table className="w-full text-left text-xs border-collapse">
                                <thead>
                                  <tr className="text-[#8a909b] border-b border-[#f2f4f7]">
                                    <th className="py-1.5 pr-3 font-medium">Subject</th>
                                    <th className="py-1.5 pr-3 font-medium text-right">Total</th>
                                    <th className="py-1.5 pr-3 font-medium text-center">Grade</th>
                                    <th className="py-1.5 font-medium">Remark</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-[#f5f6f8]">
                                  {rc.subjects.map((sub) => (
                                    <tr key={sub.subjectId}>
                                      <td className="py-2 pr-3 font-semibold text-[#141517]">{sub.subjectName}</td>
                                      <td className="py-2 pr-3 text-right font-mono-num">{sub.roundedTotal}</td>
                                      <td className="py-2 pr-3 text-center font-bold">{sub.grade}</td>
                                      <td className="py-2 text-[#5c626d]">{sub.remark}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-[#4b515c] pt-1">
                              <div><strong>Form Teacher:</strong> {rc.formTeacherRemark}</div>
                              <div><strong>Principal:</strong> {rc.principalRemark}</div>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Fees & Attendance Side-by-Side */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Fees & Payment History */}
              <section className="clasra-subcard rounded-[22px] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Wallet className="w-4 h-4 text-[#0f1117]" />
                    <h3 className="text-sm font-bold text-[#0f1117]">Fees &amp; Payment History</h3>
                  </div>
                  {onOpenFeesTab && (
                    <button
                      type="button"
                      onClick={onOpenFeesTab}
                      className="text-xs font-semibold text-[#4b515c] hover:text-[#0f1117] hover:underline"
                    >
                      Manage fees
                    </button>
                  )}
                </div>

                {/* Clear Owing / Paid Status Banner */}
                {studentInvoices.length > 0 && (
                  <div
                    className={`rounded-2xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs font-semibold ${
                      totalBalanceKobo <= 0
                        ? 'bg-[var(--clasra-mint)] text-[#1c6b3a]'
                        : totalPaidKobo > 0
                          ? 'bg-[var(--clasra-butter)] text-[#6b5614]'
                          : 'bg-[#fef2f0] text-[#b83220]'
                    }`}
                  >
                    <span>
                      {totalBalanceKobo <= 0
                        ? 'Paid in full — no balance owing'
                        : totalPaidKobo > 0
                          ? 'Part payment made — balance still owing'
                          : 'Currently owing — no payment recorded yet'}
                    </span>
                    <span className="font-mono-num font-bold">
                      {totalBalanceKobo <= 0 ? '₦0 due' : `${formatNaira(totalBalanceKobo, { showKobo: false })} due`}
                    </span>
                  </div>
                )}

                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-xl bg-[var(--clasra-sky)] p-2.5">
                    <div className="text-[10px] text-[#4f5d75]">Total Billed</div>
                    <div className="text-xs font-mono-num font-bold text-[#0f1117] mt-0.5">
                      {formatNaira(totalBilledKobo, { showKobo: false })}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[var(--clasra-mint)] p-2.5">
                    <div className="text-[10px] text-[#235c37]">Total Paid</div>
                    <div className="text-xs font-mono-num font-bold text-[#1c6b3a] mt-0.5">
                      {formatNaira(totalPaidKobo, { showKobo: false })}
                    </div>
                  </div>
                  <div className={`rounded-xl p-2.5 ${totalBalanceKobo > 0 ? 'bg-[#fef2f0]' : 'bg-[var(--clasra-butter)]'}`}>
                    <div className={`text-[10px] ${totalBalanceKobo > 0 ? 'text-[#8f2416]' : 'text-[#6b5614]'}`}>
                      Currently Owing
                    </div>
                    <div className={`text-xs font-mono-num font-bold mt-0.5 ${totalBalanceKobo > 0 ? 'text-[#b83220]' : 'text-[#1c6b3a]'}`}>
                      {totalBalanceKobo <= 0 ? '₦0' : formatNaira(totalBalanceKobo, { showKobo: false })}
                    </div>
                  </div>
                </div>

                {studentInvoices.length === 0 ? (
                  <p className="text-xs text-[#666b75]">No invoices issued for this student yet.</p>
                ) : (
                  <div className="divide-y divide-[#f2f4f7] text-xs">
                    {studentInvoices.map((inv) => {
                      const tName = state.terms.find((t) => t.id === inv.termId)?.name || 'Term';
                      return (
                        <div key={inv.id} className="py-2 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-semibold text-[#141517] truncate">
                              {inv.invoiceNumber} · {tName}
                            </div>
                            <div className="text-[11px] text-[#8a909b]">Due {inv.dueDate}</div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className={`font-mono-num font-bold ${inv.balanceKobo <= 0 ? 'text-[#1c6b3a]' : 'text-[#b83220]'}`}>
                              {inv.balanceKobo <= 0 ? 'Paid' : `${formatNaira(inv.balanceKobo, { showKobo: false })} owing`}
                            </div>
                            <div className="text-[10px] text-[#8a909b] font-mono-num">
                              Paid {formatNaira(inv.paidKobo, { showKobo: false })} / {formatNaira(inv.totalKobo, { showKobo: false })}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="pt-2 border-t border-[#f2f4f7] space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-[#4b515c]">
                      Payment History ({studentPayments.length})
                    </span>
                    {studentPayments[0] && (
                      <span className="text-[10px] text-[#8a909b]">
                        Last paid {formatLagosShortDate(studentPayments[0].createdAt)}
                      </span>
                    )}
                  </div>
                  {studentPayments.length === 0 ? (
                    <p className="text-[11px] text-[#8a909b]">No payments recorded yet.</p>
                  ) : (
                    <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
                      {studentPayments.map((p) => (
                        <div
                          key={p.id}
                          className="rounded-xl bg-[#f8f9fc] px-3 py-2 flex items-start justify-between gap-2 text-[11px]"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-[#141517]">
                              {formatLagosDateTime(p.createdAt)}
                            </div>
                            <div className="text-[#666b75] font-mono-num truncate">
                              {p.method.replace('_', ' ')} · {p.providerReference}
                              {p.receiptNumber ? ` · ${p.receiptNumber}` : ''}
                            </div>
                            {p.recordedBy && (
                              <div className="text-[10px] text-[#8a909b]">Recorded by {p.recordedBy}</div>
                            )}
                          </div>
                          <div className="text-right shrink-0">
                            <div className={`font-mono-num font-bold ${p.status === 'reversed' ? 'text-[#8a909b] line-through' : 'text-[#1c6b3a]'}`}>
                              {formatNaira(p.amountKobo, { showKobo: false })}
                            </div>
                            {p.status === 'reversed' && (
                              <div className="text-[10px] text-[#b83220] font-semibold">Reversed</div>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </section>

              {/* Attendance, Guardian & Parent Result PIN */}
              <div className="space-y-4">
                <section className="clasra-subcard rounded-[22px] p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <CalendarCheck2 className="w-4 h-4 text-[#0f1117]" />
                      <h3 className="text-sm font-bold text-[#0f1117]">Attendance</h3>
                    </div>
                    {attRate !== null && (
                      <span className="text-xs font-mono-num font-bold text-[#1c6b3a]">{attRate}% rate</span>
                    )}
                  </div>
                  {studentAttendance.length === 0 ? (
                    <p className="text-xs text-[#666b75]">No attendance records marked yet.</p>
                  ) : (
                    <div className="grid grid-cols-4 gap-2 text-center text-xs">
                      <div className="rounded-xl bg-[var(--clasra-mint)] p-2">
                        <div className="font-mono-num font-bold text-[#141517]">{attPresent}</div>
                        <div className="text-[10px] text-[#235c37]">Present</div>
                      </div>
                      <div className="rounded-xl bg-[#fef2f0] p-2">
                        <div className="font-mono-num font-bold text-[#b83220]">{attAbsent}</div>
                        <div className="text-[10px] text-[#8f2416]">Absent</div>
                      </div>
                      <div className="rounded-xl bg-[var(--clasra-butter)] p-2">
                        <div className="font-mono-num font-bold text-[#6b5614]">{attLate}</div>
                        <div className="text-[10px] text-[#6b5614]">Late</div>
                      </div>
                      <div className="rounded-xl bg-[#f4f6f9] p-2">
                        <div className="font-mono-num font-bold text-[#141517]">{attExcused}</div>
                        <div className="text-[10px] text-[#5c626d]">Excused</div>
                      </div>
                    </div>
                  )}
                </section>

                {/* Parent Result PIN Card */}
                <section className="clasra-subcard rounded-[22px] border-[#ddd4f9] bg-[#faf8ff] p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <KeyRound className="w-4 h-4 text-[#312266]" />
                      <h3 className="text-sm font-bold text-[#0f1117]">Parent Result PIN</h3>
                    </div>
                    {canManagePins && onUpdateParentPin && (
                      <button
                        type="button"
                        onClick={() => {
                          const freshPin = generateParentPin(state.school.resultPinLength || 6);
                          onUpdateParentPin(selectedStudent.id, freshPin, true);
                          setRevealParentPin(true);
                        }}
                        className="inline-flex items-center gap-1 rounded-full bg-white border border-[#d6cef2] px-2.5 py-1 text-[11px] font-semibold text-[#312266] hover:border-[#312266]"
                      >
                        <RefreshCw className="w-3 h-3" /> {selectedStudent.pinHash ? 'Regenerate PIN' : 'Generate PIN'}
                      </button>
                    )}
                  </div>
                  <p className="text-[11px] text-[#5a606d]">
                    Parents can check results with <strong>{selectedStudent.surname} {selectedStudent.firstName}</strong>, class <strong>{cls?.name || selectedStudent.classId}</strong>, and this PIN — or with Admission ID <span className="font-mono-num">{selectedStudent.admissionNumber}</span>.
                  </p>
                  <div className="rounded-xl bg-white border border-[#ebe6fb] px-3 py-2.5 flex items-center justify-between gap-2">
                    <span className="font-mono-num text-base font-extrabold tracking-[0.25em] text-[#0f1117]">
                      {selectedStudent.pinHash
                        ? revealParentPin
                          ? selectedStudent.pinHash
                          : '••••••'
                        : 'NOT SET'}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {selectedStudent.pinHash && (
                        <>
                          <button
                            type="button"
                            onClick={() => setRevealParentPin((v) => !v)}
                            className="p-1.5 rounded-full text-[#5a606d] hover:bg-[#f4f6f9] hover:text-[#0f1117]"
                            aria-label={revealParentPin ? 'Hide Parent PIN' : 'Show Parent PIN'}
                          >
                            {revealParentPin ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard?.writeText(selectedStudent.pinHash || '').catch(() => {});
                              setCopiedPinFeedback('pin');
                              setTimeout(() => setCopiedPinFeedback(null), 1800);
                            }}
                            className="inline-flex items-center gap-1 rounded-full bg-[#f4f6f9] hover:bg-[#e6e9ef] px-2.5 py-1 text-[11px] font-semibold text-[#141517]"
                          >
                            <Copy className="w-3 h-3" /> {copiedPinFeedback === 'pin' ? 'Copied' : 'Copy'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const shareText = `${state.school.name} Result Portal\nStudent: ${selectedStudent.surname} ${selectedStudent.firstName}\nClass: ${cls?.name || selectedStudent.classId} ${selectedStudent.armName}\nAdmission ID: ${selectedStudent.admissionNumber}\nParent Result PIN: ${selectedStudent.pinHash}\nCheck at: ${window.location.origin}/verify`;
                              navigator.clipboard?.writeText(shareText).catch(() => {});
                              setCopiedPinFeedback('share');
                              setTimeout(() => setCopiedPinFeedback(null), 2000);
                            }}
                            className="inline-flex items-center gap-1 rounded-full bg-[#0f1117] text-white px-2.5 py-1 text-[11px] font-semibold hover:opacity-90"
                          >
                            {copiedPinFeedback === 'share' ? 'Copied!' : 'Copy Details'}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </section>

                {guardian && (
                  <div className="clasra-subcard rounded-[22px] p-4 space-y-1.5">
                    <div className="text-xs font-semibold text-[#8a909b]">Parent / Guardian</div>
                    <div className="text-sm font-bold text-[#141517]">
                      {guardian.fullName} <span className="font-normal text-[#666b75]">· {guardian.relationship}</span>
                    </div>
                    <div className="text-xs text-[#4b515c] break-all">
                      {guardian.phone} · {guardian.email}
                    </div>
                    <div className="text-xs text-[#1c6b3a] pt-0.5">
                      {guardian.ndpaConsentAt ? 'NDPA 2023 consent recorded' : 'NDPA consent pending'} · Prefers{' '}
                      <span className="capitalize">{guardian.preferredChannel}</span>
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-semibold text-[#8a909b]">Enrolled Subjects</div>
              <div className="flex flex-wrap gap-2">
                {enrolledSubjects.map((name) => (
                  <span key={name} className="rounded-full bg-[var(--clasra-sky)] px-3 py-1 text-xs font-medium text-[#141517]">
                    {name}
                  </span>
                ))}
              </div>
            </div>

            {canViewRestricted && (
              <div className="rounded-2xl bg-[var(--clasra-butter)]/70 p-4 space-y-3">
                <div className="text-xs font-semibold text-[#6b5614]">Restricted Health &amp; Discipline Notes</div>
                {studentNotes.length === 0 ? (
                  <p className="text-xs text-[#6b5614]/80">No notes recorded for this student yet.</p>
                ) : (
                  <div className="space-y-1.5">
                    {studentNotes.map((n) => (
                      <div key={n.id} className="text-xs text-[#4f3f0e] bg-white/70 rounded-xl px-3 py-2">
                        <span className="font-semibold capitalize">{n.category}:</span> {n.note}
                      </div>
                    ))}
                  </div>
                )}
                <div className="flex flex-wrap gap-2 pt-1">
                  <select
                    value={inlineNoteCategory}
                    onChange={(e) => setInlineNoteCategory(e.target.value as 'health' | 'discipline')}
                    className="rounded-xl bg-white border border-[#e5d29a] px-2.5 py-1.5 text-xs font-semibold"
                  >
                    <option value="health">Health</option>
                    <option value="discipline">Discipline</option>
                  </select>
                  <input
                    type="text"
                    placeholder="Add restricted note..."
                    value={inlineNoteText}
                    onChange={(e) => setInlineNoteText(e.target.value)}
                    className="flex-1 min-w-[160px] rounded-xl bg-white border border-[#e5d29a] px-3 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!inlineNoteText.trim()) return;
                      onAddHealthNote(selectedStudent.id, inlineNoteCategory, inlineNoteText.trim());
                      setInlineNoteText('');
                    }}
                    className="rounded-full bg-[#0f1117] text-white px-4 py-1.5 text-xs font-semibold"
                  >
                    Add note
                  </button>
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {/* Students Clean List (Avatar + One-line Name + Sex + Class) */}
      {subTab === 'students' && !selectedStudent && (
        <div className="space-y-4 min-w-0">
          <div className="flex flex-col sm:flex-row gap-2.5 min-w-0">
            <input
              type="search"
              placeholder="Search student name..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full sm:flex-1 min-w-0 rounded-full border border-[#e2e5eb] px-4 py-2.5 sm:py-2 text-sm"
            />
            <select
              value={classFilter}
              onChange={(e) => setClassFilter(e.target.value)}
              className="w-full sm:w-auto rounded-full border border-[#e2e5eb] px-4 py-2.5 sm:py-2 text-sm bg-white"
            >
              <option value="all">All classes</option>
              {state.classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>

          <div className="clasra-card rounded-[26px] divide-y divide-[#eceff6] overflow-hidden">
            {filteredStudents.length === 0 ? (
              <p className="p-6 text-center text-xs text-[#8a909b]">No matching students found.</p>
            ) : (
              filteredStudents.map((st) => {
                const cls = state.classes.find((c) => c.id === st.classId);
                const stInvoices = state.invoices.filter((i) => i.studentId === st.id);
                const stPaid = stInvoices.reduce((s, i) => s + i.paidKobo, 0);
                const stBal = stInvoices.reduce((s, i) => s + i.balanceKobo, 0);
                return (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => selectStudent(st.id)}
                    className="w-full px-4 py-3.5 flex items-center gap-3.5 text-left hover:bg-[#f8f9fc] clasra-transition"
                  >
                    <div className="w-11 h-11 rounded-2xl bg-[#141517] text-white text-xs font-bold flex items-center justify-center shrink-0">
                      {st.surname[0]}{st.firstName[0]}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-[#141517] whitespace-nowrap truncate">
                          {st.surname} {st.firstName}
                        </span>
                        {state.reportCards.some((rc) => rc.studentId === st.id && rc.status === 'current') && (
                          <span className="w-2 h-2 rounded-full bg-[#1c8549] shrink-0" title="Result published" />
                        )}
                      </div>
                      <div className="text-xs text-[#666b75] mt-0.5 truncate">
                        {st.gender === 'F' ? 'Female' : 'Male'} · {cls?.name || st.classId}
                        {state.reportCards.some((rc) => rc.studentId === st.id && rc.status === 'current')
                          ? ' · Result attached'
                          : ''}
                      </div>
                    </div>
                    {stInvoices.length > 0 && (
                      <div className="hidden sm:flex flex-col items-end shrink-0 mr-1">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold whitespace-nowrap ${
                            stBal <= 0
                              ? 'bg-[var(--clasra-mint)] text-[#1c6b3a]'
                              : stPaid > 0
                                ? 'bg-[var(--clasra-butter)] text-[#6b5614]'
                                : 'bg-[#fef2f0] text-[#b83220]'
                          }`}
                        >
                          {stBal <= 0 ? 'Paid' : `Owing ${formatNaira(stBal, { showKobo: false })}`}
                        </span>
                      </div>
                    )}
                    <ChevronRight className="w-4 h-4 text-[#9aa0ab] shrink-0" />
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* Atomic CSV Bulk Import */}
      {subTab === 'import' && (
        <div className="clasra-card rounded-[26px] p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-bold text-[#141517]">Atomic CSV Student Import</h2>
              <p className="text-xs text-[#666b75] mt-0.5">
                If any row fails validation, nothing partial is saved.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleParseCsv(SAMPLE_CSV)}
                className="rounded-full border border-[#dfe3ea] px-3.5 py-1.5 text-xs font-semibold text-[#141517] hover:bg-[#f6f7f9]"
              >
                Load sample CSV
              </button>
              <label className="cursor-pointer inline-flex items-center gap-1.5 rounded-full bg-[#141517] text-white px-4 py-1.5 text-xs font-semibold">
                <Upload className="w-3.5 h-3.5" /> Upload CSV
                <input
                  type="file"
                  accept=".csv,text/csv"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const reader = new FileReader();
                    reader.onload = () => handleParseCsv(String(reader.result || ''));
                    reader.readAsText(file);
                  }}
                />
              </label>
            </div>
          </div>

          <textarea
            rows={5}
            value={csvText}
            onChange={(e) => handleParseCsv(e.target.value)}
            placeholder="Paste CSV rows with headers: admission_number,surname,first_name,gender,class,arm,track,guardian_name,guardian_phone,guardian_email"
            className="w-full rounded-2xl border border-[#dfe3ea] p-4 text-xs font-mono-num"
          />

          {importDone && (
            <div className="rounded-2xl bg-[var(--clasra-mint)] px-4 py-3 text-sm text-[#1c6b3a] flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4" /> {importDone}
            </div>
          )}

          {importPreview && (
            <div className="space-y-4">
              {importPreview.errors.length > 0 ? (
                <div className="rounded-2xl bg-[#fef2f0] p-4 space-y-2">
                  <div className="text-sm font-semibold text-[#b83220] flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4" />
                    Import blocked — {importPreview.errors.length} error(s) found. Zero rows committed.
                  </div>
                  <ul className="text-xs text-[#8f2416] space-y-1">
                    {importPreview.errors.map((err, i) => (
                      <li key={i}>
                        Row {err.rowNumber} · <span className="font-mono-num font-semibold">{err.field}</span>: {err.message}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : (
                <div className="rounded-2xl bg-[var(--clasra-mint)] p-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="text-sm font-semibold text-[#1c6b3a]">
                    All {importPreview.validRows.length} rows passed validation and are ready to commit atomically.
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onCommitImport(importPreview.validRows);
                      setImportDone(`Committed ${importPreview.validRows.length} students successfully.`);
                      setCsvText('');
                      setImportPreview(null);
                    }}
                    className="rounded-full bg-[#141517] text-white px-5 py-2 text-xs font-semibold"
                  >
                    Commit {importPreview.validRows.length} students
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Staff Directory */}
      {subTab === 'staff' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {state.staff.map((stf) => (
            <div key={stf.id} className="clasra-card rounded-[24px] p-5 flex items-start justify-between gap-3">
              <div>
                <div className="font-display text-base font-bold text-[#141517]">{stf.fullName}</div>
                <div className="text-xs text-[#666b75] mt-0.5">{stf.jobTitle} · {stf.staffCode}</div>
                <div className="text-xs text-[#8a909b] mt-2">{stf.email} · {stf.phone}</div>
              </div>
              <span className="text-xs font-semibold text-[#141517] capitalize">{stf.role.replace('_', ' ')}</span>
            </div>
          ))}
        </div>
      )}

      {/* Restricted Health & Discipline Notes (NDPA 2023) */}
      {subTab === 'restricted' && (
        <div className="clasra-card rounded-[26px] p-6 space-y-5">
          {!canViewRestricted ? (
            <div className="rounded-2xl bg-[var(--clasra-butter)] p-5 text-sm text-[#6b5614] flex items-center gap-2.5">
              <ShieldAlert className="w-5 h-5 shrink-0" />
              Health and discipline notes are restricted under NDPA 2023 to Owner, Principal, and Form Teachers.
            </div>
          ) : (
            <>
              <div className="flex flex-wrap gap-3">
                <select value={noteStudentId} onChange={(e) => setNoteStudentId(e.target.value)} className="rounded-xl border border-[#dfe3ea] px-3 py-2 text-sm bg-white">
                  {state.students.map((s) => <option key={s.id} value={s.id}>{s.surname} {s.firstName} ({s.admissionNumber})</option>)}
                </select>
                <select value={noteCategory} onChange={(e) => setNoteCategory(e.target.value as any)} className="rounded-xl border border-[#dfe3ea] px-3 py-2 text-sm bg-white">
                  <option value="health">Health note</option>
                  <option value="discipline">Discipline note</option>
                </select>
                <input
                  placeholder="Enter restricted note..."
                  value={noteText}
                  onChange={(e) => setNoteText(e.target.value)}
                  className="flex-1 min-w-[200px] rounded-xl border border-[#dfe3ea] px-3 py-2 text-sm"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!noteText.trim()) return;
                    onAddHealthNote(noteStudentId, noteCategory, noteText.trim());
                    setNoteText('');
                  }}
                  className="rounded-full bg-[#141517] text-white px-5 py-2 text-xs font-semibold"
                >
                  Save note
                </button>
              </div>
              <div className="divide-y divide-[#f0f2f5]">
                {state.healthNotes.map((n: HealthNote) => {
                  const st = state.students.find((s) => s.id === n.studentId);
                  return (
                    <div key={n.id} className="py-3">
                      <div className="text-xs font-semibold text-[#141517] capitalize">
                        {n.category} · {st ? `${st.surname} ${st.firstName}` : n.studentId}
                      </div>
                      <p className="text-sm text-[#4b515c] mt-1">{n.note}</p>
                      <div className="text-[11px] text-[#8a909b] mt-1">Recorded by {n.recordedBy}</div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};
