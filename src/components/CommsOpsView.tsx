import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarDays,
  CheckCircle2,
  Clock3,
  Download,
  GripVertical,
  Mail,
  Megaphone,
  MessageSquare,
  Mic,
  MicOff,
  Send,
  Sparkles,
  Trash2,
  UserX,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { buildDedupeKey, isDaytimeInLagos, renderTemplate, shouldSendFeeReminder } from '../domain/comms';
import { formatNaira } from '../domain/money';
import {
  AiChatMessage,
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
  onSaveTimetableChat: (historyKey: string, messages: AiChatMessage[]) => void;
}

type TimetableKind = 'class' | 'exam';
type ClassDay = TimetableSlot['day'];
type ExamSession = ExamTimetableSlot['session'];
type AttendanceGroup = 'present' | 'late' | 'absent_excused';

const CLASS_DAYS: Array<{ key: ClassDay; label: string }> = [
  { key: 'Mon', label: 'Monday' },
  { key: 'Tue', label: 'Tuesday' },
  { key: 'Wed', label: 'Wednesday' },
  { key: 'Thu', label: 'Thursday' },
  { key: 'Fri', label: 'Friday' },
];

// Each period is strictly 45 minutes (with 30-min short break 10:15–10:45)
const CLASS_PERIODS: Array<{ period: number; label: string; timeRange: string }> = [
  { period: 1, label: 'P1', timeRange: '08:00-08:45' },
  { period: 2, label: 'P2', timeRange: '08:45-09:30' },
  { period: 3, label: 'P3', timeRange: '09:30-10:15' },
  { period: 4, label: 'P4', timeRange: '10:45-11:30' },
  { period: 5, label: 'P5', timeRange: '11:30-12:15' },
  { period: 6, label: 'P6', timeRange: '12:15-13:00' },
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

function formatChatTimestamp(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleString('en-NG', {
      hour: '2-digit',
      minute: '2-digit',
      day: 'numeric',
      month: 'short',
    });
  } catch {
    return '';
  }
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
  onSaveTimetableChat,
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
  const [dragPayload, setDragPayload] = useState<{ subjectName: string; fromKey?: string } | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);

  // Categorized attendance state
  const [attendanceClassFilter, setAttendanceClassFilter] = useState<string>('all');
  const [openAttendanceGroup, setOpenAttendanceGroup] = useState<AttendanceGroup | null>(null);

  // AI Timetable Chat + Voice Mode state
  const [chatInput, setChatInput] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [voiceMode, setVoiceMode] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [speechSupported, setSpeechSupported] = useState(true);
  const [voiceStatus, setVoiceStatus] = useState('');
  const [interimTranscript, setInterimTranscript] = useState('');
  const recognitionRef = useRef<any>(null);
  const voiceModeRef = useRef(false);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    voiceModeRef.current = voiceMode;
  }, [voiceMode]);

  const chatHistoryKey = `${activeClassId || 'default'}:${timetableKind}`;
  const defaultWelcome: AiChatMessage = useMemo(
    () => ({
      id: `welcome-${chatHistoryKey}`,
      role: 'assistant',
      text: `Ready to plan the ${timetableKind === 'class' ? 'weekly class' : 'exam'} timetable for ${activeClass?.name || 'this class'}. Type or tap the mic to talk with me—every change and conversation is saved with timestamps.`,
      createdAt: new Date().toISOString(),
      scope: timetableKind,
    }),
    [chatHistoryKey, timetableKind, activeClass?.name]
  );

  const persistedHistory = state.timetableChatHistory?.[chatHistoryKey];
  const chatHistory: AiChatMessage[] =
    persistedHistory && persistedHistory.length > 0 ? persistedHistory : [defaultWelcome];

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatHistory.length, aiBusy]);

  useEffect(() => {
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) setSpeechSupported(false);
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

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

  const classSubjects = useMemo(() => {
    if (!activeClass) return state.subjects;
    const matched = state.subjects.filter(
      (s) => s.levelBand === 'both' || s.levelBand === activeClass.levelBand
    );
    return matched.length > 0 ? matched : state.subjects;
  }, [activeClass, state.subjects]);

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
    const next = [...classSlots];
    const targetIdx = next.findIndex((s) => s.day === day && s.period === period);
    const existingTargetSubject = targetIdx >= 0 ? next[targetIdx].subjectName : undefined;

    if (fromKey) {
      const [fromDay, fromPeriodStr] = fromKey.split('|');
      const fromPeriod = Number(fromPeriodStr);
      if (fromDay === day && fromPeriod === period) return;
      const fromIdx = next.findIndex((s) => s.day === fromDay && s.period === fromPeriod);
      if (fromIdx >= 0) {
        if (existingTargetSubject) {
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
    const next = [...examSlots];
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

  const speakReply = (text: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.rate = 1.02;
    utter.onstart = () => setIsSpeaking(true);
    utter.onend = () => {
      setIsSpeaking(false);
      // In continuous Voice Mode, automatically resume listening after speaking
      if (voiceModeRef.current) {
        startListeningOnce();
      }
    };
    utter.onerror = () => setIsSpeaking(false);
    window.speechSynthesis.speak(utter);
  };

  const stopSpeaking = () => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setIsSpeaking(false);
  };

  const startListeningOnce = () => {
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      setSpeechSupported(false);
      setVoiceStatus('Voice recognition is not supported in this browser. Try Chrome, Edge, or Safari.');
      return;
    }
    stopSpeaking();
    try {
      const rec = new SpeechRec();
      rec.lang = 'en-NG';
      rec.interimResults = true;
      rec.continuous = false;
      recognitionRef.current = rec;
      let finalTranscript = '';

      rec.onstart = () => {
        setIsListening(true);
        setVoiceStatus('Listening...');
        setInterimTranscript('');
      };
      rec.onresult = (event: any) => {
        let interim = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const t = event.results[i][0].transcript;
          if (event.results[i].isFinal) finalTranscript += `${t} `;
          else interim += t;
        }
        setInterimTranscript(interim || finalTranscript);
      };
      rec.onerror = (event: any) => {
        setIsListening(false);
        setInterimTranscript('');
        if (event?.error === 'not-allowed') {
          setVoiceStatus('Microphone permission blocked. Allow mic access in your browser.');
          setVoiceMode(false);
        } else if (event?.error !== 'aborted') {
          setVoiceStatus('Did not catch that. Tap the mic to speak again.');
        }
      };
      rec.onend = () => {
        setIsListening(false);
        setInterimTranscript('');
        const spoken = finalTranscript.trim();
        if (spoken) {
          setVoiceStatus('');
          handleAskAi(spoken, true);
        }
      };
      rec.start();
    } catch {
      setIsListening(false);
      setVoiceStatus('Could not start microphone.');
    }
  };

  const toggleVoiceConversation = () => {
    if (voiceMode) {
      setVoiceMode(false);
      voiceModeRef.current = false;
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      stopSpeaking();
      setIsListening(false);
      setVoiceStatus('');
    } else {
      setVoiceMode(true);
      voiceModeRef.current = true;
      startListeningOnce();
    }
  };

  const handleAskAi = async (customInstruction?: string, viaVoice = false) => {
    const prompt = (customInstruction ?? chatInput).trim();
    if (!prompt || !activeClassId) return;

    const userMsg: AiChatMessage = {
      id: `msg-u-${Date.now()}`,
      role: 'user',
      text: prompt,
      createdAt: new Date().toISOString(),
      viaVoice,
      scope: timetableKind,
    };

    const baseHistory = persistedHistory && persistedHistory.length > 0 ? persistedHistory : [defaultWelcome];
    const withUser = [...baseHistory, userMsg];
    onSaveTimetableChat(chatHistoryKey, withUser);
    setChatInput('');

    if (classSubjects.length === 0) {
      const replyText = 'Please add subjects for this class in School Setup first so I can schedule them.';
      onSaveTimetableChat(chatHistoryKey, [
        ...withUser,
        {
          id: `msg-a-${Date.now()}`,
          role: 'assistant',
          text: replyText,
          createdAt: new Date().toISOString(),
          scope: timetableKind,
        },
      ]);
      if (viaVoice || voiceModeRef.current) speakReply(replyText);
      return;
    }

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
        const errText = json.error || 'Could not generate the timetable right now. Drag and drop still works anytime.';
        onSaveTimetableChat(chatHistoryKey, [
          ...withUser,
          {
            id: `msg-a-${Date.now()}`,
            role: 'assistant',
            text: errText,
            createdAt: new Date().toISOString(),
            scope: timetableKind,
          },
        ]);
        if (viaVoice || voiceModeRef.current) speakReply(errText);
        return;
      }

      if (timetableKind === 'class' && Array.isArray(json.slots)) {
        const mapped: TimetableSlot[] = json.slots
          .filter((s: any) => CLASS_DAYS.some((d) => d.key === s.day) && Number(s.period) >= 1 && Number(s.period) <= 6 && s.subjectName)
          .map((s: any) => {
            const periodNum = Number(s.period);
            const fallbackTime = CLASS_PERIODS.find((p) => p.period === periodNum)?.timeRange || '08:00-08:45';
            return {
              id: `tt-${activeClassId}-${s.day}-${periodNum}`,
              classId: activeClassId,
              day: s.day as ClassDay,
              period: periodNum,
              timeRange: fallbackTime,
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

      const replyText = json.reply || 'Timetable updated and saved.';
      onSaveTimetableChat(chatHistoryKey, [
        ...withUser,
        {
          id: `msg-a-${Date.now()}`,
          role: 'assistant',
          text: replyText,
          createdAt: new Date().toISOString(),
          scope: timetableKind,
        },
      ]);
      if (viaVoice || voiceModeRef.current) speakReply(replyText);
    } catch {
      const netErr = 'Network error contacting the timetable assistant. Drag and drop still works anytime.';
      onSaveTimetableChat(chatHistoryKey, [
        ...withUser,
        {
          id: `msg-a-${Date.now()}`,
          role: 'assistant',
          text: netErr,
          createdAt: new Date().toISOString(),
          scope: timetableKind,
        },
      ]);
      if (viaVoice || voiceModeRef.current) speakReply(netErr);
    } finally {
      setAiBusy(false);
    }
  };

  const handleExportTimetablePdf = async () => {
    setExportingPdf(true);
    setNotice('');
    try {
      const termName = state.terms.find((t) => t.isCurrent)?.name || 'Current Term';
      const sessionName = state.sessions.find((s) => s.isCurrent)?.name || '2026/2027';
      const resp = await apiFetch('/api/pdf/timetable', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          school: state.school,
          kind: timetableKind,
          className: activeClass?.name || 'Class',
          termName,
          sessionName,
          classSlots,
          examSlots,
        }),
      });
      if (!resp.ok) {
        const json = await resp.json().catch(() => ({}));
        setNotice(json.error || 'Could not export timetable PDF.');
        return;
      }
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const slug = (activeClass?.name || 'class').toLowerCase().replace(/[^a-z0-9]+/g, '-');
      a.download = `${slug}-${timetableKind}-timetable.pdf`;
      a.click();
      URL.revokeObjectURL(url);
      setNotice(`Exported printable ${timetableKind} timetable PDF for ${activeClass?.name || 'class'}.`);
    } catch {
      setNotice('Could not reach the server to export the PDF.');
    } finally {
      setExportingPdf(false);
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

  // --- OPS MODE ---
  if (mode === 'ops') {
    const today = '2026-12-18';
    const attStudents =
      attendanceClassFilter === 'all'
        ? state.students
        : state.students.filter((s) => s.classId === attendanceClassFilter);

    const statusOf = (studentId: string): AttendanceRecord['status'] =>
      state.attendance.find((a) => a.studentId === studentId && a.date === today)?.status || 'present';

    const presentStudents = attStudents.filter((s) => statusOf(s.id) === 'present');
    const lateStudents = attStudents.filter((s) => statusOf(s.id) === 'late');
    const absentExcusedStudents = attStudents.filter((s) => {
      const st = statusOf(s.id);
      return st === 'absent' || st === 'excused';
    });

    const pct = (count: number) =>
      attStudents.length > 0 ? Math.round((count / attStudents.length) * 100) : 0;

    const activeGroupList =
      openAttendanceGroup === 'present'
        ? presentStudents
        : openAttendanceGroup === 'late'
          ? lateStudents
          : openAttendanceGroup === 'absent_excused'
            ? absentExcusedStudents
            : [];

    const quickPrompts =
      timetableKind === 'class'
        ? [
            'Fill a balanced weekly timetable with Maths in mornings',
            'Keep Friday Period 6 free for assembly',
            'Spread core subjects evenly across all days',
          ]
        : [
            'Spread core exams evenly across Day 1 to Day 5',
            'Schedule heavy sciences in Morning sessions only',
            'Keep Afternoon sessions lighter or free',
          ];

    return (
      <div className="space-y-6">
        {notice && (
          <div className="rounded-2xl bg-[var(--clasra-mint)] px-4 py-3 text-xs font-semibold text-[#1c6b3a] flex items-center justify-between gap-2">
            <span>{notice}</span>
            <button type="button" onClick={() => setNotice('')} aria-label="Dismiss">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Class & Exam Timetable Studio */}
        <section className="clasra-card rounded-[26px] p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <CalendarDays className="w-5 h-5 text-[#0f1117]" />
                <h2 className="font-display text-lg font-bold text-[#0f1117]">Timetable Builder</h2>
              </div>
              <p className="text-xs text-[#5a606d] mt-0.5">
                Days run down the left column and 45-minute periods run across the top. Talk, type, drag &amp; drop, and export PDF.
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
                disabled={exportingPdf}
                onClick={handleExportTimetablePdf}
                className="inline-flex items-center gap-1.5 rounded-full bg-[var(--clasra-marigold)] text-[#0f1117] px-3.5 py-2 text-xs font-bold hover:brightness-95 disabled:opacity-60"
              >
                <Download className="w-3.5 h-3.5" />
                {exportingPdf ? 'Exporting...' : 'Export PDF'}
              </button>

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

          {/* Collected Subjects Tray */}
          <div className="rounded-[20px] bg-[#f8f7fc] p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-[#0f1117]">
                Subjects for {activeClass?.name || 'Class'} ({classSubjects.length})
              </div>
              <div className="text-[11px] text-[#5a606d]">
                {selectedSubject
                  ? `Tap any cell to place "${selectedSubject}"`
                  : 'Drag onto any day/period — or tap on mobile'}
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
            {/* Timetable Grid: Days as ROWS (left vertical), 45-min Periods / Sessions as COLUMNS (top horizontal) */}
            <div className="xl:col-span-8 overflow-x-auto rounded-[22px] border border-[var(--clasra-line)]">
              {timetableKind === 'class' ? (
                <table className="w-full min-w-[720px] border-collapse text-left">
                  <thead>
                    <tr className="bg-[#f8f7fc] text-[11px] font-bold text-[#5a606d]">
                      <th className="p-2.5 border-b border-r border-[var(--clasra-line)] w-28">Day</th>
                      {CLASS_PERIODS.map((p) => (
                        <th
                          key={p.period}
                          className="p-2.5 border-b border-r last:border-r-0 border-[var(--clasra-line)] text-center"
                        >
                          <div className="text-[#0f1117]">{p.label}</div>
                          <div className="text-[10px] font-mono-num font-normal text-[#666b75]">
                            {p.timeRange}
                          </div>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {CLASS_DAYS.map((dayObj) => (
                      <tr key={dayObj.key}>
                        <td className="p-2.5 border-b border-r border-[var(--clasra-line)] bg-[#fcfbfe] align-middle">
                          <div className="text-xs font-bold text-[#0f1117]">{dayObj.label}</div>
                          <div className="text-[10px] text-[#8a909b]">{dayObj.key}</div>
                        </td>
                        {CLASS_PERIODS.map((p) => {
                          const slot = classSlots.find(
                            (s) => s.day === dayObj.key && s.period === p.period
                          );
                          const cellKey = `${dayObj.key}|${p.period}`;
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
                                  placeClassSlot(dayObj.key, p.period, payload.subjectName, payload.fromKey);
                                }
                                setDragPayload(null);
                              }}
                              onClick={() => {
                                if (selectedSubject) {
                                  placeClassSlot(dayObj.key, p.period, selectedSubject);
                                }
                              }}
                              className={`p-1.5 border-b border-r last:border-r-0 border-[var(--clasra-line)] align-top h-[68px] w-[104px] clasra-transition ${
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
                                  className={`relative rounded-xl p-2 h-full min-h-[52px] flex flex-col justify-between cursor-grab active:cursor-grabbing ${slotColorClass(slot.subjectName)}`}
                                >
                                  <span className="text-[11px] font-bold leading-tight pr-4">
                                    {slot.subjectName}
                                  </span>
                                  <button
                                    type="button"
                                    aria-label={`Remove ${slot.subjectName} from ${dayObj.label} Period ${p.period}`}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      removeClassSlot(dayObj.key, p.period);
                                    }}
                                    className="absolute top-1 right-1 w-4 h-4 rounded-full bg-black/10 hover:bg-black/20 flex items-center justify-center"
                                  >
                                    <X className="w-2.5 h-2.5" />
                                  </button>
                                </div>
                              ) : (
                                <div className="h-full min-h-[52px] rounded-xl border border-dashed border-[#e2e0ee] flex items-center justify-center text-[10px] text-[#9b9fb0]">
                                  {selectedSubject ? 'Tap' : 'Drop'}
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
                <table className="w-full min-w-[540px] border-collapse text-left">
                  <thead>
                    <tr className="bg-[#f8f7fc] text-[11px] font-bold text-[#5a606d]">
                      <th className="p-2.5 border-b border-r border-[var(--clasra-line)] w-28">Exam Day</th>
                      {EXAM_SESSIONS.map((ses) => (
                        <th
                          key={ses.session}
                          className="p-2.5 border-b border-r last:border-r-0 border-[var(--clasra-line)] text-center"
                        >
                          <div className="text-[#0f1117]">{ses.session}</div>
                          <div className="text-[10px] font-mono-num font-normal text-[#666b75]">
                            {ses.timeRange}
                          </div>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {EXAM_DAYS.map((day) => (
                      <tr key={day}>
                        <td className="p-2.5 border-b border-r border-[var(--clasra-line)] bg-[#fcfbfe] align-middle">
                          <div className="text-xs font-bold text-[#0f1117]">{day}</div>
                        </td>
                        {EXAM_SESSIONS.map((ses) => {
                          const slot = examSlots.find(
                            (s) => s.dayLabel === day && s.session === ses.session
                          );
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
                              className={`p-1.5 border-b border-r last:border-r-0 border-[var(--clasra-line)] align-top h-[74px] clasra-transition ${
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
                                  className={`relative rounded-xl p-2 h-full min-h-[58px] flex flex-col justify-between cursor-grab active:cursor-grabbing ${slotColorClass(slot.subjectName)}`}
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
                                <div className="h-full min-h-[58px] rounded-xl border border-dashed border-[#e2e0ee] flex items-center justify-center text-[10px] text-[#9b9fb0]">
                                  {selectedSubject ? 'Tap' : 'Drop'}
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
              {timetableKind === 'class' && (
                <div className="px-3 py-2 bg-[#faf9fd] border-t border-[var(--clasra-line)] text-[11px] text-[#5a606d]">
                  Each period is <strong>45 minutes</strong> · Short break: <strong>10:15–10:45</strong>
                </div>
              )}
            </div>

            {/* AI Timetable Planner with Voice Conversation + Saved Timestamped History */}
            <aside className="xl:col-span-4 rounded-[22px] bg-[#0f1117] text-white p-4 flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-8 h-8 rounded-full bg-[var(--clasra-periwinkle)] text-[#0f1117] flex items-center justify-center shrink-0">
                    <Sparkles className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-bold leading-tight truncate">AI Timetable Planner</div>
                    <div className="text-[11px] text-white/65 truncate">
                      {timetableKind === 'class' ? 'Class' : 'Exam'} · {activeClass?.name || 'Class'} · Saved
                    </div>
                  </div>
                </div>

                {/* Live Voice Conversation Button (AI Studio style) */}
                <button
                  type="button"
                  onClick={toggleVoiceConversation}
                  title={voiceMode ? 'End voice conversation' : 'Start live voice conversation'}
                  aria-label={voiceMode ? 'End voice conversation' : 'Start live voice conversation'}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-bold shrink-0 clasra-transition ${
                    voiceMode
                      ? 'bg-[#fba3e3] text-[#0f1117] animate-pulse'
                      : 'bg-white/15 hover:bg-white/25 text-white'
                  }`}
                >
                  {voiceMode ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                  {voiceMode ? 'End Voice' : 'Voice'}
                </button>
              </div>

              {/* Active Voice Status Banner */}
              {(voiceMode || isListening || isSpeaking || voiceStatus) && (
                <div className="rounded-2xl bg-white/10 px-3 py-2 flex items-center justify-between gap-2 text-[11px]">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        isListening
                          ? 'bg-[#72d699] animate-pulse'
                          : isSpeaking
                            ? 'bg-[var(--clasra-marigold)] animate-pulse'
                            : 'bg-[var(--clasra-periwinkle)]'
                      }`}
                    />
                    <span className="truncate text-white/90">
                      {interimTranscript
                        ? `"${interimTranscript}"`
                        : isSpeaking
                          ? 'Speaking reply...'
                          : voiceStatus || (voiceMode ? 'Voice mode active' : '')}
                    </span>
                  </div>
                  {isSpeaking && (
                    <button
                      type="button"
                      onClick={stopSpeaking}
                      aria-label="Mute reply"
                      className="p-1 rounded-full bg-white/10 hover:bg-white/20 shrink-0"
                    >
                      <VolumeX className="w-3 h-3" />
                    </button>
                  )}
                </div>
              )}

              {!speechSupported && (
                <div className="text-[10px] text-[#ffd28a]">
                  Voice input requires a browser with Web Speech support (Chrome, Edge, Safari).
                </div>
              )}

              <div className="space-y-2 max-h-[240px] overflow-y-auto pr-1">
                {chatHistory.map((msg) => (
                  <div
                    key={msg.id}
                    className={`rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                      msg.role === 'user'
                        ? 'bg-white text-[#0f1117] ml-6 font-medium'
                        : 'bg-white/10 text-white/90 mr-4'
                    }`}
                  >
                    <div>{msg.text}</div>
                    <div
                      className={`text-[9px] mt-1 flex items-center gap-1.5 ${
                        msg.role === 'user' ? 'text-[#666b75]' : 'text-white/50'
                      }`}
                    >
                      <span>{formatChatTimestamp(msg.createdAt)}</span>
                      {msg.viaVoice && (
                        <span className="inline-flex items-center gap-0.5">
                          <Mic className="w-2.5 h-2.5" /> voice
                        </span>
                      )}
                      {msg.role === 'assistant' && (
                        <button
                          type="button"
                          onClick={() => speakReply(msg.text)}
                          aria-label="Read aloud"
                          className="hover:text-white ml-auto"
                        >
                          <Volume2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
                {aiBusy && (
                  <div className="rounded-2xl px-3.5 py-2 text-xs bg-white/10 text-white/75 mr-4">
                    Arranging {timetableKind} timetable...
                  </div>
                )}
                <div ref={chatEndRef} />
              </div>

              <div className="flex flex-wrap gap-1.5">
                {quickPrompts.map((qp) => (
                  <button
                    key={qp}
                    type="button"
                    disabled={aiBusy}
                    onClick={() => handleAskAi(qp, false)}
                    className="rounded-full bg-white/10 hover:bg-white/20 px-2.5 py-1 text-[10px] font-medium text-white/90 text-left disabled:opacity-50"
                  >
                    {qp}
                  </button>
                ))}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleAskAi(undefined, false);
                }}
                className="flex items-center gap-1.5 pt-1"
              >
                <input
                  type="text"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder={`Ask or speak to build ${timetableKind}...`}
                  className="flex-1 min-w-0 rounded-full bg-white/10 border border-white/15 px-3.5 py-2 text-xs text-white placeholder:text-white/50 focus:outline-none focus:border-[var(--clasra-periwinkle)]"
                />
                <button
                  type="button"
                  onClick={startListeningOnce}
                  disabled={isListening || aiBusy}
                  aria-label="Speak one message"
                  title="Speak one instruction"
                  className="w-9 h-9 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center shrink-0 disabled:opacity-40"
                >
                  <Mic className="w-3.5 h-3.5" />
                </button>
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

        {/* Categorized Daily Attendance (3 Interactive Group Cards) */}
        <section className="clasra-card rounded-[26px] p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-bold text-[#0f1117]">
                Daily Attendance · {today}
              </h2>
              <p className="text-xs text-[#666b75]">
                Tap any category card below to view or update the students in that group.
              </p>
            </div>
            <select
              aria-label="Filter attendance by class"
              value={attendanceClassFilter}
              onChange={(e) => setAttendanceClassFilter(e.target.value)}
              className="rounded-full border border-[#dfe3ea] bg-white px-4 py-2 text-xs font-semibold text-[#0f1117]"
            >
              <option value="all">All Classes ({state.students.length})</option>
              {state.classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <button
              type="button"
              onClick={() => setOpenAttendanceGroup((g) => (g === 'present' ? null : 'present'))}
              className={`rounded-[22px] p-5 text-left clasra-transition flex items-center justify-between ${
                openAttendanceGroup === 'present'
                  ? 'bg-[var(--clasra-mint)] ring-2 ring-[#1c6b3a]'
                  : 'bg-[var(--clasra-mint)]/85 hover:brightness-97'
              }`}
            >
              <div>
                <div className="text-xs font-semibold text-[#1c6b3a]">Present</div>
                <div className="font-display text-3xl font-bold font-mono-num text-[#0f1117] mt-1">
                  {presentStudents.length}
                </div>
                <div className="text-[11px] text-[#235c37] mt-0.5">
                  {pct(presentStudents.length)}% of class · Tap to view
                </div>
              </div>
              <CheckCircle2 className="w-8 h-8 text-[#1c6b3a]/80 shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => setOpenAttendanceGroup((g) => (g === 'late' ? null : 'late'))}
              className={`rounded-[22px] p-5 text-left clasra-transition flex items-center justify-between ${
                openAttendanceGroup === 'late'
                  ? 'bg-[var(--clasra-butter)] ring-2 ring-[#8c5d12]'
                  : 'bg-[var(--clasra-butter)]/90 hover:brightness-97'
              }`}
            >
              <div>
                <div className="text-xs font-semibold text-[#8c5d12]">Late</div>
                <div className="font-display text-3xl font-bold font-mono-num text-[#0f1117] mt-1">
                  {lateStudents.length}
                </div>
                <div className="text-[11px] text-[#6b5614] mt-0.5">
                  {pct(lateStudents.length)}% of class · Tap to view
                </div>
              </div>
              <Clock3 className="w-8 h-8 text-[#8c5d12]/80 shrink-0" />
            </button>

            <button
              type="button"
              onClick={() =>
                setOpenAttendanceGroup((g) => (g === 'absent_excused' ? null : 'absent_excused'))
              }
              className={`rounded-[22px] p-5 text-left clasra-transition flex items-center justify-between ${
                openAttendanceGroup === 'absent_excused'
                  ? 'bg-[#ffd9f5] ring-2 ring-[#9c2a6b]'
                  : 'bg-[#ffd9f5]/85 hover:brightness-97'
              }`}
            >
              <div>
                <div className="text-xs font-semibold text-[#7a1e53]">Absent / Excused</div>
                <div className="font-display text-3xl font-bold font-mono-num text-[#0f1117] mt-1">
                  {absentExcusedStudents.length}
                </div>
                <div className="text-[11px] text-[#661951] mt-0.5">
                  {pct(absentExcusedStudents.length)}% of class · Tap to view
                </div>
              </div>
              <UserX className="w-8 h-8 text-[#7a1e53]/80 shrink-0" />
            </button>
          </div>

          {openAttendanceGroup && (
            <div className="rounded-[20px] border border-[var(--clasra-line)] bg-[#fcfbfe] overflow-hidden">
              <div className="px-4 py-3 bg-[#f4f3fa] flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#0f1117]">
                  {openAttendanceGroup === 'present'
                    ? `Present Students (${presentStudents.length})`
                    : openAttendanceGroup === 'late'
                      ? `Late Students (${lateStudents.length})`
                      : `Absent / Excused Students (${absentExcusedStudents.length})`}
                </span>
                <button
                  type="button"
                  onClick={() => setOpenAttendanceGroup(null)}
                  className="text-xs font-semibold text-[#5a606d] hover:text-[#0f1117]"
                >
                  Close list
                </button>
              </div>
              {activeGroupList.length === 0 ? (
                <p className="p-5 text-center text-xs text-[#666b75]">
                  No students in this category right now.
                </p>
              ) : (
                <div className="divide-y divide-[#f0eef8] max-h-[360px] overflow-y-auto px-4">
                  {activeGroupList.map((st) => {
                    const current = statusOf(st.id);
                    const clsName = state.classes.find((c) => c.id === st.classId)?.name || st.classId;
                    return (
                      <div key={st.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-[#141517]">
                            {st.surname} {st.firstName}
                          </div>
                          <div className="text-xs font-mono-num text-[#8a909b]">
                            {clsName} · {st.admissionNumber}
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {(['present', 'late', 'absent', 'excused'] as AttendanceRecord['status'][]).map((s) => (
                            <button
                              key={s}
                              type="button"
                              onClick={() => onMarkAttendance(st.id, s)}
                              className={`px-3 py-1 rounded-full text-xs font-semibold capitalize clasra-transition ${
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
              )}
            </div>
          )}
        </section>
      </div>
    );
  }

  // --- COMMS MODE ---
  const daytimeNow = isDaytimeInLagos(new Date().toISOString());
  const channelCards = [
    { key: 'whatsapp', label: 'WhatsApp', icon: MessageSquare },
    { key: 'termii', label: 'SMS', icon: Send },
    { key: 'resend', label: 'Email', icon: Mail },
  ];

  return (
    <div className="space-y-6">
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
      <section className="clasra-kpi rounded-[26px] bg-[#f1ebff] border-[#dcd1fa] p-5 sm:p-6 space-y-4">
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
      <section className="clasra-card rounded-[26px] p-5 sm:p-6 space-y-4">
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
