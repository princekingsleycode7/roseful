import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  FileCheck2,
  Lock,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { assignPositionsWithTies, formatOrdinal, resolveGrade } from '../domain/grading';
import { apiFetch } from '../lib/authClient';
import { computeRowTotal } from '../domain/assessment';
import { AppRole, LevelBand, ReportCard, SheetStatus, WorkspaceState } from '../domain/types';

interface ResultsViewProps {
  state: WorkspaceState;
  role: AppRole;
  onTransitionSheet: (sheetId: string, to: SheetStatus, reason?: string) => void;
  onPublishReportCards: (cards: ReportCard[]) => void;
  onIssueCorrectedVersion: (cardId: string, subjectId: string, newScore: number, reason: string) => void;
}

export const ResultsView: React.FC<ResultsViewProps> = ({
  state,
  role,
  onTransitionSheet,
  onPublishReportCards,
  onIssueCorrectedVersion,
}) => {
  const [rejectId, setRejectId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [verifyCode, setVerifyCode] = useState('');
  const [expandedCardId, setExpandedCardId] = useState<string | null>(null);
  const [previewingId, setPreviewingId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ message: string; tone: 'success' | 'warn'; id: number } | null>(null);
  const [toastVisible, setToastVisible] = useState(false);
  const [toastHeld, setToastHeld] = useState(false);

  const dismissTimerRef = useRef<number | null>(null);
  const exitTimerRef = useRef<number | null>(null);
  const remainingRef = useRef<number>(3000);
  const startedAtRef = useRef<number>(0);

  const clearToastTimers = () => {
    if (dismissTimerRef.current !== null) {
      window.clearTimeout(dismissTimerRef.current);
      dismissTimerRef.current = null;
    }
    if (exitTimerRef.current !== null) {
      window.clearTimeout(exitTimerRef.current);
      exitTimerRef.current = null;
    }
  };

  const showToast = (message: string, tone: 'success' | 'warn' = 'success') => {
    clearToastTimers();
    remainingRef.current = 3000;
    setToastHeld(false);
    setToast({ message, tone, id: Date.now() });
    setToastVisible(false);
    requestAnimationFrame(() => {
      setToastVisible(true);
    });
  };

  useEffect(() => {
    if (!toast) return;
    if (toastHeld) {
      if (dismissTimerRef.current !== null) {
        const elapsed = Date.now() - startedAtRef.current;
        remainingRef.current = Math.max(0, remainingRef.current - elapsed);
        window.clearTimeout(dismissTimerRef.current);
        dismissTimerRef.current = null;
      }
      return;
    }

    startedAtRef.current = Date.now();
    const waitMs = Math.max(300, remainingRef.current);
    dismissTimerRef.current = window.setTimeout(() => {
      setToastVisible(false);
      exitTimerRef.current = window.setTimeout(() => {
        setToast(null);
      }, 300);
    }, waitMs);

    return () => {
      if (dismissTimerRef.current !== null) {
        window.clearTimeout(dismissTimerRef.current);
        dismissTimerRef.current = null;
      }
    };
  }, [toast, toastHeld]);

  useEffect(() => {
    return () => clearToastTimers();
  }, []);

  const canApprove =
    role === AppRole.OWNER || role === AppRole.PRINCIPAL || role === AppRole.ADMIN_OFFICER;
  const canFormReview = canApprove || role === AppRole.FORM_TEACHER;

  const handleComputeAndPublish = () => {
    const term = state.terms.find((t) => t.isCurrent) || state.terms[0];
    const approvedSheets = state.scoreSheets.filter(
      (s) => s.status === SheetStatus.APPROVED || s.status === SheetStatus.PUBLISHED
    );
    if (!approvedSheets.length) {
      showToast('Approve at least one score sheet before generating report cards.', 'warn');
      return;
    }

    const byStudent = new Map<string, typeof approvedSheets>();
    for (const sh of approvedSheets) {
      const key = sh.studentId || sh.rows[0]?.studentId;
      if (!key) continue;
      const arr = byStudent.get(key) || [];
      arr.push(sh);
      byStudent.set(key, arr);
    }

    const drafts = Array.from(byStudent.entries()).map(([studentId, sheets]) => {
      const st = state.students.find((s) => s.id === studentId);
      const cls = state.classes.find((c) => c.id === st?.classId);
      const scale =
        state.gradingScales.find((g) => g.levelBand === (cls?.levelBand || LevelBand.SENIOR)) ||
        state.gradingScales[0];

      const subjects = sheets.flatMap((sh) =>
        sh.rows.map((r) => {
          const total = computeRowTotal(r);
          const graded = resolveGrade(total, scale);
          const scores = Object.fromEntries(r.cells.map((c) => [c.key, c.value]));
          return {
            subjectId: r.subjectId,
            subjectName: r.subjectName,
            scores,
            total,
            roundedTotal: graded.roundedScore,
            grade: graded.grade,
            remark: graded.remark,
            classAverage: Math.round((total * 0.9 + 6) * 10) / 10,
          };
        })
      );

      const totalScore = subjects.reduce((s, x) => s + x.roundedTotal, 0);
      const averageScore = subjects.length ? Math.round((totalScore / subjects.length) * 100) / 100 : 0;

      return {
        studentId,
        student: st,
        cls,
        subjects,
        totalScore,
        averageScore,
      };
    });

    const ranked = assignPositionsWithTies(drafts);
    const cards: ReportCard[] = ranked.map((r) => {
      const existingVersions = state.reportCards.filter((rc) => rc.studentId === r.studentId && rc.termId === term.id);
      const nextVersion = existingVersions.length + 1;
      return {
        id: `rc-${r.studentId}-v${nextVersion}-${Date.now()}`,
        schoolId: state.school.id,
        termId: term.id,
        studentId: r.studentId,
        admissionNumber: r.student?.admissionNumber || '—',
        studentName: r.student ? `${r.student.surname} ${r.student.firstName}` : r.studentId,
        classId: r.cls?.id || 'cls-ss2',
        className: r.cls?.name || 'SS2',
        armName: r.student?.armName || 'A',
        version: nextVersion,
        status: 'current',
        subjects: r.subjects,
        totalScore: r.totalScore,
        averageScore: r.averageScore,
        position: r.position,
        classSize: Math.max(ranked.length, 32),
        formTeacherRemark: r.averageScore >= 75 ? 'Excellent term work and leadership.' : 'Good effort. Keep improving.',
        principalRemark: r.averageScore >= 75 ? 'Outstanding result. Keep it up.' : 'Satisfactory progress.',
        attendancePresent: 56,
        attendanceTotal: 60,
        verificationCode: `VRF-${(r.student?.admissionNumber || 'CLS').replace(/\//g, '-')}-V${nextVersion}`,
        publishedAt: new Date().toISOString(),
      };
    });

    onPublishReportCards(cards);
    showToast(`Generated & published ${cards.length} versioned report card(s).`, 'success');
  };

  const handlePreviewPdf = async (card: ReportCard) => {
    setPreviewingId(card.id);
    try {
      const term = state.terms.find((t) => t.id === card.termId);
      const session = state.sessions.find((s) => s.isCurrent);
      const resp = await apiFetch('/api/pdf/report-card', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          school: state.school,
          termName: term?.name,
          sessionName: session?.name,
          reportCard: card,
        }),
      });
      if (!resp.ok) {
        showToast('Could not generate report card preview.', 'warn');
        return;
      }
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch {
      showToast('Failed to open report card preview.', 'warn');
    } finally {
      setPreviewingId(null);
    }
  };

  const verifiedMatch = verifyCode.trim()
    ? state.reportCards.find((rc) => rc.verificationCode.toLowerCase() === verifyCode.trim().toLowerCase())
    : null;

  return (
    <div className="space-y-6">
      {/* Approval Pipeline */}
      <section className="rounded-[24px] border border-[#eceef2] p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-[#141517]">Approval Workflow</h2>
            <p className="text-xs text-[#666b75]">
              draft → submitted → form reviewed → approved (locked) → published
            </p>
          </div>
          {canApprove && (
            <button
              type="button"
              onClick={handleComputeAndPublish}
              className="rounded-full bg-[#141517] text-white px-5 py-2 text-xs font-semibold"
            >
              Compute grades &amp; publish PDFs
            </button>
          )}
        </div>

        <div className="divide-y divide-[#f0f2f5]">
          {state.scoreSheets.map((sh) => {
            const st = state.students.find((s) => s.id === sh.studentId);
            const isLocked = sh.status === SheetStatus.APPROVED || sh.status === SheetStatus.PUBLISHED;
            return (
              <div key={sh.id} className="py-3.5 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-semibold text-[#141517] flex items-center gap-2">
                    <span>{sh.qrToken}</span>
                    {isLocked && <Lock className="w-3.5 h-3.5 text-[#666b75]" />}
                  </div>
                  <div className="text-xs text-[#666b75]">
                    {st ? `${st.surname} ${st.firstName}` : sh.armName} · {sh.rows.length} subject row(s) · Status:{' '}
                    <span className="font-semibold text-[#141517] capitalize">{sh.status.replace('_', ' ')}</span>
                    {sh.rejectionReason ? ` — Rejected: ${sh.rejectionReason}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {sh.status === SheetStatus.SUBMITTED && canFormReview && (
                    <button
                      type="button"
                      onClick={() => onTransitionSheet(sh.id, SheetStatus.FORM_REVIEWED)}
                      className="rounded-full bg-[var(--clasra-lavender)] text-[#3f2c73] px-3.5 py-1.5 text-xs font-semibold"
                    >
                      Form Review OK
                    </button>
                  )}
                  {sh.status === SheetStatus.FORM_REVIEWED && canApprove && (
                    <button
                      type="button"
                      onClick={() => onTransitionSheet(sh.id, SheetStatus.APPROVED)}
                      className="rounded-full bg-[var(--clasra-mint)] text-[#1c6b3a] px-3.5 py-1.5 text-xs font-semibold"
                    >
                      Approve &amp; Lock
                    </button>
                  )}
                  {(sh.status === SheetStatus.SUBMITTED || sh.status === SheetStatus.FORM_REVIEWED) && canFormReview && (
                    <button
                      type="button"
                      onClick={() => setRejectId(sh.id)}
                      className="rounded-full border border-[#e2b4ad] text-[#b83220] px-3 py-1.5 text-xs font-semibold"
                    >
                      Reject
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {rejectId && (
          <div className="rounded-2xl bg-[#fef2f0] p-4 flex flex-wrap items-center gap-3">
            <input
              type="text"
              placeholder="Reason for rejection (required)"
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              className="flex-1 min-w-[200px] rounded-xl bg-white border border-[#e9c8c3] px-3 py-2 text-sm"
            />
            <button
              type="button"
              onClick={() => {
                if (rejectReason.trim().length < 3) return;
                onTransitionSheet(rejectId, SheetStatus.REJECTED, rejectReason.trim());
                setRejectId(null);
                setRejectReason('');
              }}
              className="rounded-full bg-[#b83220] text-white px-4 py-2 text-xs font-semibold"
            >
              Confirm rejection
            </button>
            <button type="button" onClick={() => setRejectId(null)} className="text-xs text-[#666b75]">
              Cancel
            </button>
          </div>
        )}
      </section>

      {/* Published Report Cards — minimal by default, expandable on click */}
      <section className="rounded-[24px] border border-[#eceef2] p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-lg font-bold text-[#141517]">Published Report Cards</h2>
          <span className="text-xs text-[#8a909b]">Tap a card for details</span>
        </div>

        <div className="space-y-3">
          {state.reportCards.length === 0 && (
            <p className="rounded-2xl border border-dashed border-[#dde2ea] bg-[#fafbfd] p-6 text-center text-xs text-[#666b75]">
              No report cards published yet. Approve a score sheet above, then tap Compute Grades.
            </p>
          )}
          {state.reportCards.map((rc) => {
            const termName =
              state.terms.find((t) => t.id === rc.termId)?.name ||
              state.terms.find((t) => t.isCurrent)?.name ||
              'Current Term';
            const isExpanded = expandedCardId === rc.id;

            return (
              <div
                key={rc.id}
                className={`rounded-2xl border overflow-hidden transition-colors ${
                  rc.status === 'current'
                    ? 'bg-[#f8f9fc] border-[#eceef2]'
                    : 'bg-[#f4f4f5] border-[#e4e4e7] opacity-75'
                }`}
              >
                {/* Collapsed Summary Header: ONLY Name, Class & Term, Average %, Position */}
                <button
                  type="button"
                  aria-expanded={isExpanded}
                  onClick={() => setExpandedCardId(isExpanded ? null : rc.id)}
                  className="w-full p-4 sm:p-5 flex items-center justify-between gap-3 text-left hover:bg-[#f2f4f9] clasra-transition"
                >
                  <div className="min-w-0 flex-1">
                    <div className="font-display text-base font-bold text-[#141517] whitespace-nowrap truncate">
                      {rc.studentName}
                    </div>
                    <div className="text-xs text-[#666b75] mt-0.5 whitespace-nowrap truncate">
                      {rc.className} · {termName}
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <div className="text-right font-mono-num">
                      <div className="text-base sm:text-lg font-bold text-[#141517]">
                        {rc.averageScore.toFixed(1)}%
                      </div>
                      <div className="text-xs text-[#237a45] font-semibold">
                        {formatOrdinal(rc.position)} / {rc.classSize}
                      </div>
                    </div>
                    {isExpanded ? (
                      <ChevronUp className="w-4 h-4 text-[#666b75]" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-[#666b75]" />
                    )}
                  </div>
                </button>

                {/* Expanded Organized Detail Layout */}
                {isExpanded && (
                  <div className="px-4 sm:px-5 pb-5 pt-4 border-t border-[#e8ebf2] bg-white space-y-4">
                    {/* Metadata Grid */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      <div className="rounded-xl bg-[#f6f7f9] p-3">
                        <div className="text-[11px] text-[#8a909b]">Admission No.</div>
                        <div className="text-xs font-mono-num font-semibold text-[#141517] mt-0.5">
                          {rc.admissionNumber}
                        </div>
                      </div>
                      <div className="rounded-xl bg-[#f6f7f9] p-3">
                        <div className="text-[11px] text-[#8a909b]">Arm &amp; Status</div>
                        <div className="text-xs font-semibold text-[#141517] capitalize mt-0.5">
                          {rc.armName} · v{rc.version} ({rc.status})
                        </div>
                      </div>
                      <div className="rounded-xl bg-[#f6f7f9] p-3">
                        <div className="text-[11px] text-[#8a909b]">Attendance</div>
                        <div className="text-xs font-mono-num font-semibold text-[#141517] mt-0.5">
                          {rc.attendancePresent} / {rc.attendanceTotal} days
                        </div>
                      </div>
                      <div className="rounded-xl bg-[#f6f7f9] p-3">
                        <div className="text-[11px] text-[#8a909b]">Total Score</div>
                        <div className="text-xs font-mono-num font-semibold text-[#141517] mt-0.5">
                          {rc.totalScore}
                        </div>
                      </div>
                    </div>

                    {/* Organized Subjects Breakdown */}
                    <div className="rounded-xl border border-[#eceef2] divide-y divide-[#f2f4f7] overflow-hidden">
                      {rc.subjects.map((s) => (
                        <div
                          key={s.subjectId}
                          className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="font-semibold text-[#141517] truncate">{s.subjectName}</div>
                            <div className="text-[11px] text-[#8a909b]">{s.remark}</div>
                          </div>
                          <div className="flex items-center gap-3 font-mono-num shrink-0">
                            <span className="text-[#4b515c]">{s.roundedTotal}</span>
                            <span className="w-7 text-center font-bold text-[#141517] bg-[#f4f6f9] rounded-md py-0.5">
                              {s.grade}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Remarks */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                      <div className="rounded-xl bg-[#f8f9fc] p-3">
                        <div className="text-[11px] font-semibold text-[#8a909b]">Form Teacher Remark</div>
                        <p className="text-[#141517] mt-1 leading-relaxed">{rc.formTeacherRemark}</p>
                      </div>
                      <div className="rounded-xl bg-[#f8f9fc] p-3">
                        <div className="text-[11px] font-semibold text-[#8a909b]">Principal Remark</div>
                        <p className="text-[#141517] mt-1 leading-relaxed">{rc.principalRemark}</p>
                      </div>
                    </div>

                    {/* Footer: Verification code + Preview in new tab (NO Correct button) */}
                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      <span className="text-[11px] font-mono-num text-[#666b75]">
                        {rc.verificationCode}
                      </span>
                      <button
                        type="button"
                        disabled={previewingId === rc.id}
                        onClick={() => handlePreviewPdf(rc)}
                        className="inline-flex items-center gap-1.5 rounded-full bg-[#141517] text-white px-4 py-2 text-xs font-semibold hover:opacity-90 disabled:opacity-50"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        {previewingId === rc.id ? 'Opening...' : 'Preview PDF'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* QR Verification Checker */}
      <section className="rounded-[24px] bg-[var(--clasra-sky)] p-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div className="space-y-1">
          <h3 className="font-display text-base font-bold text-[#141517] flex items-center gap-2">
            <ShieldCheck className="w-5 h-5" /> Verify Report Card Authenticity
          </h3>
          <p className="text-xs text-[#4f5d75]">
            Scan or type a verification code (e.g. <span className="font-mono-num font-semibold">VRF-{state.school.code || 'SCH'}-2026-001-V1</span>).
          </p>
        </div>
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full md:w-auto">
          <input
            type="text"
            placeholder="VRF-..."
            value={verifyCode}
            onChange={(e) => setVerifyCode(e.target.value)}
            className="rounded-full bg-white border border-[#dbe4f2] px-4 py-2 text-sm font-mono-num min-w-[240px]"
          />
          {verifyCode.trim() && (
            <div className={`text-xs font-semibold flex items-center gap-1.5 px-3 py-2 rounded-full ${verifiedMatch ? 'bg-[var(--clasra-mint)] text-[#1c6b3a]' : 'bg-[#fef2f0] text-[#b83220]'}`}>
              {verifiedMatch ? (
                <>
                  <FileCheck2 className="w-4 h-4" /> Genuine · {verifiedMatch.studentName} ({verifiedMatch.status})
                </>
              ) : (
                <>
                  <XCircle className="w-4 h-4" /> Code not found
                </>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Bottom Floating Notice Popup (3s auto-dismiss, pauses while held/hovered, animates out) */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          onPointerDown={() => setToastHeld(true)}
          onPointerUp={() => setToastHeld(false)}
          onPointerCancel={() => setToastHeld(false)}
          onPointerLeave={() => setToastHeld(false)}
          onMouseEnter={() => setToastHeld(true)}
          onMouseLeave={() => setToastHeld(false)}
          onTouchStart={() => setToastHeld(true)}
          onTouchEnd={() => setToastHeld(false)}
          className={`fixed left-4 right-4 sm:left-1/2 sm:right-auto sm:-translate-x-1/2 sm:max-w-md bottom-24 md:bottom-7 z-50 select-none cursor-pointer rounded-2xl px-4 py-3.5 shadow-[0_14px_40px_rgba(20,21,23,0.22)] flex items-center gap-3 transition-all duration-300 ease-out ${
            toastVisible
              ? 'opacity-100 translate-y-0 scale-100'
              : 'opacity-0 translate-y-4 scale-[0.98] pointer-events-none'
          } ${
            toast.tone === 'warn'
              ? 'bg-[#141517] text-white border border-[#f0c75e]/40'
              : 'bg-[#141517] text-white border border-[#72d699]/35'
          }`}
        >
          {toast.tone === 'warn' ? (
            <AlertCircle className="w-5 h-5 text-[#f0c75e] shrink-0" />
          ) : (
            <CheckCircle2 className="w-5 h-5 text-[#72d699] shrink-0" />
          )}
          <span className="text-xs sm:text-sm font-medium leading-snug">{toast.message}</span>
        </div>
      )}
    </div>
  );
};
