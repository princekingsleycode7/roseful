import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Printer,
  Send,
  Sparkles,
  Upload,
  WifiOff,
} from 'lucide-react';
import { CameraCaptureModal } from './CameraCaptureModal';
import { apiFetch } from '../lib/authClient';
import {
  canConfirmScoreSheet,
  computeRowTotal,
  validateAndFlagExtraction,
} from '../domain/assessment';
import {
  ExtractedCell,
  ScoreSheet,
  ScoreSheetRow,
  SheetMode,
  SheetStatus,
  WorkspaceState,
} from '../domain/types';

interface CaptureViewProps {
  state: WorkspaceState;
  initialSheetId?: string;
  geminiConnected: boolean;
  onSaveSheet: (sheet: ScoreSheet, summary: string) => void;
  onCreateSheet: (sheet: ScoreSheet) => void;
}

const OFFLINE_QUEUE_KEY = 'clasra_offline_capture_queue_v1';

export const CaptureView: React.FC<CaptureViewProps> = ({
  state,
  initialSheetId,
  geminiConnected,
  onSaveSheet,
  onCreateSheet,
}) => {
  const [selectedSheetId, setSelectedSheetId] = useState(
    initialSheetId || state.scoreSheets[0]?.id || ''
  );
  const [newMode, setNewMode] = useState<SheetMode>(SheetMode.STUDENT_MULTI_SUBJECT);
  const [newStudentId, setNewStudentId] = useState(state.students[0]?.id || '');
  const [newSubjectId, setNewSubjectId] = useState(state.subjects[0]?.id || '');
  const [newClassId, setNewClassId] = useState('cls-ss2');

  const [uploadStatus, setUploadStatus] = useState('');
  const [extractError, setExtractError] = useState('');
  const [isExtracting, setIsExtracting] = useState(false);
  const [isPrinting, setIsPrinting] = useState(false);
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [editingRowIndex, setEditingRowIndex] = useState<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [offlineCount, setOfflineCount] = useState<number>(() => {
    try {
      return JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || '[]').length;
    } catch {
      return 0;
    }
  });

  const activeSheet = useMemo(
    () => state.scoreSheets.find((s) => s.id === selectedSheetId) || state.scoreSheets[0],
    [state.scoreSheets, selectedSheetId]
  );

  const scheme = useMemo(
    () =>
      state.assessmentSchemes.find((sc) => sc.id === activeSheet?.assessmentSchemeId) ||
      state.assessmentSchemes[0],
    [state.assessmentSchemes, activeSheet]
  );

  const isLocked =
    activeSheet?.status === SheetStatus.APPROVED ||
    activeSheet?.status === SheetStatus.PUBLISHED;

  const confirmCheck = useMemo(() => {
    if (!activeSheet || !scheme) return { allowed: false, reasons: ['Select a score sheet.'] };
    return canConfirmScoreSheet(activeSheet, scheme);
  }, [activeSheet, scheme]);

  const handleGenerateNewSheet = () => {
    const term = state.terms.find((t) => t.isCurrent) || state.terms[0];
    const token = `${state.school.code}-T${term?.termNumber || 1}-${Date.now().toString(36).toUpperCase().slice(-5)}`;
    const defaultScheme = state.assessmentSchemes[0];
    if (!defaultScheme) {
      setUploadStatus('Add an assessment scheme in Setup first.');
      return;
    }

    let rows: ScoreSheetRow[] = [];
    let studentId: string | undefined;
    let subjectId: string | undefined;
    let classId = newClassId || state.classes[0]?.id || '';
    let armName = state.classes.find((c) => c.id === classId)?.arms[0] || 'A';

    if (newMode === SheetMode.STUDENT_MULTI_SUBJECT) {
      const student = state.students.find((s) => s.id === newStudentId) || state.students[0];
      if (!student) {
        setUploadStatus('Add at least one student in People before creating a score sheet.');
        return;
      }
      studentId = student.id;
      classId = student.classId;
      armName = student.armName;
      rows = student.subjectIds.map((subId, idx) => {
        const sub = state.subjects.find((x) => x.id === subId);
        return {
          rowNumber: idx + 1,
          studentId: student.id,
          admissionNumber: student.admissionNumber,
          studentName: `${student.surname} ${student.firstName}`,
          subjectId: subId,
          subjectName: sub?.name || subId,
          cells: defaultScheme.components.map((c) => ({
            key: c.key,
            value: null,
            confidence: 1,
            unreadable: false,
            blankOrAbsent: 'blank',
            resolved: false,
          })),
        };
      });
    } else {
      const sub = state.subjects.find((s) => s.id === newSubjectId) || state.subjects[0];
      if (!sub || state.students.length === 0) {
        setUploadStatus('Add classes, subjects, and students first in Setup and People.');
        return;
      }
      subjectId = sub.id;
      const classStudents = state.students.filter((s) => s.classId === classId);
      rows = (classStudents.length ? classStudents : state.students.slice(0, 4)).map((st, idx) => ({
        rowNumber: idx + 1,
        studentId: st.id,
        admissionNumber: st.admissionNumber,
        studentName: `${st.surname} ${st.firstName}`,
        subjectId: sub.id,
        subjectName: sub.name,
        cells: defaultScheme.components.map((c) => ({
          key: c.key,
          value: null,
          confidence: 1,
          unreadable: false,
          blankOrAbsent: 'blank',
          resolved: false,
        })),
      }));
    }

    const created: ScoreSheet = {
      id: `sheet-${Date.now()}`,
      schoolId: state.school.id,
      termId: term?.id || 'term-1',
      mode: newMode,
      classId,
      armName,
      studentId,
      subjectId,
      assessmentSchemeId: defaultScheme.id,
      status: SheetStatus.DRAFT,
      qrToken: token,
      version: 1,
      rows,
      updatedAt: new Date().toISOString(),
    };
    onCreateSheet(created);
    setSelectedSheetId(created.id);
    setUploadStatus(`Created ${newMode === SheetMode.STUDENT_MULTI_SUBJECT ? 'single-student' : 'class'} sheet ${token}.`);
  };

  const handlePrintPdf = async () => {
    if (!activeSheet || !scheme) return;
    setIsPrinting(true);
    try {
      const term = state.terms.find((t) => t.id === activeSheet.termId);
      const session = state.sessions.find((s) => s.isCurrent);
      const cls = state.classes.find((c) => c.id === activeSheet.classId);
      const student = state.students.find((s) => s.id === activeSheet.studentId);
      const subject = state.subjects.find((s) => s.id === activeSheet.subjectId);

      const resp = await apiFetch('/api/pdf/score-sheet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          schoolName: state.school.name,
          schoolAddress: state.school.address,
          primaryColor: state.school.primaryColor,
          termName: term?.name,
          sessionName: session?.name,
          className: cls?.name,
          armName: activeSheet.armName,
          qrToken: activeSheet.qrToken,
          mode: activeSheet.mode,
          headerLabel:
            activeSheet.mode === SheetMode.STUDENT_MULTI_SUBJECT
              ? student ? `${student.surname} ${student.firstName}` : 'Student'
              : subject?.name || 'Subject',
          admissionNumber: student?.admissionNumber,
          components: scheme.components,
          rows: activeSheet.rows.map((r) => ({
            rowNumber: r.rowNumber,
            label:
              activeSheet.mode === SheetMode.STUDENT_MULTI_SUBJECT
                ? r.subjectName
                : `${r.studentName} (${r.admissionNumber})`,
          })),
        }),
      });
      if (!resp.ok) throw new Error('Could not generate printable PDF.');
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `clasra-sheet-${activeSheet.qrToken}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
      setUploadStatus('Downloaded blank printable A4 score sheet PDF.');
    } catch (err) {
      setExtractError(err instanceof Error ? err.message : 'PDF download failed.');
    } finally {
      setIsPrinting(false);
    }
  };

  const attachCapturedDataUrl = (dataUrl: string, width: number, height: number) => {
    if (!activeSheet) return;
    setExtractError('');
    const qualityNote =
      width < 600 || height < 600
        ? `Photo attached (${width}×${height}px) — resolution is low; ensure handwriting is sharp and well-lit.`
        : `Photo ready (${width}×${height}px). Click Extract to read scores.`;

    if (!navigator.onLine) {
      try {
        const q = JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || '[]');
        q.push({ sheetId: activeSheet.id, dataUrl, savedAt: new Date().toISOString() });
        localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(q));
        setOfflineCount(q.length);
        setUploadStatus('Saved to offline capture queue. Will upload when connection returns.');
      } catch {
        setUploadStatus('Offline capture ready.');
      }
      return;
    }

    onSaveSheet(
      { ...activeSheet, imagePreviewDataUrl: dataUrl, updatedAt: new Date().toISOString() },
      `Attached score sheet photo to ${activeSheet.qrToken}`
    );
    setUploadStatus(qualityNote);
  };

  const handleImageUpload = (file: File) => {
    if (!activeSheet) return;
    setExtractError('');
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const img = new Image();
      img.onload = () => attachCapturedDataUrl(dataUrl, img.width, img.height);
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  };

  const handleExtractGemini = async () => {
    if (!activeSheet || !scheme || !activeSheet.imagePreviewDataUrl) {
      setExtractError('Upload or capture a score sheet photo first.');
      return;
    }
    setIsExtracting(true);
    setExtractError('');
    try {
      const resp = await apiFetch('/api/extract/score-sheet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: activeSheet.imagePreviewDataUrl,
          mimeType: activeSheet.imagePreviewDataUrl.startsWith('data:image/png') ? 'image/png' : 'image/jpeg',
          sheetId: activeSheet.id,
          mode: activeSheet.mode,
          expectedRows: activeSheet.rows.map((r) => ({
            rowNumber: r.rowNumber,
            admissionNumber: r.admissionNumber,
            studentName: r.studentName,
            subjectCode: r.subjectId.toUpperCase(),
            subjectName: r.subjectName,
          })),
          components: scheme.components,
        }),
      });
      const json = await resp.json();
      if (!resp.ok) {
        setExtractError(json.error || 'Extraction failed.');
        return;
      }

      const extractedRows = json.data?.rows || [];
      const mergedRows: ScoreSheetRow[] = activeSheet.rows.map((row) => {
        const match = extractedRows.find((er: any) => er.rowNumber === row.rowNumber);
        if (!match) return row;
        const nextCells: ExtractedCell[] = row.cells.map((cell) => {
          const found = match.cells?.find((mc: any) => mc.key === cell.key);
          if (!found) return cell;
          return {
            key: cell.key,
            value: typeof found.value === 'number' ? found.value : null,
            confidence: typeof found.confidence === 'number' ? found.confidence : 0.5,
            unreadable: Boolean(found.unreadable),
            blankOrAbsent: found.absent ? 'absent' : found.value === null ? 'blank' : 'present',
            resolved: false,
          };
        });
        return { ...row, cells: nextCells };
      });

      const flagged = validateAndFlagExtraction(mergedRows, scheme);
      onSaveSheet(
        {
          ...activeSheet,
          rows: flagged.flaggedRows,
          extractionMeta: {
            provider: json.provider,
            model: json.model,
            promptVersion: json.promptVersion,
            extractedAt: json.extractedAt,
            rawJson: json.rawJson,
          },
          updatedAt: new Date().toISOString(),
        },
        `Extracted scores (${flagged.unresolvedFlagCount} flags to review)`
      );
      setUploadStatus(`Extraction complete. ${flagged.unresolvedFlagCount} cell(s) flagged for human review.`);
    } catch (err) {
      setExtractError(err instanceof Error ? err.message : 'Extraction request failed.');
    } finally {
      setIsExtracting(false);
    }
  };

  const updateCell = (rowIndex: number, cellKey: string, valueStr: string, modeOverride?: 'absent' | 'present') => {
    if (!activeSheet || !scheme || isLocked) return;
    const nextRows = activeSheet.rows.map((r, idx) => {
      if (idx !== rowIndex) return r;
      return {
        ...r,
        cells: r.cells.map((c) => {
          if (c.key !== cellKey) return c;
          const comp = scheme.components.find((x) => x.key === cellKey);
          const max = comp?.maxScore ?? 100;
          if (modeOverride === 'absent') {
            return { ...c, value: null, blankOrAbsent: 'absent' as const, unreadable: false, flag: undefined, resolved: true };
          }
          const num = valueStr === '' ? null : Number(valueStr);
          const outOfRange = num !== null && (!Number.isFinite(num) || num < 0 || num > max);
          return {
            ...c,
            value: num,
            blankOrAbsent: num === null ? ('blank' as const) : ('present' as const),
            unreadable: false,
            flag: outOfRange ? `Out of range (max ${max})` : undefined,
            resolved: num !== null && !outOfRange,
          };
        }),
      };
    });
    onSaveSheet({ ...activeSheet, rows: nextRows, updatedAt: new Date().toISOString() }, 'Updated score review cell');
  };

  const confirmFlaggedCell = (rowIndex: number, cellKey: string) => {
    if (!activeSheet || !scheme || isLocked) return;
    const nextRows = activeSheet.rows.map((r, idx) => {
      if (idx !== rowIndex) return r;
      return {
        ...r,
        cells: r.cells.map((c) => {
          if (c.key !== cellKey) return c;
          const comp = scheme.components.find((x) => x.key === cellKey);
          const max = comp?.maxScore ?? 100;
          if (c.value === null && c.blankOrAbsent !== 'absent') return c;
          if (c.value !== null && (c.value < 0 || c.value > max)) return c;
          return { ...c, resolved: true, flag: undefined, unreadable: false };
        }),
      };
    });
    onSaveSheet({ ...activeSheet, rows: nextRows, updatedAt: new Date().toISOString() }, `Confirmed flagged cell ${cellKey}`);
  };

  const handleSubmitSheet = () => {
    if (!activeSheet || !confirmCheck.allowed) return;
    onSaveSheet(
      {
        ...activeSheet,
        status: SheetStatus.SUBMITTED,
        submittedBy: 'Current Teacher',
        updatedAt: new Date().toISOString(),
      },
      `Confirmed & submitted score sheet ${activeSheet.qrToken}`
    );
    setUploadStatus(`Sheet ${activeSheet.qrToken} confirmed and submitted for form teacher review.`);
  };

  return (
    <div className="space-y-6 min-w-0">
      {/* Create / Select Sheet Bar — strictly contained inside card borders */}
      <div className="rounded-[24px] bg-[var(--clasra-sky)] p-4 sm:p-5 flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4 overflow-hidden min-w-0">
        <div className="grid grid-cols-1 sm:flex sm:flex-wrap sm:items-end gap-3 min-w-0 flex-1">
          <label className="text-xs font-semibold text-[#47556e] min-w-0 w-full sm:w-auto">
            Active sheet format
            <select
              value={newMode}
              onChange={(e) => setNewMode(e.target.value as SheetMode)}
              className="mt-1 block w-full sm:w-auto max-w-full rounded-xl bg-white border border-[#dbe4f2] px-3 py-2 text-sm text-[#141517] truncate"
            >
              <option value={SheetMode.STUDENT_MULTI_SUBJECT}>Single Student · All Subjects</option>
              <option value={SheetMode.CLASS_SUBJECT}>Class · Single Subject</option>
            </select>
          </label>
          {newMode === SheetMode.STUDENT_MULTI_SUBJECT ? (
            <label className="text-xs font-semibold text-[#47556e] min-w-0 w-full sm:w-auto">
              Student
              <select
                value={newStudentId}
                onChange={(e) => setNewStudentId(e.target.value)}
                className="mt-1 block w-full sm:w-auto max-w-full rounded-xl bg-white border border-[#dbe4f2] px-3 py-2 text-sm text-[#141517] truncate"
              >
                {state.students.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.surname} {st.firstName} ({st.admissionNumber})
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <>
              <label className="text-xs font-semibold text-[#47556e] min-w-0 w-full sm:w-auto">
                Class
                <select value={newClassId} onChange={(e) => setNewClassId(e.target.value)} className="mt-1 block w-full sm:w-auto max-w-full rounded-xl bg-white border border-[#dbe4f2] px-3 py-2 text-sm">
                  {state.classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </label>
              <label className="text-xs font-semibold text-[#47556e] min-w-0 w-full sm:w-auto">
                Subject
                <select value={newSubjectId} onChange={(e) => setNewSubjectId(e.target.value)} className="mt-1 block w-full sm:w-auto max-w-full rounded-xl bg-white border border-[#dbe4f2] px-3 py-2 text-sm">
                  {state.subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </label>
            </>
          )}
          <button
            type="button"
            onClick={handleGenerateNewSheet}
            className="w-full sm:w-auto rounded-full bg-[#141517] text-white px-5 py-2.5 text-xs font-semibold hover:opacity-90 clasra-transition shrink-0"
          >
            New Sheet
          </button>
        </div>

        <label className="text-xs font-semibold text-[#47556e] min-w-0 w-full lg:w-[270px] shrink-0">
          Open existing
          <select
            value={activeSheet?.id || ''}
            onChange={(e) => {
              setSelectedSheetId(e.target.value);
              setEditingRowIndex(null);
            }}
            className="mt-1 block w-full max-w-full rounded-xl bg-white border border-[#dbe4f2] px-3 py-2 text-sm text-[#141517] truncate"
          >
            {state.scoreSheets.map((sh) => {
              const st = state.students.find((s) => s.id === sh.studentId);
              return (
                <option key={sh.id} value={sh.id}>
                  {sh.qrToken} · {st ? `${st.surname} ${st.firstName}` : sh.armName} ({sh.status.replace('_', ' ')})
                </option>
              );
            })}
          </select>
        </label>
      </div>

      {offlineCount > 0 && (
        <div className="rounded-2xl bg-[var(--clasra-butter)] px-4 py-3 text-xs text-[#6b5614] flex items-center gap-2">
          <WifiOff className="w-4 h-4" />
          {offlineCount} captured sheet photo(s) queued offline on this device.
        </div>
      )}

      {activeSheet && scheme && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Left: Photo Upload & Gemini Vision Trigger */}
          <div className="xl:col-span-4 rounded-[24px] border border-[#eceef2] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-bold text-[#141517]">Sheet Capture</h3>
                <p className="text-xs text-[#666b75] font-mono-num">{activeSheet.qrToken}</p>
              </div>
              <span className="text-xs font-semibold text-[#141517] capitalize">
                {activeSheet.status.replace('_', ' ')}
              </span>
            </div>

            <div className="rounded-2xl bg-[#f6f7f9] aspect-[3/4] flex flex-col items-center justify-center overflow-hidden border border-dashed border-[#cfd5df] relative">
              {activeSheet.imagePreviewDataUrl ? (
                <img
                  src={activeSheet.imagePreviewDataUrl}
                  alt="Captured handwritten score sheet"
                  className="w-full h-full object-contain"
                />
              ) : (
                <div className="text-center p-5 space-y-2">
                  <Camera className="w-8 h-8 mx-auto text-[#8a909b]" />
                  <p className="text-xs text-[#666b75] leading-relaxed">
                    Take a photo of a handwritten notebook page, plain score table, or printed sheet — no QR code required.
                  </p>
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setIsCameraOpen(true)}
                className="inline-flex items-center justify-center gap-1.5 rounded-full bg-[var(--clasra-sky-cta)] text-[#141517] px-3 py-2 text-xs font-bold hover:brightness-95"
              >
                <Camera className="w-3.5 h-3.5" />
                Take Photo
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center justify-center gap-1.5 rounded-full border border-[#dfe3ea] px-3 py-2 text-xs font-semibold text-[#141517] hover:bg-[#f6f7f9]"
              >
                <Upload className="w-3.5 h-3.5" />
                Upload photo
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleImageUpload(f);
                  e.target.value = '';
                }}
              />
            </div>

            <button
              type="button"
              onClick={handlePrintPdf}
              disabled={isPrinting}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-full border border-[#dfe3ea] px-3 py-2 text-xs font-semibold text-[#47556e] hover:bg-[#f6f7f9]"
            >
              <Printer className="w-3.5 h-3.5" />
              {isPrinting ? 'Generating...' : 'Print blank sheet PDF (optional)'}
            </button>

            <button
              type="button"
              onClick={handleExtractGemini}
              disabled={isExtracting || isLocked}
              className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-[#141517] text-white py-2.5 text-xs font-semibold hover:opacity-90 disabled:opacity-50"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {isExtracting ? 'Extracting...' : 'Extract'}
            </button>

            {!geminiConnected && (
              <p className="text-[11px] text-[#8c5d12] bg-[var(--clasra-butter)] rounded-xl px-3 py-2">
                Score extraction is not connected on this server yet. You can still print PDFs, upload photos, and review or enter scores manually.
              </p>
            )}

            {uploadStatus && <p className="text-xs text-[#1c6b3a]">{uploadStatus}</p>}
            {extractError && (
              <div className="text-xs text-[#b83220] bg-[#fef2f0] rounded-xl px-3 py-2 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{extractError}</span>
              </div>
            )}
          </div>

          {/* Right: Mobile-app style nested Review & Correction panel */}
          <div className="xl:col-span-8 rounded-[24px] border border-[#eceef2] p-4 sm:p-6 space-y-4 min-w-0">
            {editingRowIndex !== null && activeSheet.rows[editingRowIndex] ? (() => {
              const row = activeSheet.rows[editingRowIndex];
              const rowTitle =
                activeSheet.mode === SheetMode.STUDENT_MULTI_SUBJECT
                  ? row.subjectName
                  : row.studentName;
              const rowSubtitle =
                activeSheet.mode === SheetMode.STUDENT_MULTI_SUBJECT
                  ? row.admissionNumber
                  : row.subjectName;
              const total = computeRowTotal(row);
              const totalMax = scheme.components.reduce((s, c) => s + c.maxScore, 0);
              const hasPrev = editingRowIndex > 0;
              const hasNext = editingRowIndex < activeSheet.rows.length - 1;

              return (
                <div className="space-y-5">
                  {/* Nested Page Header */}
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingRowIndex(null)}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#4b515c] hover:text-[#141517]"
                    >
                      <ChevronLeft className="w-4 h-4" />
                      Back to list
                    </button>
                    <span className="text-xs font-mono-num text-[#8a909b]">
                      {editingRowIndex + 1} / {activeSheet.rows.length}
                    </span>
                  </div>

                  {/* Item Full Name on one line */}
                  <div className="pb-3 border-b border-[#f0f2f5]">
                    <h3 className="font-display text-xl font-bold text-[#141517] whitespace-nowrap truncate">
                      {rowTitle}
                    </h3>
                    <p className="text-xs text-[#8a909b] mt-0.5">{rowSubtitle}</p>
                  </div>

                  {/* CA1 / CA2 / Exam Boxes */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {scheme.components.map((comp) => {
                      const cell = row.cells.find((c) => c.key === comp.key);
                      if (!cell) return null;
                      const needsReview = !cell.resolved;
                      const isMissing = cell.value === null && cell.blankOrAbsent !== 'absent';
                      const isInvalid =
                        cell.value !== null && (!Number.isFinite(cell.value) || cell.value < 0 || cell.value > comp.maxScore);
                      const cellTag = isInvalid
                        ? `Max ${comp.maxScore}`
                        : cell.unreadable
                          ? 'Unreadable'
                          : isMissing
                            ? 'Missing'
                            : needsReview
                              ? cell.flag || 'Check value'
                              : 'Confirmed';

                      return (
                        <div
                          key={comp.key}
                          className={`rounded-2xl p-4 space-y-3 ${
                            isInvalid
                              ? 'bg-[#fef2f0] ring-1 ring-[#e89d92]'
                              : needsReview
                                ? 'bg-[#fff7e2] ring-1 ring-[#e2b64c]'
                                : 'bg-[#f6f7f9]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-[#141517]">
                              {comp.label} <span className="font-normal text-[#666b75]">(/{comp.maxScore})</span>
                            </span>
                            <span
                              className={`text-[11px] font-semibold ${
                                isInvalid
                                  ? 'text-[#b83220]'
                                  : needsReview
                                    ? 'text-[#8c5d12]'
                                    : 'text-[#1c8549]'
                              }`}
                            >
                              {cellTag}
                            </span>
                          </div>

                          <div className="flex items-center gap-2">
                            <input
                              type="number"
                              inputMode="decimal"
                              disabled={isLocked}
                              placeholder={cell.blankOrAbsent === 'absent' ? 'ABS' : '—'}
                              value={cell.blankOrAbsent === 'absent' ? '' : (cell.value ?? '')}
                              onChange={(e) => updateCell(editingRowIndex, cell.key, e.target.value)}
                              className="w-full min-w-0 rounded-xl bg-white border border-[#dfe3ea] px-3 py-2.5 text-lg font-mono-num font-bold text-[#141517] text-center"
                            />
                            {!isLocked && (
                              <button
                                type="button"
                                onClick={() => updateCell(editingRowIndex, cell.key, '', 'absent')}
                                className={`px-3 py-2.5 rounded-xl text-xs font-bold shrink-0 ${
                                  cell.blankOrAbsent === 'absent'
                                    ? 'bg-[#141517] text-white'
                                    : 'bg-white text-[#666b75] border border-[#dfe3ea]'
                                }`}
                              >
                                ABS
                              </button>
                            )}
                          </div>

                          {needsReview && !isLocked && (
                            <button
                              type="button"
                              onClick={() => confirmFlaggedCell(editingRowIndex, cell.key)}
                              className="w-full inline-flex items-center justify-center gap-1.5 rounded-full bg-[#141517] text-white py-2 text-xs font-semibold"
                            >
                              <Check className="w-3.5 h-3.5" /> Confirm {comp.label}
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* Live Calculated Total Box */}
                  <div className="rounded-2xl bg-[var(--clasra-sky)] px-5 py-4 flex items-center justify-between">
                    <span className="text-sm font-semibold text-[#3b475c]">Calculated Total</span>
                    <span className="font-display text-2xl font-bold font-mono-num text-[#141517]">
                      {total} <span className="text-sm font-normal text-[#566276]">/ {totalMax}</span>
                    </span>
                  </div>

                  {/* Step Navigation Footer */}
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <button
                      type="button"
                      disabled={!hasPrev}
                      onClick={() => setEditingRowIndex((i) => (i !== null && i > 0 ? i - 1 : i))}
                      className="inline-flex items-center gap-1 rounded-full border border-[#dfe3ea] px-4 py-2 text-xs font-semibold text-[#141517] disabled:opacity-40"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" /> Previous
                    </button>
                    {hasNext ? (
                      <button
                        type="button"
                        onClick={() => setEditingRowIndex((i) => (i !== null ? i + 1 : i))}
                        className="inline-flex items-center gap-1 rounded-full bg-[#141517] text-white px-5 py-2 text-xs font-semibold"
                      >
                        Next <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setEditingRowIndex(null)}
                        className="inline-flex items-center gap-1 rounded-full bg-[var(--clasra-sky-cta)] text-[#141517] px-5 py-2 text-xs font-bold"
                      >
                        Done
                      </button>
                    )}
                  </div>
                </div>
              );
            })() : (
              <>
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div>
                    <h3 className="font-display text-lg font-bold text-[#141517]">
                      Review &amp; Confirm Scores
                    </h3>
                    <p className="text-xs text-[#666b75]">
                      Tap any row to enter or correct CA1, CA2, and Exam scores.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={!confirmCheck.allowed || isLocked}
                    onClick={handleSubmitSheet}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-full bg-[var(--clasra-sky-cta)] text-[#141517] px-5 py-2.5 sm:py-2 text-xs font-bold disabled:opacity-40 shrink-0"
                  >
                    <Send className="w-3.5 h-3.5" />
                    Confirm &amp; Submit
                  </button>
                </div>

                {!confirmCheck.allowed && !isLocked && (
                  <div className="rounded-2xl bg-[var(--clasra-butter)] px-4 py-3 text-xs text-[#6b5614]">
                    <span className="font-semibold">
                      Submission blocked ({confirmCheck.reasons.length} issue{confirmCheck.reasons.length === 1 ? '' : 's'} left).
                    </span>{' '}
                    Tap a flagged row below to fix it.
                  </div>
                )}

                {/* Clean ordered one-line list: Name + concise status/error tag */}
                <div className="rounded-2xl border border-[#eceef2] divide-y divide-[#f2f4f7] overflow-hidden">
                  {activeSheet.rows.map((row, rIdx) => {
                    const rowName =
                      activeSheet.mode === SheetMode.STUDENT_MULTI_SUBJECT
                        ? row.subjectName
                        : row.studentName;

                    const invalidCell = row.cells.find((c) => {
                      const comp = scheme.components.find((x) => x.key === c.key);
                      const max = comp?.maxScore ?? 100;
                      return c.value !== null && (!Number.isFinite(c.value) || c.value < 0 || c.value > max);
                    });
                    const unreadableCell = row.cells.find((c) => c.unreadable && !c.resolved);
                    const missingCells = row.cells.filter(
                      (c) => !c.resolved && c.value === null && c.blankOrAbsent !== 'absent'
                    );
                    const flaggedCells = row.cells.filter((c) => !c.resolved);

                    let tagText = `Total ${computeRowTotal(row)}`;
                    let tagClass = 'bg-[var(--clasra-mint)] text-[#1c6b3a]';

                    if (invalidCell) {
                      const label = scheme.components.find((x) => x.key === invalidCell.key)?.label || invalidCell.key.toUpperCase();
                      tagText = `Invalid ${label}`;
                      tagClass = 'bg-[#fef2f0] text-[#b83220]';
                    } else if (unreadableCell) {
                      const label = scheme.components.find((x) => x.key === unreadableCell.key)?.label || unreadableCell.key.toUpperCase();
                      tagText = `Check ${label}`;
                      tagClass = 'bg-[#fff5dc] text-[#8c5d12]';
                    } else if (missingCells.length === 1) {
                      const label = scheme.components.find((x) => x.key === missingCells[0].key)?.label || missingCells[0].key.toUpperCase();
                      tagText = `Missing ${label}`;
                      tagClass = 'bg-[#fff5dc] text-[#8c5d12]';
                    } else if (missingCells.length > 1) {
                      tagText = `Missing ${missingCells.length}`;
                      tagClass = 'bg-[#fff5dc] text-[#8c5d12]';
                    } else if (flaggedCells.length === 1) {
                      const label = scheme.components.find((x) => x.key === flaggedCells[0].key)?.label || flaggedCells[0].key.toUpperCase();
                      tagText = `Check ${label}`;
                      tagClass = 'bg-[#fff5dc] text-[#8c5d12]';
                    } else if (flaggedCells.length > 1) {
                      tagText = `${flaggedCells.length} to check`;
                      tagClass = 'bg-[#fff5dc] text-[#8c5d12]';
                    }

                    return (
                      <button
                        key={`${row.studentId}-${row.subjectId}`}
                        type="button"
                        onClick={() => setEditingRowIndex(rIdx)}
                        className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#f8f9fc] clasra-transition"
                      >
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <span className="text-xs font-mono-num text-[#9aa0ab] w-4 shrink-0">
                            {row.rowNumber}
                          </span>
                          <span className="text-sm font-semibold text-[#141517] whitespace-nowrap truncate">
                            {rowName}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap ${tagClass}`}>
                            {tagText}
                          </span>
                          <ChevronRight className="w-4 h-4 text-[#9aa0ab]" />
                        </div>
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      <CameraCaptureModal
        isOpen={isCameraOpen}
        onClose={() => setIsCameraOpen(false)}
        onCapture={attachCapturedDataUrl}
        onChooseFile={() => fileInputRef.current?.click()}
      />
    </div>
  );
};
