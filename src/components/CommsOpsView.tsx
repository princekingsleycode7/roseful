import React, { useMemo, useState } from 'react';
import {
  CalendarDays,
  CheckCircle2,
  GripVertical,
  Mail,
  Megaphone,
  MessageSquare,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { buildDedupeKey, isDaytimeInLagos, renderTemplate, shouldSendFeeReminder } from '../domain/comms';
import { formatNaira } from '../domain/money';
import {
  AttendanceRecord,
  ExamTimetableSlot,
  NotificationChannel,
  NotificationOutboxItem,
  TimetableSlot,
  WorkspaceState,
} from '../domain/types';
import { ProviderStatusMap } from './SetupView';
import { apiFetch } from '../lib/authClient';

interface CommsOpsViewProps {
  state: WorkspaceState;
  mode: 'comms' | 'ops';
  providers: ProviderStatusMap;
  onQueueOutbox: (item: NotificationOutboxItem) => void;
  onUpdateOutboxStatus: (id: string, status: NotificationOutboxItem['status'], lastError?: string) => void;
  onMarkAttendance: (studentId: string, status: AttendanceRecord['status']) => void;
  onUpdateTimetable: (slots: TimetableSlot[]) => void;
  onUpdateExamTimetable: (slots: ExamTimetableSlot[]) => void;
}

type TimetableKind = 'class' | 'exam';
type ClassDay = TimetableSlot['day'];
type ExamSession = ExamTimetableSlot['session'];

const CLASS_DAYS: ClassDay[] = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
const CLASS_PERIODS: Array<{ period: number; timeRange: string }> = [
  { period: 1, timeRange: '08:00-08:45' },
  { period: 2, timeRange: '08:45-09:30' },
  { period: 3, timeRange: '10:00-10:45' },
  { period: 4, timeRange: '10:45-11:30' },
  { period: 5, timeRange: '11:30-12:15' },
  { period: 6, timeRange: '12:45-13:30' },
];

const EXAM_DAYS = ['Day 1', 'Day 2', 'Day 3', 'Day 4', 'Day 5'];
const EXAM_SESSIONS: Array<{ session: ExamSession; timeRange: string }> = [
  { session: 'Morning', timeRange: '08:30-10:30' },
  { session: 'Midday', timeRange: '11:00-13:00' },
  { session: 'Afternoon', timeRange: '14:00-16:00' },
];

const CHANNEL_LABELS: Record<NotificationChannel, string> = {
  [NotificationChannel.WHATSAPP]: 'WhatsApp',
  [NotificationChannel.SMS]: 'SMS',
  [NotificationChannel.EMAIL]: 'Email',
};

interface ChatMsg {
  role: 'assistant' | 'user';
  text: string;
}

const ANNOUNCEMENT_PRESETS = [
  {
    id: 'holiday',
    label: 'Public Holiday / No School',
    subject: 'No School Notice — Public Holiday',
    body: 'Dear Parents, please be informed that school will be closed on {{date}} for a public holiday. Normal classes resume on the next school day.',
  },
  {
    id: 'midterm',
    label: 'Mid-Term Break',
    subject: 'Mid-Term Break Notice',
    body: 'Dear Parents, our mid-term break begins on {{date}}. Students are expected to rest well and revise their notes ahead of resumption.',
  },
  {
    id: 'pta',
    label: 'PTA Meeting',
    subject: 'PTA General Meeting Invitation',
    body: 'Dear Parents, you are warmly invited to our PTA general meeting holding on {{date}} at the school hall. Your attendance is deeply appreciated.',
  },
  {
    id: 'resumption',
    label: 'Resumption Notice',
    subject: 'School Resumption Reminder',
    body: 'Dear Parents, this is a friendly reminder that classes resume on {{date}} at 7:45 AM prompt. Please ensure students arrive in complete uniform.',
  },
  {
    id: 'custom',
    label: 'Custom Notice',
    subject: 'School Announcement',
    body: 'Dear Parents, please take note of the following important update from the school management: ',
  },
];

function slotColorClass(name: string): string {
  const palette = [
    'bg-[var(--clasra-sky)] text-[#12335c]',
    'bg-[var(--clasra-lavender)] text-[#312266]',
    'bg-[var(--clasra-mint)] text-[#174d2c]',
    'bg-[var(--clasra-butter)] text-[#6b480c]',
    'bg-[#ffd9f5] text-[#661951]',
  ];
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash + name.charCodeAt(i) * (i + 3)) % palette.length;
  return palette[Math.abs(hash) % palette.length];
}

export const CommsOpsView: React.FC<CommsOpsViewProps> = ({
  state,
  mode,
  providers,
  onQueueOutbox,
  onUpdateOutboxStatus,
  onMarkAttendance,
  onUpdateTimetable,
  onUpdateExamTimetable,
}) => {
  const [notice, setNotice] = useState('');
  const [selectedChannel, setSelectedChannel] = useState<NotificationChannel>(NotificationChannel.WHATSAPP);
  const [sendingId, setSendingId] = useState<string | null>(null);

  // Ops / Timetable state
  const defaultClassId = useMemo(() => {
    return state.classes.find((c) => c.id === 'cls-ss2')?.id || state.classes[0]?.id || '';
  }, [state.classes]);
  const [selectedClassId, setSelectedClassId] = useState<string>(defaultClassId);
  const activeClassId = state.classes.some((c) => c.id === selectedClassId) ? selectedClassId : defaultClassId;
  const activeClass = state.classes.find((c) => c.id === activeClassId);

  const [timetableKind, setTimetableKind] = useState<TimetableKind>('class');
  const [selectedSubject, setSelectedSubject] = useState<string | null>(null);
  const [dragPayload, setDragPayload] = useState<{
    subjectName: string;
    fromKey?: string;
  } | null>(null);
  const [chatInput, setChatInput] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [chatHistory, setChatHistory] = useState<ChatMsg[]>([
    {
      role: 'assistant',
      text: 'Tell me how you want this class or exam timetable arranged—for example, "Put Mathematics in the mornings and spread heavy sciences across different days." You can also drag and drop subjects directly onto any slot.',
    },
  ]);

  // Announcement Composer state (comms mode)
  const [presetId, setPresetId] = useState('holiday');
  const [announcementChannel, setAnnouncementChannel] = useState<NotificationChannel>(NotificationChannel.WHATSAPP);
  const [announcementAudience, setAnnouncementAudience] = useState<'all' | 'class' | 'student'>('all');
  const [announcementClassId, setAnnouncementClassId] = useState<string>(defaultClassId);
  const [announcementStudentId, setAnnouncementStudentId] = useState<string>(state.students[0]?.id || '');
  const [announcementDate, setAnnouncementDate] = useState('2026-12-25');
  const [announcementSubject, setAnnouncementSubject] = useState(ANNOUNCEMENT_PRESETS[0].subject);
  const [announcementBody, setAnnouncementBody] = useState(
    ANNOUNCEMENT_PRESETS[0].body.replace('{{date}}', '2026-12-25')
  );
  const [announcementFeedback, setAnnouncementFeedback] = useState('');

  // Subjects collected for the selected class
  const classSubjects = useMemo(() => {
    if (!activeClass) return state.subjects;
    const matched = state.subjects.filter(
      (s) => s.levelBand === 'both' || s.levelBand === activeClass.levelBand
    );
    return matched.length > 0 ? matched : state.subjects;
  }, [activeClass, state.subjects]);

  // Active class timetable slots & exam slots
  const classSlots = useMemo(
    () => state.timetable.filter((s) => !s.classId || s.classId === activeClassId),
    [state.timetable, activeClassId]
  );
  const examSlots = useMemo(
    () => (state.examTimetable || []).filter((s) => !s.classId || s.classId === activeClassId),
    [state.examTimetable, activeClassId]
  );

  const saveClassSlotsForActive = (nextForClass: TimetableSlot[]) => {
    const others = state.timetable.filter((s) => s.classId && s.classId !== activeClassId);
    onUpdateTimetable([...others, ...nextForClass]);
  };

  const saveExamSlotsForActive = (nextForClass: ExamTimetableSlot[]) => {
    const allExams = state.examTimetable || [];
    const others = allExams.filter((s) => s.classId && s.classId !== activeClassId);
    onUpdateExamTimetable([...others, ...nextForClass]);
  };

  const placeClassSlot = (day: ClassDay, period: number, subjectName: string, fromKey?: string) => {
    if (!activeClassId || !subjectName) return;
    const periodInfo = CLASS_PERIODS.find((p) => p.period === period)!;
    let next = [...classSlots];
    const targetIdx = next.findIndex((s) => s.day === day && s.period === period);
    const existingTargetSubject = targetIdx >= 0 ? next[targetIdx].subjectName : undefined;

    if (fromKey) {
      const [fromDay, fromPeriodStr] = fromKey.split('|');
      const fromPeriod = Number(fromPeriodStr);
      if (fromDay === day && fromPeriod === period) return;
      const fromIdx = next.findIndex((s) => s.day === fromDay && s.period === fromPeriod);
      if (fromIdx >= 0) {
        if (existingTargetSubject) {
          // Swap
          next[fromIdx] = { ...next[fromIdx], subjectName: existingTargetSubject };
        } else {
          next.splice(fromIdx, 1);
        }
      }
    }

    const updatedIdx = next.findIndex((s) => s.day === day && s.period === period);
    const newSlot: TimetableSlot = {
      id: `tt-${activeClassId}-${day}-${period}`,
      classId: activeClassId,
      day,
      period,
      timeRange: periodInfo.timeRange,
      subjectName,
      teacherName: activeClass ? `${activeClass.name} Teacher` : 'Staff',
    };
    if (updatedIdx >= 0) {
      next[updatedIdx] = { ...next[updatedIdx], subjectName, timeRange: periodInfo.timeRange };
    } else {
      next.push(newSlot);
    }
    saveClassSlotsForActive(next);
  };

  const removeClassSlot = (day: ClassDay, period: number) => {
    saveClassSlotsForActive(classSlots.filter((s) => !(s.day === day && s.period === period)));
  };

  const placeExamSlot = (dayLabel: string, session: ExamSession, subjectName: string, fromKey?: string) => {
    if (!activeClassId || !subjectName) return;
    const sessionInfo = EXAM_SESSIONS.find((s) => s.session === session)!;
    let next = [...examSlots];
    const targetIdx = next.findIndex((s) => s.dayLabel === dayLabel && s.session === session);
    const existingTargetSubject = targetIdx >= 0 ? next[targetIdx].subjectName : undefined;

    if (fromKey) {
      const [fromDay, fromSession] = fromKey.split('|');
      if (fromDay === dayLabel && fromSession === session) return;
      const fromIdx = next.findIndex((s) => s.dayLabel === fromDay && s.session === fromSession);
      if (fromIdx >= 0) {
        if (existingTargetSubject) {
          next[fromIdx] = { ...next[fromIdx], subjectName: existingTargetSubject };
        } else {
          next.splice(fromIdx, 1);
        }
      }
    }

    const updatedIdx = next.findIndex((s) => s.dayLabel === dayLabel && s.session === session);
    const newSlot: ExamTimetableSlot = {
      id: `ex-${activeClassId}-${dayLabel.replace(/\s+/g, '')}-${session}`,
      classId: activeClassId,
      dayLabel,
      session,
      timeRange: sessionInfo.timeRange,
      subjectName,
      room: activeClass ? `${activeClass.name} Hall` : 'Main Hall',
    };
    if (updatedIdx >= 0) {
      next[updatedIdx] = { ...next[updatedIdx], subjectName, timeRange: sessionInfo.timeRange };
    } else {
      next.push(newSlot);
    }
    saveExamSlotsForActive(next);
  };

  const removeExamSlot = (dayLabel: string, session: ExamSession) => {
    saveExamSlotsForActive(examSlots.filter((s) => !(s.dayLabel === dayLabel && s.session === session)));
  };

  const handleAskAi = async (customInstruction?: string) => {
    const prompt = (customInstruction ?? chatInput).trim();
    if (!prompt || !activeClassId) return;
    if (classSubjects.length === 0) {
      setChatHistory((prev) => [
        ...prev,
        { role: 'user', text: prompt },
        { role: 'assistant', text: 'Please add subjects for this class in School Setup first so I can schedule them.' },
      ]);
      setChatInput('');
      return;
    }

    setChatHistory((prev) => [...prev, { role: 'user', text: prompt }]);
    setChatInput('');
    setAiBusy(true);

    try {
      const resp = await apiFetch('/api/timetable/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: timetableKind,
          className: activeClass?.name || 'Class',
          subjects: classSubjects.map((s) => s.name),
          instruction: prompt,
          currentSlots: timetableKind === 'class' ? classSlots : examSlots,
        }),
      });
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        setChatHistory((prev) => [
          ...prev,
          {
            role: 'assistant',
            text: json.error || 'Could not generate the timetable right now. Drag and drop still works anytime.',
          },
        ]);
        return;
      }

      if (timetableKind === 'class' && Array.isArray(json.slots)) {
        const mapped: TimetableSlot[] = json.slots
          .filter((s: any) => CLASS_DAYS.includes(s.day) && Number(s.period) >= 1 && Number(s.period) <= 6 && s.subjectName)
          .map((s: any) => {
            const periodNum = Number(s.period);
            const fallbackTime = CLASS_PERIODS.find((p) => p.period === periodNum)?.timeRange || '08:00-08:45';
            return {
              id: `tt-${activeClassId}-${s.day}-${periodNum}`,
              classId: activeClassId,
              day: s.day as ClassDay,
              period: periodNum,
              timeRange: String(s.timeRange || fallbackTime),
              subjectName: String(s.subjectName),
              teacherName: activeClass ? `${activeClass.name} Teacher` : 'Staff',
            };
          });
        if (mapped.length > 0) saveClassSlotsForActive(mapped);
      } else if (timetableKind === 'exam' && Array.isArray(json.slots)) {
        const mapped: ExamTimetableSlot[] = json.slots
          .filter((s: any) => s.dayLabel && ['Morning', 'Midday', 'Afternoon'].includes(s.session) && s.subjectName)
          .map((s: any) => {
            const fallbackTime = EXAM_SESSIONS.find((p) => p.session === s.session)?.timeRange || '08:30-10:30';
            return {
              id: `ex-${activeClassId}-${String(s.dayLabel).replace(/\s+/g, '')}-${s.session}`,
              classId: activeClassId,
              dayLabel: String(s.dayLabel),
              session: s.session as ExamSession,
              timeRange: String(s.timeRange || fallbackTime),
              subjectName: String(s.subjectName),
              room: String(s.room || (activeClass ? `${activeClass.name} Hall` : 'Main Hall')),
            };
          });
        if (mapped.length > 0) saveExamSlotsForActive(mapped);
      }

      setChatHistory((prev) => [
        ...prev,
        { role: 'assistant', text: json.reply || 'Timetable updated on the grid.' },
      ]);
    } catch {
      setChatHistory((prev) => [
        ...prev,
        { role: 'assistant', text: 'Network error contacting the timetable assistant. You can still drag and drop subjects.' },
      ]);
    } finally {
      setAiBusy(false);
    }
  };

  // Queue fee reminders
  const handleQueueFeeReminders = () => {
    const nowIso = new Date().toISOString();
    const tpl = state.templates.find((t) => t.eventType === 'fee_reminder');
    let queued = 0;
    let skipped = 0;

    for (const inv of state.invoices) {
      const st = state.students.find((s) => s.id === inv.studentId);
      const guardian = state.guardians.find((g) => g.id === st?.guardianId);
      if (!guardian) continue;

      const dedupeKey = buildDedupeKey('fee_reminder', inv.id, `manual-${nowIso.slice(0, 10)}`);
      const check = shouldSendFeeReminder({
        invoice: inv,
        guardian,
        channel: selectedChannel,
        dedupeKey,
        existingOutbox: state.outbox,
        nowIso,
        requireDaytime: false,
      });
      if (!check.send) {
        skipped++;
        continue;
      }

      const body = renderTemplate(tpl?.body || 'Balance due: {{balance}}', {
        guardian: guardian.fullName,
        student: inv.studentName,
        balance: formatNaira(inv.balanceKobo),
        term: state.terms.find((t) => t.isCurrent)?.name || 'First Term',
        dueDate: inv.dueDate,
      });

      onQueueOutbox({
        id: `out-${Date.now()}-${queued}`,
        schoolId: state.school.id,
        dedupeKey,
        eventType: 'fee_reminder',
        studentId: inv.studentId,
        guardianId: guardian.id,
        recipient: selectedChannel === NotificationChannel.EMAIL ? guardian.email : guardian.phone,
        channel: selectedChannel,
        fallbackChannels: [NotificationChannel.SMS, NotificationChannel.EMAIL],
        subject: 'School Fees Reminder',
        body,
        status: 'pending',
        scheduledFor: nowIso,
        attempts: 0,
        createdAt: nowIso,
      });
      queued++;
    }
    setNotice(`Queued ${queued} reminder(s). Skipped ${skipped} (paid, duplicate, or no channel consent).`);
  };

  // Queue general school announcement / holiday notice
  const handleSelectPreset = (id: string) => {
    setPresetId(id);
    const preset = ANNOUNCEMENT_PRESETS.find((p) => p.id === id);
    if (!preset) return;
    setAnnouncementSubject(preset.subject);
    setAnnouncementBody(preset.body.replace('{{date}}', announcementDate || 'the announced date'));
  };

  const handleQueueAnnouncement = (e: React.FormEvent) => {
    e.preventDefault();
    const subject = announcementSubject.trim();
    const body = announcementBody.trim();
    if (!subject || !body) {
      setAnnouncementFeedback('Add both a subject and a message before queueing.');
      return;
    }

    const nowIso = new Date().toISOString();
    const targetStudents =
      announcementAudience === 'all'
        ? state.students
        : announcementAudience === 'class'
          ? state.students.filter((s) => s.classId === announcementClassId)
          : state.students.filter((s) => s.id === announcementStudentId);

    const seenGuardians = new Set<string>();
    let queued = 0;
    let skipped = 0;

    for (const st of targetStudents) {
      const guardian = state.guardians.find((g) => g.id === st.guardianId);
      if (!guardian || seenGuardians.has(guardian.id)) continue;
      seenGuardians.add(guardian.id);

      const dedupeKey = buildDedupeKey(
        'announcement',
        `${presetId}-${announcementDate || nowIso.slice(0, 10)}`,
        guardian.id
      );
      if (state.outbox.some((o) => o.dedupeKey === dedupeKey)) {
        skipped++;
        continue;
      }

      const recipient =
        announcementChannel === NotificationChannel.EMAIL ? guardian.email : guardian.phone;
      if (!recipient) {
        skipped++;
        continue;
      }

      onQueueOutbox({
        id: `out-ann-${Date.now()}-${queued}-${Math.random().toString(36).slice(2, 5)}`,
        schoolId: state.school.id,
        dedupeKey,
        eventType: 'announcement',
        studentId: st.id,
        guardianId: guardian.id,
        recipient,
        channel: announcementChannel,
        fallbackChannels: [NotificationChannel.SMS, NotificationChannel.EMAIL],
        subject,
        body,
        status: 'pending',
        scheduledFor: nowIso,
        attempts: 0,
        createdAt: nowIso,
      });
      queued++;
    }

    setAnnouncementFeedback(
      queued > 0
        ? `Queued "${subject}" for ${queued} parent(s)${skipped ? ` (${skipped} skipped as duplicate/missing contact)` : ''}.`
        : skipped > 0
          ? `All ${skipped} matching parent(s) already have this notice queued today.`
          : 'No matching guardians found for the selected audience.'
    );
  };

  const handleDispatch = async (item: NotificationOutboxItem) => {
    setSendingId(item.id);
    setNotice('');
    try {
      const resp = await apiFetch('/api/notifications/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channel: item.channel,
          recipient: item.recipient,
          subject: item.subject,
          body: item.body,
          dedupeKey: item.dedupeKey,
        }),
      });
      const json = await resp.json();
      if (!resp.ok) {
        const status = json.code === 'NOT_CONNECTED' ? 'not_connected' : 'failed';
        onUpdateOutboxStatus(item.id, status, json.error || 'Dispatch failed');
        setNotice(json.error || 'Messaging channel is currently in standby.');
        return;
      }
      onUpdateOutboxStatus(item.id, 'sent');
      setNotice(`Sent via ${CHANNEL_LABELS[item.channel]} to ${item.recipient}.`);
    } catch (err) {
      onUpdateOutboxStatus(item.id, 'failed', err instanceof Error ? err.message : 'Network error');
    } finally {
      setSendingId(null);
    }
  };

  // --- OPS MODE: AI + Drag-and-Drop Class & Exam Timetable Studio + Attendance ---
  if (mode === 'ops') {
    const today = '2026-12-18';
    const classStudents = activeClassId
      ? state.students.filter((s) => s.classId === activeClassId)
      : state.students;
    const displayStudents = classStudents.length > 0 ? classStudents : state.students;
    const presentCount = displayStudents.filter(
      (st) => (state.attendance.find((a) => a.studentId === st.id && a.date === today)?.status || 'present') === 'present'
    ).length;

    const quickPrompts =
      timetableKind === 'class'
        ? [
            'Fill a balanced weekly timetable with Maths in mornings',
            'Keep Friday Period 6 free for assembly',
            'Avoid repeating the same subject twice in a row',
          ]
        : [
            'Spread core exams evenly across Day 1 to Day 5',
            'Schedule heavy sciences in Morning sessions only',
            'Keep Afternoon sessions lighter or free',
          ];

    return (
      <div className="space-y-6">
        {/* Class & Exam Timetable Studio */}
        <section className="rounded-[26px] border border-[var(--clasra-line)] bg-white p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <CalendarDays className="w-5 h-5 text-[#0f1117]" />
                <h2 className="font-display text-lg font-bold text-[#0f1117]">
                  Timetable Builder
                </h2>
              </div>
              <p className="text-xs text-[#5a606d] mt-0.5">
                Pick a class to load its subjects, chat with the AI planner, or drag subjects onto the grid.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Select class for timetable"
                value={activeClassId}
                onChange={(e) => setSelectedClassId(e.target.value)}
                className="rounded-full border border-[#dfe3ea] bg-white px-3.5 py-2 text-xs font-semibold text-[#0f1117]"
              >
                {state.classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>

              <div className="inline-flex rounded-full bg-[#f4f3fa] p-1">
                {(['class', 'exam'] as TimetableKind[]).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => {
                      setTimetableKind(k);
                      setSelectedSubject(null);
                    }}
                    className={`rounded-full px-3.5 py-1.5 text-xs font-semibold clasra-transition ${
                      timetableKind === k
                        ? 'bg-[#0f1117] text-white'
                        : 'text-[#5a606d] hover:text-[#0f1117]'
                    }`}
                  >
                    {k === 'class' ? 'Class Timetable' : 'Exam Timetable'}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() =>
                  timetableKind === 'class'
                    ? saveClassSlotsForActive([])
                    : saveExamSlotsForActive([])
                }
                className="inline-flex items-center gap-1 rounded-full border border-[#dfe3ea] px-3 py-2 text-xs font-semibold text-[#5a606d] hover:text-[#b83220] hover:border-[#f0c7c2]"
              >
                <Trash2 className="w-3.5 h-3.5" /> Clear
              </button>
            </div>
          </div>

          {/* Collected Subjects Tray (Draggable + Tap-to-Select) */}
          <div className="rounded-[20px] bg-[#f8f7fc] p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-[#0f1117]">
                Subjects for {activeClass?.name || 'Class'} ({classSubjects.length})
              </div>
              <div className="text-[11px] text-[#5a606d]">
                {selectedSubject
                  ? `Tap any slot below to place "${selectedSubject}"`
                  : 'Drag a subject into a slot — or tap one on mobile'}
              </div>
            </div>
            {classSubjects.length === 0 ? (
              <p className="text-xs text-[#666b75]">
                No subjects added yet. Go to Setup → Subjects &amp; Tracks to add subjects.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {classSubjects.map((sub) => {
                  const isSelected = selectedSubject === sub.name;
                  return (
                    <button
                      key={sub.id}
                      type="button"
                      draggable
                      onDragStart={(e) => {
                        setDragPayload({ subjectName: sub.name });
                        e.dataTransfer.setData('text/plain', JSON.stringify({ subjectName: sub.name }));
                      }}
                      onDragEnd={() => setDragPayload(null)}
                      onClick={() =>
                        setSelectedSubject((prev) => (prev === sub.name ? null : sub.name))
                      }
                      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold cursor-grab active:cursor-grabbing clasra-transition ${
                        isSelected
                          ? 'bg-[#0f1117] text-white ring-2 ring-[var(--clasra-periwinkle)]'
                          : `${slotColorClass(sub.name)} hover:brightness-95`
                      }`}
                    >
                      <GripVertical className="w-3 h-3 opacity-60" />
                      <span>{sub.name}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
            {/* Timetable Grid */}
            <div className="xl:col-span-8 overflow-x-auto rounded-[22px] border border-[var(--clasra-line)]">
              {timetableKind === 'class' ? (
                <table className="w-full min-w-[640px] border-collapse text-left">
                  <thead>
                    <tr className="bg-[#f8f7fc] text-[11px] font-bold text-[#5a606d]">
                      <th className="p-2.5 border-b border-r border-[var(--clasra-line)] w-24">Period</th>
                      {CLASS_DAYS.map((day) => (
                        <th key={day} className="p-2.5 border-b border-r last:border-r-0 border-[var(--clasra-line)] text-center">
                          {day}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {CLASS_PERIODS.map((p) => (
                      <tr key={p.period}>
                        <td className="p-2.5 border-b border-r border-[var(--clasra-line)] bg-[#fcfbfe] align-top">
                          <div className="text-xs font-bold text-[#0f1117]">P{p.period}</div>
                          <div className="text-[10px] font-mono-num text-[#666b75]">{p.timeRange}</div>
                        </td>
                        {CLASS_DAYS.map((day) => {
                          const slot = classSlots.find((s) => s.day === day && s.period === p.period);
                          const cellKey = `${day}|${p.period}`;
                          return (
                            <td
                              key={cellKey}
                              onDragOver={(e) => e.preventDefault()}
                              onDrop={(e) => {
                                e.preventDefault();
                                let payload = dragPayload;
                                if (!payload) {
                                  try {
                                    payload = JSON.parse(e.dataTransfer.getData('text/plain'));
                                  } catch {
                                    payload = null;
                                  }
                                }
                                if (payload?.subjectName) {
                                  placeClassSlot(day, p.period, payload.subjectName, payload.fromKey);
                                }
                                setDragPayload(null);
                              }}
                              onClick={() => {
                                if (selectedSubject) {
                                  placeClassSlot(day, p.period, selectedSubject);
                                }
                              }}
                              className={`p-1.5 border-b border-r last:border-r-0 border-[var(--clasra-line)] align-top h-[64px] w-[112px] clasra-transition ${
                                selectedSubject ? 'cursor-pointer hover:bg-[#f2efff]' : 'hover:bg-[#faf9fd]'
                              }`}
                            >
                              {slot ? (
                                <div
                                  draggable
                                  onDragStart={(e) => {
                                    e.stopPropagation();
                                    const data = { subjectName: slot.subjectName, fromKey: cellKey };
                                    setDragPayload(data);
                                    e.dataTransfer.setData('text/plain', JSON.stringify(data));
                                  }}
                                  onDragEnd={() => setDragPayload(null)}
                                  className={`group relative rounded-xl p-2 h-full min-h-[48px] flex flex-col justify-between cursor-grab active:cursor-grabbing ${slotColorClass(slot.subjectName)}`}
                                >
                                  <span className="text-[11px] font-bold leading-tight pr-4">
                                    {slot.subjectName}
                                  </span>
                                  <button
                                    type="button"
                                    aria-label={`Remove ${slot.subjectName} from ${day} Period ${p.period}`}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      removeClassSlot(day, p.period);
                                    }}
                                    className="absolute top-1 right-1 w-4 h-4 rounded-full bg-black/10 hover:bg-black/20 flex items-center justify-center"
                                  >
                                    <X className="w-2.5 h-2.5" />
                                  </button>
                                </div>
                              ) : (
                                <div className="h-full min-h-[48px] rounded-xl border border-dashed border-[#e2e0ee] flex items-center justify-center text-[10px] text-[#9b9fb0]">
                                  {selectedSubject ? 'Tap to place' : 'Drop here'}
                                </div>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <table className="w-full min-w-[640px] border-collapse text-left">
                  <thead>
                    <tr className="bg-[#f8f7fc] text-[11px] font-bold text-[#5a606d]">
                      <th className="p-2.5 border-b border-r border-[var(--clasra-line)] w-28">Session</th>
                      {EXAM_DAYS.map((day) => (
                        <th key={day} className="p-2.5 border-b border-r last:border-r-0 border-[var(--clasra-line)] text-center">
                          {day}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {EXAM_SESSIONS.map((ses) => (
                      <tr key={ses.session}>
                        <td className="p-2.5 border-b border-r border-[var(--clasra-line)] bg-[#fcfbfe] align-top">
                          <div className="text-xs font-bold text-[#0f1117]">{ses.session}</div>
                          <div className="text-[10px] font-mono-num text-[#666b75]">{ses.timeRange}</div>
                        </td>
                        {EXAM_DAYS.map((day) => {
                          const slot = examSlots.find((s) => s.dayLabel === day && s.session === ses.session);
                          const cellKey = `${day}|${ses.session}`;
                          return (
                            <td
                              key={cellKey}
                              onDragOver={(e) => e.preventDefault()}
                              onDrop={(e) => {
                                e.preventDefault();
                                let payload = dragPayload;
                                if (!payload) {
                                  try {
                                    payload = JSON.parse(e.dataTransfer.getData('text/plain'));
                                  } catch {
                                    payload = null;
                                  }
                                }
                                if (payload?.subjectName) {
                                  placeExamSlot(day, ses.session, payload.subjectName, payload.fromKey);
                                }
                                setDragPayload(null);
                              }}
                              onClick={() => {
                                if (selectedSubject) {
                                  placeExamSlot(day, ses.session, selectedSubject);
                                }
                              }}
                              className={`p-1.5 border-b border-r last:border-r-0 border-[var(--clasra-line)] align-top h-[82px] w-[112px] clasra-transition ${
                                selectedSubject ? 'cursor-pointer hover:bg-[#f2efff]' : 'hover:bg-[#faf9fd]'
                              }`}
                            >
                              {slot ? (
                                <div
                                  draggable
                                  onDragStart={(e) => {
                                    e.stopPropagation();
                                    const data = { subjectName: slot.subjectName, fromKey: cellKey };
                                    setDragPayload(data);
                                    e.dataTransfer.setData('text/plain', JSON.stringify(data));
                                  }}
                                  onDragEnd={() => setDragPayload(null)}
                                  className={`relative rounded-xl p-2 h-full min-h-[64px] flex flex-col justify-between cursor-grab active:cursor-grabbing ${slotColorClass(slot.subjectName)}`}
                                >
                                  <span className="text-[11px] font-bold leading-tight pr-4">
                                    {slot.subjectName}
                                  </span>
                                  {slot.room && (
                                    <span className="text-[10px] opacity-75 truncate">{slot.room}</span>
                                  )}
                                  <button
                                    type="button"
                                    aria-label={`Remove ${slot.subjectName} from ${day} ${ses.session}`}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      removeExamSlot(day, ses.session);
                                    }}
                                    className="absolute top-1 right-1 w-4 h-4 rounded-full bg-black/10 hover:bg-black/20 flex items-center justify-center"
                                  >
                                    <X className="w-2.5 h-2.5" />
                                  </button>
                                </div>
                              ) : (
                                <div className="h-full min-h-[64px] rounded-xl border border-dashed border-[#e2e0ee] flex items-center justify-center text-[10px] text-[#9b9fb0]">
                                  {selectedSubject ? 'Tap to place' : 'Drop here'}
                                </div>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            {/* AI Timetable Assistant Chat Panel */}
            <aside className="xl:col-span-4 rounded-[22px] bg-[#0f1117] text-white p-4 flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-full bg-[var(--clasra-periwinkle)] text-[#0f1117] flex items-center justify-center">
                    <Sparkles className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="text-sm font-bold leading-tight">AI Timetable Planner</div>
                    <div className="text-[11px] text-white/65">
                      Building {timetableKind === 'class' ? 'Class' : 'Exam'} · {activeClass?.name || 'Class'}
                    </div>
                  </div>
                </div>
              </div>

              <div className="space-y-2 max-h-[220px] overflow-y-auto pr-1">
                {chatHistory.map((msg, i) => (
                  <div
                    key={i}
                    className={`rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                      msg.role === 'user'
                        ? 'bg-white text-[#0f1117] ml-6 font-medium'
                        : 'bg-white/10 text-white/90 mr-4'
                    }`}
                  >
                    {msg.text}
                  </div>
                ))}
                {aiBusy && (
                  <div className="rounded-2xl px-3.5 py-2 text-xs bg-white/10 text-white/75 mr-4">
                    Arranging {timetableKind} timetable...
                  </div>
                )}
              </div>

              <div className="flex flex-wrap gap-1.5">
                {quickPrompts.map((qp) => (
                  <button
                    key={qp}
                    type="button"
                    disabled={aiBusy}
                    onClick={() => handleAskAi(qp)}
                    className="rounded-full bg-white/10 hover:bg-white/20 px-2.5 py-1 text-[10px] font-medium text-white/90 text-left disabled:opacity-50"
                  >
                    {qp}
                  </button>
                ))}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleAskAi();
                }}
                className="flex items-center gap-2 pt-1"
              >
                <input
                  type="text"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder={`Ask to build ${timetableKind} timetable...`}
                  className="flex-1 rounded-full bg-white/10 border border-white/15 px-3.5 py-2 text-xs text-white placeholder:text-white/50 focus:outline-none focus:border-[var(--clasra-periwinkle)]"
                />
                <button
                  type="submit"
                  disabled={aiBusy || !chatInput.trim()}
                  aria-label="Send timetable instruction"
                  className="w-9 h-9 rounded-full bg-[var(--clasra-marigold)] text-[#0f1117] flex items-center justify-center shrink-0 hover:brightness-95 disabled:opacity-40"
                >
                  <Send className="w-3.5 h-3.5" />
                </button>
              </form>
            </aside>
          </div>
        </section>

        {/* Daily Attendance Register (scoped to active class) */}
        <section className="rounded-[24px] border border-[var(--clasra-line)] p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-lg font-bold text-[#0f1117]">
                Daily Attendance Register · {activeClass?.name || 'All'}
              </h2>
              <p className="text-xs text-[#666b75]">
                {today} · {presentCount} of {displayStudents.length} marked present
              </p>
            </div>
            <CheckCircle2 className="w-5 h-5 text-[#1c8549]" />
          </div>
          <div className="divide-y divide-[#f2f4f7] max-h-[360px] overflow-y-auto">
            {displayStudents.map((st) => {
              const rec = state.attendance.find((a) => a.studentId === st.id && a.date === today);
              const current = rec?.status || 'present';
              return (
                <div key={st.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-semibold text-[#141517]">
                      {st.surname} {st.firstName}
                    </div>
                    <div className="text-xs font-mono-num text-[#8a909b]">{st.admissionNumber}</div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {(['present', 'absent', 'late', 'excused'] as AttendanceRecord['status'][]).map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => onMarkAttendance(st.id, s)}
                        className={`px-3 py-1.5 rounded-full text-xs font-semibold capitalize clasra-transition ${
                          current === s
                            ? s === 'absent'
                              ? 'bg-[#b83220] text-white'
                              : s === 'late'
                                ? 'bg-[#d99b1e] text-white'
                                : 'bg-[#0f1117] text-white'
                            : 'bg-[#f4f6f9] text-[#5c626d]'
                        }`}
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    );
  }

  // --- COMMS MODE: General School Announcements & Holidays + Fee Reminders ---
  const daytimeNow = isDaytimeInLagos(new Date().toISOString());
  const channelCards = [
    { key: 'whatsapp', label: 'WhatsApp', icon: MessageSquare },
    { key: 'termii', label: 'SMS', icon: Send },
    { key: 'resend', label: 'Email', icon: Mail },
  ];

  return (
    <div className="space-y-6">
      {/* Clean Channel Status Strip (no vendor names exposed to schools) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {channelCards.map(({ key, label, icon: Icon }) => {
          const info = providers[key];
          return (
            <div
              key={key}
              className={`rounded-[22px] p-4 flex items-center justify-between ${
                info?.connected ? 'bg-[var(--clasra-mint)]' : 'bg-[#f6f7f9]'
              }`}
            >
              <div>
                <div className="text-sm font-bold text-[#0f1117]">{label}</div>
                <div
                  className={`text-xs font-semibold mt-0.5 ${
                    info?.connected ? 'text-[#1c8549]' : 'text-[#5a606d]'
                  }`}
                >
                  {info?.connected ? 'Operational' : 'Standby'}
                </div>
              </div>
              <Icon className={`w-5 h-5 ${info?.connected ? 'text-[#1c8549]' : 'text-[#8a909b]'}`} />
            </div>
          );
        })}
      </div>

      {/* General School Announcement & Holiday Composer */}
      <section className="rounded-[24px] bg-[var(--clasra-lavender)]/45 border border-[#e3dbfb] p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-full bg-[#0f1117] text-white flex items-center justify-center shrink-0">
              <Megaphone className="w-4 h-4" />
            </div>
            <div>
              <h2 className="font-display text-lg font-bold text-[#0f1117]">
                School Announcements &amp; Holiday Notices
              </h2>
              <p className="text-xs text-[#4f476b]">
                Send general updates, public holidays, no-school days, PTA meetings, or resumption reminders.
              </p>
            </div>
          </div>
        </div>

        {/* Preset pills */}
        <div className="flex flex-wrap gap-2">
          {ANNOUNCEMENT_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => handleSelectPreset(preset.id)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-semibold clasra-transition ${
                presetId === preset.id
                  ? 'bg-[#0f1117] text-white'
                  : 'bg-white text-[#342f49] hover:bg-[#f2efff]'
              }`}
            >
              {preset.label}
            </button>
          ))}
        </div>

        <form onSubmit={handleQueueAnnouncement} className="space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="block text-xs font-semibold text-[#342f49]">
              Audience
              <select
                value={announcementAudience}
                onChange={(e) => setAnnouncementAudience(e.target.value as 'all' | 'class' | 'student')}
                className="mt-1 w-full rounded-xl border border-[#dcd6f2] bg-white px-3 py-2 text-xs font-semibold text-[#0f1117]"
              >
                <option value="all">All Parents ({state.guardians.length})</option>
                <option value="class">Specific Class</option>
                <option value="student">Single Student</option>
              </select>
            </label>

            {announcementAudience === 'class' && (
              <label className="block text-xs font-semibold text-[#342f49]">
                Select Class
                <select
                  value={announcementClassId}
                  onChange={(e) => setAnnouncementClassId(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#dcd6f2] bg-white px-3 py-2 text-xs font-semibold text-[#0f1117]"
                >
                  {state.classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
            )}

            {announcementAudience === 'student' && (
              <label className="block text-xs font-semibold text-[#342f49]">
                Select Student
                <select
                  value={announcementStudentId}
                  onChange={(e) => setAnnouncementStudentId(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#dcd6f2] bg-white px-3 py-2 text-xs font-semibold text-[#0f1117]"
                >
                  {state.students.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.surname} {st.firstName} ({st.admissionNumber})
                    </option>
                  ))}
                </select>
              </label>
            )}

            <label className="block text-xs font-semibold text-[#342f49]">
              Channel
              <select
                value={announcementChannel}
                onChange={(e) => setAnnouncementChannel(e.target.value as NotificationChannel)}
                className="mt-1 w-full rounded-xl border border-[#dcd6f2] bg-white px-3 py-2 text-xs font-semibold text-[#0f1117]"
              >
                <option value={NotificationChannel.WHATSAPP}>WhatsApp</option>
                <option value={NotificationChannel.SMS}>SMS</option>
                <option value={NotificationChannel.EMAIL}>Email</option>
              </select>
            </label>

            <label className="block text-xs font-semibold text-[#342f49]">
              Date (optional)
              <input
                type="date"
                value={announcementDate}
                onChange={(e) => {
                  const nextDate = e.target.value;
                  setAnnouncementDate(nextDate);
                  const preset = ANNOUNCEMENT_PRESETS.find((p) => p.id === presetId);
                  if (preset && preset.id !== 'custom') {
                    setAnnouncementBody(preset.body.replace('{{date}}', nextDate || 'the announced date'));
                  }
                }}
                className="mt-1 w-full rounded-xl border border-[#dcd6f2] bg-white px-3 py-2 text-xs font-semibold text-[#0f1117]"
              />
            </label>
          </div>

          <label className="block text-xs font-semibold text-[#342f49]">
            Subject
            <input
              type="text"
              required
              value={announcementSubject}
              onChange={(e) => setAnnouncementSubject(e.target.value)}
              placeholder="e.g. No School Notice — Public Holiday"
              className="mt-1 w-full rounded-xl border border-[#dcd6f2] bg-white px-3.5 py-2.5 text-sm text-[#0f1117]"
            />
          </label>

          <label className="block text-xs font-semibold text-[#342f49]">
            Message
            <textarea
              rows={3}
              required
              value={announcementBody}
              onChange={(e) => setAnnouncementBody(e.target.value)}
              placeholder="Write your announcement for parents..."
              className="mt-1 w-full rounded-xl border border-[#dcd6f2] bg-white px-3.5 py-2.5 text-sm text-[#0f1117]"
            />
          </label>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="submit"
              className="inline-flex items-center gap-2 rounded-full bg-[#0f1117] text-white px-5 py-2.5 text-xs font-semibold hover:opacity-90"
            >
              <Megaphone className="w-3.5 h-3.5" /> Queue announcement
            </button>
            {announcementFeedback && (
              <span className="text-xs font-semibold text-[#234d2e] bg-[var(--clasra-mint)] px-3.5 py-1.5 rounded-full">
                {announcementFeedback}
              </span>
            )}
          </div>
        </form>
      </section>

      {/* Queue Fee Reminders & Outbox */}
      <section className="rounded-[24px] border border-[var(--clasra-line)] p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-[#0f1117]">
              Deduplicated Outbox &amp; Fee Reminders
            </h2>
            <p className="text-xs text-[#666b75]">
              Schedule: −7, 0, +3, +14 days · Paid parents skipped automatically · Lagos daytime window:{' '}
              {daytimeNow ? 'Open (08–19 WAT)' : 'Closed (queued for morning)'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <select
              value={selectedChannel}
              onChange={(e) => setSelectedChannel(e.target.value as NotificationChannel)}
              className="rounded-full border border-[#dfe3ea] px-3.5 py-2 text-xs font-semibold bg-white"
            >
              <option value={NotificationChannel.WHATSAPP}>WhatsApp</option>
              <option value={NotificationChannel.SMS}>SMS</option>
              <option value={NotificationChannel.EMAIL}>Email</option>
            </select>
            <button
              type="button"
              onClick={handleQueueFeeReminders}
              className="rounded-full bg-[#0f1117] text-white px-4 py-2 text-xs font-semibold"
            >
              Queue overdue reminders
            </button>
          </div>
        </div>

        {notice && (
          <div className="rounded-2xl bg-[var(--clasra-butter)] px-4 py-3 text-xs font-medium text-[#6b5614]">
            {notice}
          </div>
        )}

        <div className="divide-y divide-[#f2f4f7]">
          {state.outbox.map((item) => (
            <div key={item.id} className="py-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm font-semibold text-[#141517]">{item.subject}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold capitalize ${
                      item.eventType === 'announcement'
                        ? 'bg-[var(--clasra-lavender)] text-[#312266]'
                        : 'bg-[var(--clasra-butter)] text-[#6b480c]'
                    }`}
                  >
                    {item.eventType === 'announcement' ? 'Announcement' : 'Fee Reminder'}
                  </span>
                  <span className="text-xs font-mono-num text-[#666b75]">{item.recipient}</span>
                </div>
                <p className="text-xs text-[#666b75] mt-0.5 truncate">{item.body}</p>
                <div className="text-[11px] font-mono-num text-[#8a909b] mt-0.5">
                  {CHANNEL_LABELS[item.channel] || item.channel} · {item.dedupeKey}{' '}
                  {item.lastError ? `· ${item.lastError}` : ''}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span
                  className={`text-xs font-semibold capitalize ${
                    item.status === 'sent'
                      ? 'text-[#1c8549]'
                      : item.status === 'not_connected' || item.status === 'pending'
                        ? 'text-[#8c5d12]'
                        : 'text-[#b83220]'
                  }`}
                >
                  {item.status.replace('_', ' ')}
                </span>
                {item.status !== 'sent' && (
                  <button
                    type="button"
                    disabled={sendingId === item.id}
                    onClick={() => handleDispatch(item)}
                    className="rounded-full bg-[#0f1117] text-white px-3.5 py-1.5 text-xs font-semibold disabled:opacity-50"
                  >
                    {sendingId === item.id ? 'Sending...' : 'Send'}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
