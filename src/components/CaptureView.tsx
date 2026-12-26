import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Layers,
  Loader2,
  Printer,
  RotateCcw,
  Send,
  Sparkles,
  Trash2,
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
  AssessmentScheme,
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

type BatchStatus = 'queued' | 'processing' | 'ready' | 'error' | 'reviewed';

interface BatchItem {
  id: string;
  pageNumber: number;
  label: string;
  sheetId: string;
  dataUrl: string;
  width: number;
  height: number;
  status: BatchStatus;
  error?: string;
  rows: ScoreSheetRow[];
  flaggedCount: number;
  detectedScoreCells?: number;
  detectedRowCount?: number;
  extractionMeta?: ScoreSheet['extractionMeta'];
  createdAt: string;
}

const OFFLINE_QUEUE_KEY = 'clasra_offline_capture_queue_v1';
const MAX_CONCURRENT_EXTRACTIONS = 3;

function cloneBlankRows(rows: ScoreSheetRow[]): ScoreSheetRow[] {
  return rows.map((r) => ({
    ...r,
    cells: r.cells.map((c) => ({
      key: c.key,
      value: null,
      confidence: 0,
      unreadable: false,
      blankOrAbsent: 'blank' as const,
      flag: undefined,
      resolved: false,
    })),
  }));
}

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
  const [newClassId, setNewClassId] = useState(state.classes[0]?.id || 'cls-ss2');

  const [uploadStatus, setUploadStatus] = useState('');
  const [extractError, setExtractError] = useState('');
  const [isExtracting, setIsExtracting] = useState(false);
  const [isPrinting, setIsPrinting] = useState(false);
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [editingRowIndex, setEditingRowIndex] = useState<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Batch capture & background processing queue state
  const [batchItems, setBatchItems] = useState<BatchItem[]>([]);
  const [selectedBatchId, setSelectedBatchId] = useState<string | null>(null);
  const [allowManualRows, setAllowManualRows] = useState(false);
  const batchItemsRef = useRef<BatchItem[]>([]);
  const runningIdsRef = useRef<Set<string>>(new Set());
  const nextPageNumberRef = useRef(1);

  const [offlineCount, setOfflineCount] = useState<number>(() => {
    try {
      return JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || '[]').length;
    } catch {
      return 0;
    }
  });

  const updateBatchItems = useCallback((updater: (prev: BatchItem[]) => BatchItem[]) => {
    setBatchItems((prev) => {
      const next = updater(prev);
      batchItemsRef.current = next;
      return next;
    });
  }, []);

  const activeSheet = useMemo(
    () => state.scoreSheets.find((s) => s.id === selectedSheetId) || state.scoreSheets[0],
    [state.scoreSheets, selectedSheetId]
  );

  const activeBatchItem = useMemo(
    () => batchItems.find((b) => b.id === selectedBatchId) || null,
    [batchItems, selectedBatchId]
  );

  // When a batch item is selected, review that single item's sheet context
  const reviewTargetSheet = useMemo(() => {
    if (activeBatchItem) {
      return state.scoreSheets.find((s) => s.id === activeBatchItem.sheetId) || activeSheet;
    }
    return activeSheet;
  }, [activeBatchItem, state.scoreSheets, activeSheet]);

  const scheme: AssessmentScheme | undefined = useMemo(
    () =>
      state.assessmentSchemes.find((sc) => sc.id === reviewTargetSheet?.assessmentSchemeId) ||
      state.assessmentSchemes[0],
    [state.assessmentSchemes, reviewTargetSheet]
  );

  // Effective rows & image shown in the side-by-side workspace
  const displayRows: ScoreSheetRow[] = activeBatchItem
    ? activeBatchItem.rows
    : allowManualRows
      ? reviewTargetSheet?.rows || []
      : [];
  const displayImageUrl = activeBatchItem
    ? activeBatchItem.dataUrl
    : allowManualRows
      ? reviewTargetSheet?.imagePreviewDataUrl
      : undefined;

  const isLocked =
    !activeBatchItem &&
    (reviewTargetSheet?.status === SheetStatus.APPROVED ||
      reviewTargetSheet?.status === SheetStatus.PUBLISHED);

  const confirmCheck = useMemo(() => {
    if (!reviewTargetSheet || !scheme) return { allowed: false, reasons: ['Select a score sheet.'] };
    const candidateSheet: ScoreSheet = activeBatchItem
      ? { ...reviewTargetSheet, rows: activeBatchItem.rows }
      : reviewTargetSheet;
    return canConfirmScoreSheet(candidateSheet, scheme);
  }, [reviewTargetSheet, scheme, activeBatchItem]);

  // Batch counts so the teacher always knows exactly how many are left to attend to
  const batchStats = useMemo(() => {
    let queuedOrProcessing = 0;
    let ready = 0;
    let failed = 0;
    let reviewed = 0;
    for (const item of batchItems) {
      if (item.status === 'queued' || item.status === 'processing') queuedOrProcessing += 1;
      else if (item.status === 'ready') ready += 1;
      else if (item.status === 'error') failed += 1;
      else if (item.status === 'reviewed') reviewed += 1;
    }
    const leftToAttend = ready + failed;
    return {
      total: batchItems.length,
      queuedOrProcessing,
      ready,
      failed,
      reviewed,
      leftToAttend,
    };
  }, [batchItems]);

  // How many rows on the currently displayed sheet still need review
  const unresolvedRowCount = useMemo(() => {
    if (!scheme) return 0;
    return displayRows.filter((row) =>
      row.cells.some((c) => {
        const comp = scheme.components.find((x) => x.key === c.key);
        const max = comp?.maxScore ?? 100;
        const invalid =
          c.value !== null && (!Number.isFinite(c.value) || c.value < 0 || c.value > max);
        return invalid || !c.resolved;
      })
    ).length;
  }, [displayRows, scheme]);

  // Keep latest state ref for async background workers
  const latestSheetsRef = useRef(state.scoreSheets);
  latestSheetsRef.current = state.scoreSheets;
  const latestSchemesRef = useRef(state.assessmentSchemes);
  latestSchemesRef.current = state.assessmentSchemes;

  // Core extraction helper used by both batch worker and manual single Extract
  const runExtractionRequest = useCallback(
    async (targetSheet: ScoreSheet, targetScheme: AssessmentScheme, dataUrl: string) => {
      const resp = await apiFetch('/api/extract/score-sheet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: dataUrl,
          mimeType: dataUrl.startsWith('data:image/png') ? 'image/png' : 'image/jpeg',
          sheetId: targetSheet.id,
          mode: targetSheet.mode,
          expectedRows: targetSheet.rows.map((r) => ({
            rowNumber: r.rowNumber,
            admissionNumber: r.admissionNumber,
            studentName: r.studentName,
            subjectCode: r.subjectId.toUpperCase(),
            subjectName: r.subjectName,
          })),
          components: targetScheme.components,
        }),
      });
      const json = await resp.json();
      if (!resp.ok) {
        throw new Error(json.error || 'Extraction failed.');
      }

      const extractedRows = Array.isArray(json.data?.rows) ? json.data.rows : [];
      if (json.data?.isScoreSheet === false || extractedRows.length === 0) {
        throw new Error(
          json.data?.rejectionReason ||
            json.error ||
            'No handwritten or printed scores were detected in this image.'
        );
      }

      // Always start from fresh blank cells so old/stale sheet values never bleed into a new scan
      const blankBase = cloneBlankRows(targetSheet.rows);
      let matchedScoreCells = 0;
      let matchedUnreadable = 0;
      let matchedRowCount = 0;

      const mergedRows: ScoreSheetRow[] = blankBase.map((row) => {
        const match = extractedRows.find((er: any) => er.rowNumber === row.rowNumber);
        if (!match) return row;
        let rowHasContent = false;
        const nextCells: ExtractedCell[] = row.cells.map((cell) => {
          const found = match.cells?.find((mc: any) => mc.key === cell.key);
          if (!found) return cell;
          const hasNum = typeof found.value === 'number' && Number.isFinite(found.value);
          const isAbsent = Boolean(found.absent);
          const isUnreadable = Boolean(found.unreadable);
          if (hasNum || isAbsent) {
            matchedScoreCells += 1;
            rowHasContent = true;
          } else if (isUnreadable) {
            matchedUnreadable += 1;
            rowHasContent = true;
          }
          return {
            key: cell.key,
            value: hasNum ? found.value : null,
            confidence: typeof found.confidence === 'number' ? found.confidence : 0.5,
            unreadable: isUnreadable,
            blankOrAbsent: isAbsent ? 'absent' : hasNum ? 'present' : 'blank',
            resolved: false,
          };
        });
        if (rowHasContent) matchedRowCount += 1;
        return { ...row, cells: nextCells };
      });

      if (matchedScoreCells === 0 && matchedUnreadable === 0) {
        throw new Error(
          'Could not match any readable scores from this photo to the selected sheet. Make sure the image clearly shows a score table or notebook page.'
        );
      }

      const flagged = validateAndFlagExtraction(mergedRows, targetScheme);
      return {
        flaggedRows: flagged.flaggedRows,
        flaggedCount: flagged.unresolvedFlagCount,
        detectedScoreCells: json.detectedScoreCells ?? matchedScoreCells,
        detectedRowCount: json.detectedRowCount ?? matchedRowCount,
        extractionMeta: {
          provider: json.provider,
          model: json.model,
          promptVersion: json.promptVersion,
          extractedAt: json.extractedAt,
          rawJson: json.rawJson,
        },
      };
    },
    []
  );

  // Drains queued items concurrently up to MAX_CONCURRENT_EXTRACTIONS
  const drainBatchQueue = useCallback(() => {
    while (runningIdsRef.current.size < MAX_CONCURRENT_EXTRACTIONS) {
      const next = batchItemsRef.current.find(
        (item) => item.status === 'queued' && !runningIdsRef.current.has(item.id)
      );
      if (!next) break;

      runningIdsRef.current.add(next.id);
      const itemId = next.id;
      const targetSheet = latestSheetsRef.current.find((s) => s.id === next.sheetId);
      const targetScheme =
        latestSchemesRef.current.find((sc) => sc.id === targetSheet?.assessmentSchemeId) ||
        latestSchemesRef.current[0];

      if (!targetSheet || !targetScheme) {
        runningIdsRef.current.delete(itemId);
        updateBatchItems((prev) =>
          prev.map((it) =>
            it.id === itemId
              ? { ...it, status: 'error', error: 'Target score sheet or scheme not found.' }
              : it
          )
        );
        continue;
      }

      updateBatchItems((prev) =>
        prev.map((it) => (it.id === itemId ? { ...it, status: 'processing', error: undefined } : it))
      );

      void runExtractionRequest(targetSheet, targetScheme, next.dataUrl)
        .then((res) => {
          updateBatchItems((prev) =>
            prev.map((it) =>
              it.id === itemId
                ? {
                    ...it,
                    status: 'ready',
                    rows: res.flaggedRows,
                    flaggedCount: res.flaggedCount,
                    detectedScoreCells: res.detectedScoreCells,
                    detectedRowCount: res.detectedRowCount,
                    extractionMeta: res.extractionMeta,
                    error: undefined,
                  }
                : it
            )
          );
          // Focus the first ready item automatically if none is currently selected
          setSelectedBatchId((curr) => {
            if (curr) {
              const currObj = batchItemsRef.current.find((x) => x.id === curr);
              if (currObj && currObj.status !== 'reviewed') return curr;
            }
            return itemId;
          });
        })
        .catch((err) => {
          const msg = err instanceof Error ? err.message : 'Extraction failed.';
          updateBatchItems((prev) =>
            prev.map((it) => (it.id === itemId ? { ...it, status: 'error', error: msg } : it))
          );
          setSelectedBatchId((curr) => curr || itemId);
        })
        .finally(() => {
          runningIdsRef.current.delete(itemId);
          // Immediately kick off the next queued item
          drainBatchQueue();
        });
    }
  }, [runExtractionRequest, updateBatchItems]);

  const enqueuePhotos = useCallback(
    (entries: Array<{ dataUrl: string; width: number; height: number; label?: string }>) => {
      if (!activeSheet || entries.length === 0) return;
      setExtractError('');

      if (!navigator.onLine) {
        try {
          const q = JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || '[]');
          for (const e of entries) {
            q.push({ sheetId: activeSheet.id, dataUrl: e.dataUrl, savedAt: new Date().toISOString() });
          }
          localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(q));
          setOfflineCount(q.length);
          setUploadStatus(
            `Saved ${entries.length} photo(s) to offline queue. Will process when connection returns.`
          );
        } catch {
          setUploadStatus('Offline capture ready.');
        }
        return;
      }

      const newItems: BatchItem[] = entries.map((entry) => {
        const pageNum = nextPageNumberRef.current++;
        return {
          id: `batch-${Date.now()}-${pageNum}-${Math.random().toString(36).slice(2, 6)}`,
          pageNumber: pageNum,
          label: entry.label || `Page #${pageNum}`,
          sheetId: activeSheet.id,
          dataUrl: entry.dataUrl,
          width: entry.width,
          height: entry.height,
          status: 'queued',
          rows: cloneBlankRows(activeSheet.rows),
          flaggedCount: activeSheet.rows.length,
          createdAt: new Date().toISOString(),
        };
      });

      updateBatchItems((prev) => [...prev, ...newItems]);
      // Select the first added item if nothing is selected yet
      setSelectedBatchId((curr) => curr || newItems[0].id);
      setEditingRowIndex(null);

      // Update sheet preview only for convenience if none attached yet
      if (!activeSheet.imagePreviewDataUrl) {
        onSaveSheet(
          {
            ...activeSheet,
            imagePreviewDataUrl: newItems[0].dataUrl,
            updatedAt: new Date().toISOString(),
          },
          `Queued ${newItems.length} score sheet photo(s) for batch processing`
        );
      }

      setUploadStatus(
        entries.length === 1
          ? `Added Page #${newItems[0].pageNumber} — processing in background. You can keep taking more photos.`
          : `Queued ${entries.length} pages — all processing together in background.`
      );

      // Kick off concurrent processing immediately
      window.setTimeout(() => drainBatchQueue(), 0);
    },
    [activeSheet, drainBatchQueue, onSaveSheet, updateBatchItems]
  );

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
    setSelectedBatchId(null);
    setEditingRowIndex(null);
    setUploadStatus(`Created ${newMode === SheetMode.STUDENT_MULTI_SUBJECT ? 'single-student' : 'class'} sheet ${token}.`);
  };

  const handlePrintPdf = async () => {
    if (!reviewTargetSheet || !scheme) return;
    setIsPrinting(true);
    try {
      const term = state.terms.find((t) => t.id === reviewTargetSheet.termId);
      const session = state.sessions.find((s) => s.isCurrent);
      const cls = state.classes.find((c) => c.id === reviewTargetSheet.classId);
      const student = state.students.find((s) => s.id === reviewTargetSheet.studentId);
      const subject = state.subjects.find((s) => s.id === reviewTargetSheet.subjectId);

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
          armName: reviewTargetSheet.armName,
          qrToken: reviewTargetSheet.qrToken,
          mode: reviewTargetSheet.mode,
          headerLabel:
            reviewTargetSheet.mode === SheetMode.STUDENT_MULTI_SUBJECT
              ? student ? `${student.surname} ${student.firstName}` : 'Student'
              : subject?.name || 'Subject',
          admissionNumber: student?.admissionNumber,
          components: scheme.components,
          rows: reviewTargetSheet.rows.map((r) => ({
            rowNumber: r.rowNumber,
            label:
              reviewTargetSheet.mode === SheetMode.STUDENT_MULTI_SUBJECT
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
      a.download = `clasra-sheet-${reviewTargetSheet.qrToken}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
      setUploadStatus('Downloaded blank printable A4 score sheet PDF.');
    } catch (err) {
      setExtractError(err instanceof Error ? err.message : 'PDF download failed.');
    } finally {
      setIsPrinting(false);
    }
  };

  const handleCameraCapture = (dataUrl: string, width: number, height: number) => {
    enqueuePhotos([{ dataUrl, width, height }]);
  };

  const handleMultiFileUpload = async (fileList: FileList) => {
    if (!activeSheet || fileList.length === 0) return;
    setExtractError('');
    const files = Array.from(fileList);
    const loaded: Array<{ dataUrl: string; width: number; height: number; label: string }> = [];

    await Promise.all(
      files.map(
        (file) =>
          new Promise<void>((resolve) => {
            const reader = new FileReader();
            reader.onload = () => {
              const dataUrl = String(reader.result || '');
              const img = new Image();
              img.onload = () => {
                loaded.push({
                  dataUrl,
                  width: img.width,
                  height: img.height,
                  label: file.name.replace(/\.[^.]+$/, '').slice(0, 22) || 'Sheet photo',
                });
                resolve();
              };
              img.onerror = () => {
                loaded.push({
                  dataUrl,
                  width: 0,
                  height: 0,
                  label: file.name.replace(/\.[^.]+$/, '').slice(0, 22) || 'Sheet photo',
                });
                resolve();
              };
              img.src = dataUrl;
            };
            reader.onerror = () => resolve();
            reader.readAsDataURL(file);
          })
      )
    );

    if (loaded.length > 0) enqueuePhotos(loaded);
  };

  const handleRetryItem = (itemId: string) => {
    updateBatchItems((prev) =>
      prev.map((it) => (it.id === itemId ? { ...it, status: 'queued', error: undefined } : it))
    );
    window.setTimeout(() => drainBatchQueue(), 0);
  };

  const handleRetryAllFailed = () => {
    updateBatchItems((prev) =>
      prev.map((it) => (it.status === 'error' ? { ...it, status: 'queued', error: undefined } : it))
    );
    window.setTimeout(() => drainBatchQueue(), 0);
  };

  const handleRemoveBatchItem = (itemId: string) => {
    if (runningIdsRef.current.has(itemId)) return;
    const remaining = batchItemsRef.current.filter((it) => it.id !== itemId);
    updateBatchItems(() => remaining);
    if (selectedBatchId === itemId) {
      const nextPending =
        remaining.find((it) => it.status === 'ready' || it.status === 'error') ||
        remaining[0] ||
        null;
      setSelectedBatchId(nextPending?.id || null);
      setEditingRowIndex(null);
    }
  };

  const handleClearReviewed = () => {
    const remaining = batchItemsRef.current.filter((it) => it.status !== 'reviewed');
    updateBatchItems(() => remaining);
    if (selectedBatchId && !remaining.some((it) => it.id === selectedBatchId)) {
      const nextPending =
        remaining.find((it) => it.status === 'ready' || it.status === 'error') ||
        remaining[0] ||
        null;
      setSelectedBatchId(nextPending?.id || null);
    }
  };

  const handleExtractCurrentSingle = async () => {
    if (activeBatchItem) {
      handleRetryItem(activeBatchItem.id);
      return;
    }
    if (!reviewTargetSheet || !scheme || !reviewTargetSheet.imagePreviewDataUrl) {
      setExtractError('Upload or capture a score sheet photo first.');
      return;
    }
    setIsExtracting(true);
    setExtractError('');
    try {
      const res = await runExtractionRequest(
        reviewTargetSheet,
        scheme,
        reviewTargetSheet.imagePreviewDataUrl
      );
      onSaveSheet(
        {
          ...reviewTargetSheet,
          rows: res.flaggedRows,
          extractionMeta: res.extractionMeta,
          updatedAt: new Date().toISOString(),
        },
        `Extracted scores (${res.flaggedCount} flags to review)`
      );
      setUploadStatus(`Extraction complete. ${res.flaggedCount} cell(s) flagged for human review.`);
    } catch (err) {
      setExtractError(err instanceof Error ? err.message : 'Extraction request failed.');
    } finally {
      setIsExtracting(false);
    }
  };

  const updateCell = (
    rowIndex: number,
    cellKey: string,
    valueStr: string,
    modeOverride?: 'absent' | 'present'
  ) => {
    if (!reviewTargetSheet || !scheme || isLocked) return;
    const applyToRows = (rows: ScoreSheetRow[]) =>
      rows.map((r, idx) => {
        if (idx !== rowIndex) return r;
        return {
          ...r,
          cells: r.cells.map((c) => {
            if (c.key !== cellKey) return c;
            const comp = scheme.components.find((x) => x.key === cellKey);
            const max = comp?.maxScore ?? 100;
            if (modeOverride === 'absent') {
              return {
                ...c,
                value: null,
                blankOrAbsent: 'absent' as const,
                unreadable: false,
                flag: undefined,
                resolved: true,
              };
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

    if (activeBatchItem) {
      updateBatchItems((prev) =>
        prev.map((it) => {
          if (it.id !== activeBatchItem.id) return it;
          const nextRows = applyToRows(it.rows);
          const flagged = nextRows.reduce(
            (sum, r) => sum + r.cells.filter((c) => !c.resolved).length,
            0
          );
          return { ...it, rows: nextRows, flaggedCount: flagged };
        })
      );
      return;
    }

    onSaveSheet(
      { ...reviewTargetSheet, rows: applyToRows(reviewTargetSheet.rows), updatedAt: new Date().toISOString() },
      'Updated score review cell'
    );
  };

  const confirmFlaggedCell = (rowIndex: number, cellKey: string) => {
    if (!reviewTargetSheet || !scheme || isLocked) return;
    const applyConfirm = (rows: ScoreSheetRow[]) =>
      rows.map((r, idx) => {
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

    if (activeBatchItem) {
      updateBatchItems((prev) =>
        prev.map((it) => {
          if (it.id !== activeBatchItem.id) return it;
          const nextRows = applyConfirm(it.rows);
          const flagged = nextRows.reduce(
            (sum, r) => sum + r.cells.filter((c) => !c.resolved).length,
            0
          );
          return { ...it, rows: nextRows, flaggedCount: flagged };
        })
      );
      return;
    }

    onSaveSheet(
      {
        ...reviewTargetSheet,
        rows: applyConfirm(reviewTargetSheet.rows),
        updatedAt: new Date().toISOString(),
      },
      `Confirmed flagged cell ${cellKey}`
    );
  };

  const jumpToNextPendingBatchItem = (excludeId?: string) => {
    const nextReady = batchItemsRef.current.find(
      (it) => it.id !== excludeId && (it.status === 'ready' || it.status === 'error')
    );
    const nextProcessing = batchItemsRef.current.find(
      (it) => it.id !== excludeId && (it.status === 'queued' || it.status === 'processing')
    );
    setSelectedBatchId(nextReady?.id || nextProcessing?.id || null);
    setEditingRowIndex(null);
  };

  const handleSubmitSheet = () => {
    if (!reviewTargetSheet || !confirmCheck.allowed) return;

    if (activeBatchItem) {
      const doneId = activeBatchItem.id;
      const doneLabel = activeBatchItem.label;
      onSaveSheet(
        {
          ...reviewTargetSheet,
          rows: activeBatchItem.rows,
          imagePreviewDataUrl: activeBatchItem.dataUrl,
          extractionMeta: activeBatchItem.extractionMeta,
          status: SheetStatus.SUBMITTED,
          submittedBy: 'Current Teacher',
          updatedAt: new Date().toISOString(),
        },
        `Confirmed batch capture ${doneLabel} into ${reviewTargetSheet.qrToken}`
      );
      updateBatchItems((prev) =>
        prev.map((it) => (it.id === doneId ? { ...it, status: 'reviewed', flaggedCount: 0 } : it))
      );
      const remainingCount = batchItemsRef.current.filter(
        (it) => it.id !== doneId && it.status !== 'reviewed'
      ).length;
      setUploadStatus(
        remainingCount > 0
          ? `${doneLabel} confirmed! ${remainingCount} sheet(s) remaining in your batch.`
          : `All batch pages confirmed and submitted for ${reviewTargetSheet.qrToken}!`
      );
      jumpToNextPendingBatchItem(doneId);
      return;
    }

    onSaveSheet(
      {
        ...reviewTargetSheet,
        status: SheetStatus.SUBMITTED,
        submittedBy: 'Current Teacher',
        updatedAt: new Date().toISOString(),
      },
      `Confirmed & submitted score sheet ${reviewTargetSheet.qrToken}`
    );
    setUploadStatus(
      `Sheet ${reviewTargetSheet.qrToken} confirmed and submitted for form teacher review.`
    );
  };

  const cameraQueueSummary =
    batchItems.length > 0
      ? `${batchStats.total} captured · ${batchStats.queuedOrProcessing} processing · ${batchStats.ready} ready to review`
      : 'Keep snapping pages — each one processes in the background while you shoot the next.';

  return (
    <div className="space-y-6 min-w-0">
      {/* Create / Select Sheet Bar — strictly contained inside card borders */}
      <div className="clasra-kpi rounded-[26px] bg-[var(--clasra-sky)] p-4 sm:p-5 flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4 overflow-hidden min-w-0">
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
                <select
                  value={newClassId}
                  onChange={(e) => setNewClassId(e.target.value)}
                  className="mt-1 block w-full sm:w-auto max-w-full rounded-xl bg-white border border-[#dbe4f2] px-3 py-2 text-sm"
                >
                  {state.classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-semibold text-[#47556e] min-w-0 w-full sm:w-auto">
                Subject
                <select
                  value={newSubjectId}
                  onChange={(e) => setNewSubjectId(e.target.value)}
                  className="mt-1 block w-full sm:w-auto max-w-full rounded-xl bg-white border border-[#dbe4f2] px-3 py-2 text-sm"
                >
                  {state.subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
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
              setSelectedBatchId(null);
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

      {/* Offline Queue Notice */}
      {offlineCount > 0 && (
        <div className="clasra-kpi rounded-2xl bg-[var(--clasra-butter)] px-4 py-3 text-xs text-[#6b5614] flex items-center gap-2">
          <WifiOff className="w-4 h-4 shrink-0" />
          {offlineCount} captured sheet photo(s) queued offline on this device.
        </div>
      )}

      {/* Batch Processing Queue Card — visible as soon as 1+ photos are captured/uploaded */}
      {batchItems.length > 0 && (
        <section className="clasra-card rounded-[26px] p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#eceff6]">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-full bg-[var(--clasra-lavender)] text-[#312266] flex items-center justify-center shrink-0">
                <Layers className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3 className="font-display text-base font-bold text-[#0f1117]">
                  Batch Processing Queue
                </h3>
                <p className="text-xs text-[#5a606d]">
                  {batchStats.leftToAttend > 0
                    ? `${batchStats.leftToAttend} sheet${batchStats.leftToAttend === 1 ? '' : 's'} left to attend to`
                    : batchStats.queuedOrProcessing > 0
                      ? `Processing ${batchStats.queuedOrProcessing} sheet(s) in the background...`
                      : 'All captured sheets have been reviewed and confirmed.'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold">
              {batchStats.queuedOrProcessing > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[var(--clasra-sky)] text-[#12335c] px-3 py-1">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  {batchStats.queuedOrProcessing} processing
                </span>
              )}
              {batchStats.ready > 0 && (
                <span className="rounded-full bg-[var(--clasra-butter)] text-[#6b480c] px-3 py-1">
                  {batchStats.ready} ready to review
                </span>
              )}
              {batchStats.failed > 0 && (
                <button
                  type="button"
                  onClick={handleRetryAllFailed}
                  className="inline-flex items-center gap-1 rounded-full bg-[#fef2f0] text-[#b83220] px-3 py-1 hover:bg-[#fce2de]"
                >
                  <RotateCcw className="w-3 h-3" />
                  Retry {batchStats.failed} failed
                </button>
              )}
              <span className="rounded-full bg-[var(--clasra-mint)] text-[#1c6b3a] px-3 py-1">
                {batchStats.reviewed}/{batchStats.total} done
              </span>
              {batchStats.reviewed > 0 && (
                <button
                  type="button"
                  onClick={handleClearReviewed}
                  className="rounded-full border border-[#d3d7e5] bg-[#f8f9fd] text-[#4b515c] px-3 py-1 hover:bg-[#eef0f8]"
                >
                  Clear done
                </button>
              )}
            </div>
          </div>

          {/* Clickable Queue Tiles — attend to ONE at a time */}
          <div className="flex items-stretch gap-2.5 overflow-x-auto pb-1">
            {batchItems.map((item) => {
              const isActive = selectedBatchId === item.id;
              const badge =
                item.status === 'processing' || item.status === 'queued'
                  ? { text: 'Processing…', cls: 'text-[#12335c]', bg: 'bg-[#edf5ff] border-[#c4dcfb]' }
                  : item.status === 'error'
                    ? { text: 'Failed', cls: 'text-[#b83220]', bg: 'bg-[#fef2f0] border-[#f0c7c2]' }
                    : item.status === 'reviewed'
                      ? { text: 'Confirmed', cls: 'text-[#1c6b3a]', bg: 'bg-[#eaf9f0] border-[#bfe8cf]' }
                      : item.flaggedCount > 0
                        ? {
                            text: `${item.flaggedCount} to check`,
                            cls: 'text-[#8c5d12]',
                            bg: 'bg-[#fff7e2] border-[#f0d998]',
                          }
                        : { text: 'Ready', cls: 'text-[#1c6b3a]', bg: 'bg-[#eaf9f0] border-[#bfe8cf]' };

              return (
                <div
                  key={item.id}
                  className={`relative rounded-2xl border p-2.5 min-w-[138px] max-w-[165px] shrink-0 clasra-transition ${
                    badge.bg
                  } ${isActive ? 'ring-2 ring-[#0f1117] shadow-sm' : 'hover:border-[#9da5ba]'}`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedBatchId(item.id);
                      setEditingRowIndex(null);
                    }}
                    className="w-full text-left flex items-center gap-2.5"
                  >
                    <img
                      src={item.dataUrl}
                      alt={item.label}
                      className="w-10 h-12 rounded-lg object-cover border border-black/10 shrink-0 bg-white"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold text-[#0f1117] truncate">
                        #{item.pageNumber} · {item.label}
                      </div>
                      <div className={`text-[10px] font-semibold mt-0.5 flex items-center gap-1 ${badge.cls}`}>
                        {(item.status === 'processing' || item.status === 'queued') && (
                          <Loader2 className="w-2.5 h-2.5 animate-spin shrink-0" />
                        )}
                        {item.status === 'reviewed' && <CheckCircle2 className="w-2.5 h-2.5 shrink-0" />}
                        <span className="truncate">{badge.text}</span>
                      </div>
                    </div>
                  </button>
                  {item.status !== 'processing' && item.status !== 'queued' && (
                    <button
                      type="button"
                      aria-label={`Remove ${item.label}`}
                      onClick={() => handleRemoveBatchItem(item.id)}
                      className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-white border border-[#d3d7e5] text-[#5a606d] hover:text-[#b83220] flex items-center justify-center shadow-xs"
                    >
                      <Trash2 className="w-2.5 h-2.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {reviewTargetSheet && scheme && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Left: Photo Upload & Background Batch Trigger */}
          <div className="xl:col-span-4 clasra-card rounded-[26px] p-5 space-y-4">
            <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#eceff6]">
              <div className="min-w-0">
                <h3 className="font-display text-base font-bold text-[#141517] truncate">
                  {activeBatchItem ? `Sheet #${activeBatchItem.pageNumber} Capture` : 'Sheet Capture'}
                </h3>
                <p className="text-xs text-[#666b75] font-mono-num truncate">
                  {reviewTargetSheet.qrToken}
                </p>
              </div>
              <span className="text-[11px] font-semibold text-[#141517] bg-[#f1f3f9] rounded-full px-2.5 py-1 capitalize shrink-0">
                {activeBatchItem ? activeBatchItem.status : reviewTargetSheet.status.replace('_', ' ')}
              </span>
            </div>

            <div className="rounded-2xl bg-[#f6f7fc] aspect-[3/4] flex flex-col items-center justify-center overflow-hidden border border-dashed border-[#c7cede] relative">
              {displayImageUrl ? (
                <>
                  <img
                    src={displayImageUrl}
                    alt="Captured handwritten score sheet"
                    className="w-full h-full object-contain"
                  />
                  {activeBatchItem &&
                    (activeBatchItem.status === 'processing' ||
                      activeBatchItem.status === 'queued') && (
                      <div className="absolute inset-x-3 bottom-3 rounded-xl bg-[#0f1117]/85 text-white px-3 py-2 text-[11px] font-semibold flex items-center gap-2">
                        <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0 text-[var(--clasra-sky-cta)]" />
                        <span>Extracting scores in background… snap more pages anytime.</span>
                      </div>
                    )}
                </>
              ) : (
                <div className="text-center p-5 space-y-2">
                  <Camera className="w-8 h-8 mx-auto text-[#8a909b]" />
                  <p className="text-xs text-[#5a606d] leading-relaxed">
                    Snap multiple notebook pages or upload several photos at once — they all process together in the background.
                  </p>
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setIsCameraOpen(true)}
                className="inline-flex items-center justify-center gap-1.5 rounded-full bg-[var(--clasra-sky-cta)] text-[#141517] px-3 py-2.5 text-xs font-bold hover:brightness-95"
              >
                <Camera className="w-3.5 h-3.5" />
                {batchItems.length > 0 ? 'Snap More' : 'Batch Camera'}
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center justify-center gap-1.5 rounded-full border border-[#cfd4e3] bg-[#f8f9fd] px-3 py-2.5 text-xs font-semibold text-[#141517] hover:bg-[#eef0f8]"
              >
                <Upload className="w-3.5 h-3.5" />
                Upload photo(s)
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={(e) => {
                  if (e.target.files && e.target.files.length > 0) {
                    void handleMultiFileUpload(e.target.files);
                  }
                  e.target.value = '';
                }}
              />
            </div>

            <button
              type="button"
              onClick={handlePrintPdf}
              disabled={isPrinting}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-full border border-[#d3d7e5] bg-white px-3 py-2 text-xs font-semibold text-[#47556e] hover:bg-[#f6f7fc]"
            >
              <Printer className="w-3.5 h-3.5" />
              {isPrinting ? 'Generating...' : 'Print blank sheet PDF (optional)'}
            </button>

            <button
              type="button"
              onClick={handleExtractCurrentSingle}
              disabled={
                isExtracting ||
                isLocked ||
                Boolean(
                  activeBatchItem &&
                    (activeBatchItem.status === 'processing' ||
                      activeBatchItem.status === 'queued')
                )
              }
              className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-[#141517] text-white py-2.5 text-xs font-semibold hover:opacity-90 disabled:opacity-50"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {isExtracting ||
              (activeBatchItem &&
                (activeBatchItem.status === 'processing' || activeBatchItem.status === 'queued'))
                ? 'Extracting...'
                : activeBatchItem?.status === 'error'
                  ? 'Retry Extraction'
                  : 'Re-extract this sheet'}
            </button>

            {!geminiConnected && (
              <p className="text-[11px] text-[#8c5d12] bg-[var(--clasra-butter)] rounded-xl px-3 py-2">
                Score extraction is not connected on this server yet. You can still capture multiple photos and enter/review scores manually one sheet at a time.
              </p>
            )}

            {uploadStatus && <p className="text-xs text-[#1c6b3a]">{uploadStatus}</p>}
            {(extractError || activeBatchItem?.error) && (
              <div className="text-xs text-[#b83220] bg-[#fef2f0] rounded-xl px-3 py-2 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{activeBatchItem?.error || extractError}</span>
              </div>
            )}
          </div>

          {/* Right: One-at-a-Time Review & Confirm Panel */}
          <div className="xl:col-span-8 clasra-card rounded-[26px] p-4 sm:p-6 space-y-4 min-w-0">
            {/* Batch Queue Review Stepper Header (when reviewing a batch) */}
            {activeBatchItem && (
              <div className="rounded-2xl bg-[#f4f2fc] border border-[#ddd4f9] px-4 py-3 flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold text-[#2d1e5e]">
                  Attending to <span className="font-bold">Page #{activeBatchItem.pageNumber}</span>{' '}
                  <span className="text-[#5a606d] font-normal">
                    · {batchStats.leftToAttend} sheet{batchStats.leftToAttend === 1 ? '' : 's'} left to attend to
                    {batchStats.queuedOrProcessing > 0
                      ? ` (+${batchStats.queuedOrProcessing} still processing)`
                      : ''}
                  </span>
                </div>
                {batchStats.leftToAttend > 1 && (
                  <button
                    type="button"
                    onClick={() => jumpToNextPendingBatchItem(activeBatchItem.id)}
                    className="inline-flex items-center gap-1 rounded-full bg-white border border-[#cfc4f4] px-3 py-1 text-[11px] font-semibold text-[#2d1e5e] hover:bg-[#ebe5fc]"
                  >
                    Next pending <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}

            {/* Empty Waiting State — Review & Confirm stays clean until a real scan arrives */}
            {!activeBatchItem && !allowManualRows ? (
              <div className="py-12 px-6 text-center space-y-4 rounded-2xl bg-[#f6f7fc] border border-dashed border-[#cfd5e4]">
                <div className="w-12 h-12 rounded-full bg-white border border-[#dfe3ee] mx-auto flex items-center justify-center shadow-xs">
                  <Sparkles className="w-5 h-5 text-[#5a606d]" />
                </div>
                <div className="space-y-1 max-w-md mx-auto">
                  <h3 className="font-display text-lg font-bold text-[#0f1117]">
                    {batchStats.reviewed > 0 && batchStats.leftToAttend === 0 && batchStats.queuedOrProcessing === 0
                      ? 'All caught up — waiting for the next scan'
                      : 'Waiting for a new scan'}
                  </h3>
                  <p className="text-xs text-[#5a606d] leading-relaxed">
                    {batchStats.reviewed > 0 && batchStats.leftToAttend === 0 && batchStats.queuedOrProcessing === 0
                      ? `You confirmed ${batchStats.reviewed} scanned sheet(s). Snap or upload another score sheet to continue.`
                      : 'Review & Confirm starts empty. Take a photo or upload score sheet images — only verified scan results will appear here.'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setIsCameraOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#0f1117] text-white px-5 py-2.5 text-xs font-semibold hover:opacity-90"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    Batch Camera
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[#cfd4e3] bg-white px-5 py-2.5 text-xs font-semibold text-[#0f1117] hover:bg-[#eef0f8]"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Upload photo(s)
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setAllowManualRows(true)}
                  className="text-[11px] font-semibold text-[#5a606d] hover:text-[#0f1117] underline underline-offset-2"
                >
                  Or open sheet to enter scores manually
                </button>
              </div>
            ) : activeBatchItem &&
              (activeBatchItem.status === 'processing' || activeBatchItem.status === 'queued') ? (
              <div className="py-14 px-6 text-center space-y-3 rounded-2xl bg-[#edf5ff] border border-[#c4dcfb]">
                <Loader2 className="w-8 h-8 mx-auto animate-spin text-[#12335c]" />
                <h3 className="font-display text-base font-bold text-[#0f1117]">
                  Reading scores from Page #{activeBatchItem.pageNumber}...
                </h3>
                <p className="text-xs text-[#3f506b] max-w-sm mx-auto">
                  Checking whether this photo contains readable handwritten or printed scores. You can keep snapping more pages while this finishes.
                </p>
              </div>
            ) : activeBatchItem && activeBatchItem.status === 'error' && !allowManualRows ? (
              <div className="py-10 px-6 text-center space-y-4 rounded-2xl bg-[#fef2f0] border border-[#f0c7c2]">
                <div className="w-12 h-12 rounded-full bg-white border border-[#f0c7c2] mx-auto flex items-center justify-center">
                  <AlertCircle className="w-6 h-6 text-[#b83220]" />
                </div>
                <div className="space-y-1.5 max-w-md mx-auto">
                  <h3 className="font-display text-lg font-bold text-[#7a1e12]">
                    This photo did not work
                  </h3>
                  <p className="text-xs text-[#9e2b1c] leading-relaxed">
                    {activeBatchItem.error ||
                      'No handwritten or printed scores could be detected in this photo. Please try a clearer picture of a score sheet.'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleRemoveBatchItem(activeBatchItem.id)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#b83220] text-white px-4 py-2 text-xs font-semibold hover:opacity-90"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Discard photo
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRetryItem(activeBatchItem.id)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[#e3b1aa] bg-white px-4 py-2 text-xs font-semibold text-[#7a1e12] hover:bg-[#fce2de]"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Retry scan
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsCameraOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[#d3d7e5] bg-white px-4 py-2 text-xs font-semibold text-[#0f1117] hover:bg-[#f6f7fc]"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    Take another photo
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setAllowManualRows(true)}
                  className="text-[11px] font-semibold text-[#7a1e12]/80 hover:text-[#7a1e12] underline underline-offset-2"
                >
                  Enter scores manually instead
                </button>
              </div>
            ) : (
              <>
                {activeBatchItem && activeBatchItem.status === 'ready' && (
                  <div className="rounded-2xl bg-[var(--clasra-mint)] px-4 py-2.5 text-xs font-semibold text-[#185a31] flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      Found {activeBatchItem.detectedScoreCells ?? 0} score(s) across{' '}
                      {activeBatchItem.detectedRowCount ?? 0} row(s) in this scan.
                    </span>
                    {activeBatchItem.flaggedCount > 0 && (
                      <span className="text-[#6b480c]">
                        {activeBatchItem.flaggedCount} cell(s) flagged to confirm
                      </span>
                    )}
                  </div>
                )}

            {editingRowIndex !== null && displayRows[editingRowIndex] ? (() => {
              const row = displayRows[editingRowIndex];
              const rowTitle =
                reviewTargetSheet.mode === SheetMode.STUDENT_MULTI_SUBJECT
                  ? row.subjectName
                  : row.studentName;
              const rowSubtitle =
                reviewTargetSheet.mode === SheetMode.STUDENT_MULTI_SUBJECT
                  ? row.admissionNumber
                  : row.subjectName;
              const total = computeRowTotal(row);
              const totalMax = scheme.components.reduce((s, c) => s + c.maxScore, 0);
              const hasPrev = editingRowIndex > 0;
              const hasNext = editingRowIndex < displayRows.length - 1;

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
                    <span className="text-xs font-mono-num text-[#666b75]">
                      Row {editingRowIndex + 1} / {displayRows.length}
                      {unresolvedRowCount > 0 ? ` · ${unresolvedRowCount} left` : ''}
                    </span>
                  </div>

                  {/* Item Full Name on one line */}
                  <div className="pb-3 border-b border-[#eceff6]">
                    <h3 className="font-display text-xl font-bold text-[#141517] whitespace-nowrap truncate">
                      {rowTitle}
                    </h3>
                    <p className="text-xs text-[#666b75] mt-0.5">{rowSubtitle}</p>
                  </div>

                  {/* CA1 / CA2 / Exam Boxes */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {scheme.components.map((comp) => {
                      const cell = row.cells.find((c) => c.key === comp.key);
                      if (!cell) return null;
                      const needsReview = !cell.resolved;
                      const isMissing = cell.value === null && cell.blankOrAbsent !== 'absent';
                      const isInvalid =
                        cell.value !== null &&
                        (!Number.isFinite(cell.value) || cell.value < 0 || cell.value > comp.maxScore);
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
                                : 'bg-[#f6f7fc] border border-[#e4e7f1]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-[#141517]">
                              {comp.label}{' '}
                              <span className="font-normal text-[#666b75]">(/{comp.maxScore})</span>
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
                              className="w-full min-w-0 rounded-xl bg-white border border-[#d3d7e5] px-3 py-2.5 text-lg font-mono-num font-bold text-[#141517] text-center"
                            />
                            {!isLocked && (
                              <button
                                type="button"
                                onClick={() => updateCell(editingRowIndex, cell.key, '', 'absent')}
                                className={`px-3 py-2.5 rounded-xl text-xs font-bold shrink-0 ${
                                  cell.blankOrAbsent === 'absent'
                                    ? 'bg-[#141517] text-white'
                                    : 'bg-white text-[#666b75] border border-[#d3d7e5]'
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
                  <div className="clasra-kpi rounded-2xl bg-[var(--clasra-sky)] px-5 py-4 flex items-center justify-between">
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
                      className="inline-flex items-center gap-1 rounded-full border border-[#d3d7e5] bg-white px-4 py-2 text-xs font-semibold text-[#141517] disabled:opacity-40"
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
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 border-b border-[#eceff6]">
                  <div>
                    <h3 className="font-display text-lg font-bold text-[#141517]">
                      Review &amp; Confirm Scores
                    </h3>
                    <p className="text-xs text-[#5a606d]">
                      {unresolvedRowCount > 0
                        ? `${unresolvedRowCount} of ${displayRows.length} row(s) still need review on this sheet.`
                        : `All ${displayRows.length} row(s) on this sheet are verified and ready.`}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={
                      !confirmCheck.allowed ||
                      isLocked ||
                      Boolean(
                        activeBatchItem &&
                          (activeBatchItem.status === 'processing' ||
                            activeBatchItem.status === 'queued')
                      )
                    }
                    onClick={handleSubmitSheet}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-full bg-[var(--clasra-sky-cta)] text-[#141517] px-5 py-2.5 sm:py-2 text-xs font-bold disabled:opacity-40 shrink-0"
                  >
                    <Send className="w-3.5 h-3.5" />
                    {activeBatchItem && batchStats.leftToAttend > 1
                      ? `Confirm & Next (${batchStats.leftToAttend - 1} left)`
                      : 'Confirm & Submit'}
                  </button>
                </div>

                {!confirmCheck.allowed && !isLocked && (
                  <div className="rounded-2xl bg-[var(--clasra-butter)] px-4 py-3 text-xs text-[#6b5614]">
                    <span className="font-semibold">
                      Submission blocked ({confirmCheck.reasons.length} issue
                      {confirmCheck.reasons.length === 1 ? '' : 's'} left).
                    </span>{' '}
                    Tap a flagged row below to fix it.
                  </div>
                )}

                {/* Clean ordered one-line list: Name + concise status/error tag */}
                <div className="rounded-2xl border border-[#e4e7f1] divide-y divide-[#eceff6] overflow-hidden bg-white">
                  {displayRows.map((row, rIdx) => {
                    const rowName =
                      reviewTargetSheet.mode === SheetMode.STUDENT_MULTI_SUBJECT
                        ? row.subjectName
                        : row.studentName;

                    const invalidCell = row.cells.find((c) => {
                      const comp = scheme.components.find((x) => x.key === c.key);
                      const max = comp?.maxScore ?? 100;
                      return (
                        c.value !== null && (!Number.isFinite(c.value) || c.value < 0 || c.value > max)
                      );
                    });
                    const unreadableCell = row.cells.find((c) => c.unreadable && !c.resolved);
                    const missingCells = row.cells.filter(
                      (c) => !c.resolved && c.value === null && c.blankOrAbsent !== 'absent'
                    );
                    const flaggedCells = row.cells.filter((c) => !c.resolved);

                    let tagText = `Total ${computeRowTotal(row)}`;
                    let tagClass = 'bg-[var(--clasra-mint)] text-[#1c6b3a]';

                    if (invalidCell) {
                      const label =
                        scheme.components.find((x) => x.key === invalidCell.key)?.label ||
                        invalidCell.key.toUpperCase();
                      tagText = `Invalid ${label}`;
                      tagClass = 'bg-[#fef2f0] text-[#b83220]';
                    } else if (unreadableCell) {
                      const label =
                        scheme.components.find((x) => x.key === unreadableCell.key)?.label ||
                        unreadableCell.key.toUpperCase();
                      tagText = `Check ${label}`;
                      tagClass = 'bg-[#fff5dc] text-[#8c5d12]';
                    } else if (missingCells.length === 1) {
                      const label =
                        scheme.components.find((x) => x.key === missingCells[0].key)?.label ||
                        missingCells[0].key.toUpperCase();
                      tagText = `Missing ${label}`;
                      tagClass = 'bg-[#fff5dc] text-[#8c5d12]';
                    } else if (missingCells.length > 1) {
                      tagText = `Missing ${missingCells.length}`;
                      tagClass = 'bg-[#fff5dc] text-[#8c5d12]';
                    } else if (flaggedCells.length === 1) {
                      const label =
                        scheme.components.find((x) => x.key === flaggedCells[0].key)?.label ||
                        flaggedCells[0].key.toUpperCase();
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
                        className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#f6f7fc] clasra-transition"
                      >
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <span className="text-xs font-mono-num text-[#7a8190] w-4 shrink-0">
                            {row.rowNumber}
                          </span>
                          <span className="text-sm font-semibold text-[#141517] whitespace-nowrap truncate">
                            {rowName}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className={`rounded-full px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap ${tagClass}`}
                          >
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
              </>
            )}
          </div>
        </div>
      )}

      <CameraCaptureModal
        isOpen={isCameraOpen}
        onClose={() => setIsCameraOpen(false)}
        onCapture={handleCameraCapture}
        onChooseFile={() => fileInputRef.current?.click()}
        keepOpenAfterCapture
        queueSummary={cameraQueueSummary}
      />
    </div>
  );
};
