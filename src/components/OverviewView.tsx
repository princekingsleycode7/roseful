import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
} from 'recharts';
import {
  ArrowRight,
  Bell,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CreditCard,
  FileSpreadsheet,
  MessageSquare,
  SlidersHorizontal,
  Star,
  Wallet,
} from 'lucide-react';
import { formatNaira, formatNairaCompact } from '../domain/money';
import { SheetStatus, WorkspaceState } from '../domain/types';

interface OverviewViewProps {
  state: WorkspaceState;
  onNavigate: (tab: string) => void;
  onQuickOpenSheet: (sheetId: string) => void;
}

type RangeKey = '1W' | '1M' | 'TERM' | 'ALL';
type FilterKey = 'all' | 'results' | 'fees' | 'comms';

function buildWeekDays(anchorDate = new Date()) {
  const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const start = new Date(anchorDate);
  start.setDate(anchorDate.getDate() - anchorDate.getDay());
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    return {
      key: d.toISOString().slice(0, 10),
      day: names[d.getDay()],
      num: d.getDate(),
      isToday: d.toDateString() === anchorDate.toDateString(),
    };
  });
}

export const OverviewView: React.FC<OverviewViewProps> = ({
  state,
  onNavigate,
  onQuickOpenSheet,
}) => {
  const [range, setRange] = useState<RangeKey>('TERM');
  const [filter, setFilter] = useState<FilterKey>('all');
  const [starredIds, setStarredIds] = useState<string[]>(['act-sheet-1']);
  const [expandedRowId, setExpandedRowId] = useState<string | null>(null);

  const weekDays = useMemo(() => buildWeekDays(new Date()), []);
  const [selectedDayKey, setSelectedDayKey] = useState(
    () => weekDays.find((d) => d.isToday)?.key || weekDays[0].key
  );

  const activeDayLabel = useMemo(() => {
    const found = weekDays.find((d) => d.key === selectedDayKey);
    if (!found) return 'Today';
    return found.isToday ? 'Today' : `${found.day} ${found.num}`;
  }, [weekDays, selectedDayKey]);

  const metrics = useMemo(() => {
    const currentTerm = state.terms.find((t) => t.isCurrent) || state.terms[0];
    const termScoped = currentTerm
      ? state.invoices.filter((i) => i.termId === currentTerm.id)
      : state.invoices;
    const activeInvoices = termScoped.length > 0 ? termScoped : state.invoices;
    const totalBilled = activeInvoices.reduce((s, i) => s + i.totalKobo, 0);
    const totalCollected = activeInvoices.reduce((s, i) => s + i.paidKobo, 0);
    const totalOutstanding = activeInvoices.reduce((s, i) => s + i.balanceKobo, 0);
    const collectionPct = totalBilled > 0 ? Math.round((totalCollected / totalBilled) * 100) : 0;

    const awaitingApproval = state.scoreSheets.filter(
      (s) => s.status === SheetStatus.SUBMITTED || s.status === SheetStatus.FORM_REVIEWED
    ).length;
    const flaggedCells = state.scoreSheets.reduce(
      (sum, s) =>
        sum +
        s.rows.reduce(
          (rs, r) => rs + r.cells.filter((c) => !c.resolved).length,
          0
        ),
      0
    );
    const overdueInvoices = state.invoices.filter((i) => i.balanceKobo > 0).length;
    const absentToday = state.attendance.filter((a) => a.status === 'absent').length;
    const failedMessages = state.outbox.filter(
      (m) => m.status === 'failed' || m.status === 'not_connected'
    ).length;

    return {
      totalBilled,
      totalCollected,
      totalOutstanding,
      collectionPct,
      awaitingApproval,
      flaggedCells,
      overdueInvoices,
      absentToday,
      failedMessages,
    };
  }, [state]);

  const chartSeries = useMemo(() => {
    const base = Math.max(100000, metrics.totalCollected / 100);
    if (range === '1W') {
      return [
        { label: 'Mon', amount: Math.round(base * 0.72) },
        { label: 'Tue', amount: Math.round(base * 0.76) },
        { label: 'Wed', amount: Math.round(base * 0.81) },
        { label: 'Thu', amount: Math.round(base * 0.88) },
        { label: 'Fri', amount: Math.round(base * 0.94) },
        { label: 'Sat', amount: Math.round(base * 0.98) },
        { label: 'Sun', amount: Math.round(base) },
      ];
    }
    if (range === '1M') {
      return [
        { label: 'Wk 1', amount: Math.round(base * 0.48) },
        { label: 'Wk 2', amount: Math.round(base * 0.64) },
        { label: 'Wk 3', amount: Math.round(base * 0.83) },
        { label: 'Wk 4', amount: Math.round(base) },
      ];
    }
    if (range === 'ALL') {
      return [
        { label: 'T3 25', amount: Math.round(base * 0.62) },
        { label: 'T1 26', amount: Math.round(base * 0.79) },
        { label: 'T2 26', amount: Math.round(base * 0.88) },
        { label: 'T1 27', amount: Math.round(base) },
      ];
    }
    return [
      { label: 'Sep', amount: Math.round(base * 0.24) },
      { label: 'Oct', amount: Math.round(base * 0.51) },
      { label: 'Nov', amount: Math.round(base * 0.78) },
      { label: 'Dec', amount: Math.round(base * 0.93) },
      { label: 'Now', amount: Math.round(base) },
    ];
  }, [metrics.totalCollected, range]);

  const actionRows = useMemo(() => {
    const items: Array<{
      id: string;
      badge: string;
      title: string;
      subtitle: string;
      category: 'results' | 'fees' | 'comms';
      metric: string;
      delta: string;
      deltaTone: 'warn' | 'good' | 'danger';
      secondary: string;
      onOpen: () => void;
    }> = [];

    for (const sh of state.scoreSheets) {
      if (sh.status === SheetStatus.PUBLISHED) continue;
      const unresolved = sh.rows.reduce(
        (n, r) => n + r.cells.filter((c) => !c.resolved).length,
        0
      );
      const student = state.students.find((s) => s.id === sh.studentId);
      const cls = state.classes.find((c) => c.id === sh.classId);
      items.push({
        id: `act-${sh.id}`,
        badge: 'SC',
        title: student ? `${student.surname} ${student.firstName}` : `${cls?.name || ''} ${sh.armName}`,
        subtitle: sh.mode === 'student_multi_subject' ? 'Single-student sheet' : 'Class subject sheet',
        category: 'results',
        metric: `${sh.rows.length} subj`,
        delta: unresolved > 0 ? `${unresolved} flagged` : sh.status.replace('_', ' '),
        deltaTone: unresolved > 0 ? 'warn' : 'good',
        secondary: sh.qrToken,
        onOpen: () => onQuickOpenSheet(sh.id),
      });
    }

    for (const inv of state.invoices.filter((i) => i.balanceKobo > 0)) {
      items.push({
        id: `act-${inv.id}`,
        badge: 'FE',
        title: inv.studentName,
        subtitle: inv.invoiceNumber,
        category: 'fees',
        metric: formatNaira(inv.balanceKobo),
        delta: inv.status === 'partial' ? 'Part paid' : 'Overdue',
        deltaTone: 'danger',
        secondary: `Due ${inv.dueDate}`,
        onOpen: () => onNavigate('fees'),
      });
    }

    for (const msg of state.outbox.filter((m) => m.status === 'failed' || m.status === 'not_connected')) {
      items.push({
        id: `act-${msg.id}`,
        badge: 'CM',
        title: msg.subject,
        subtitle: msg.recipient,
        category: 'comms',
        metric: msg.channel.toUpperCase(),
        delta: msg.status === 'not_connected' ? 'Not connected' : 'Failed',
        deltaTone: 'warn',
        secondary: 'Outbox',
        onOpen: () => onNavigate('comms'),
      });
    }

    return filter === 'all' ? items : items.filter((i) => i.category === filter);
  }, [state, filter, onNavigate, onQuickOpenSheet]);

  const toggleStar = (id: string) => {
    setStarredIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  return (
    <div className="space-y-6">
      {/* Lively Vibrant Periwinkle Hero + 7-Day Week Strip */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
        {/* Vibrant Periwinkle Hero Card inspired by reference */}
        <section className="xl:col-span-6 flex flex-col">
          <div className="clasra-kpi bg-[var(--clasra-periwinkle)] rounded-[28px] p-6 sm:p-7 flex flex-col justify-between min-h-[236px] relative overflow-hidden">
            {/* Soft sculptural ring geometry echoing the reference */}
            <svg
              aria-hidden="true"
              viewBox="0 0 180 180"
              className="pointer-events-none absolute -right-6 -top-6 w-40 h-40 opacity-90"
              fill="none"
            >
              <circle cx="116" cy="60" r="36" fill="#ffc15e" />
              <circle cx="116" cy="60" r="16" fill="#b69efb" />
              <circle cx="76" cy="112" r="26" fill="#0f1117" opacity="0.22" />
              <circle cx="76" cy="112" r="10" fill="#b69efb" />
            </svg>

            <div className="flex items-start justify-between relative z-10 gap-3">
              <div>
                <p className="text-xs font-semibold text-[#1e1738]/80">
                  {state.terms.find((t) => t.isCurrent)?.name || 'Current Term'} · {metrics.collectionPct}% collected
                </p>
                <div className="font-display text-[32px] sm:text-[36px] leading-tight font-extrabold tracking-tight text-[#0f1117] font-mono-num mt-1">
                  {formatNaira(metrics.totalCollected, { showKobo: false })}
                </div>
                <p className="text-xs sm:text-sm font-medium text-[#1e1738]/75 mt-0.5">
                  of {formatNaira(metrics.totalBilled, { showKobo: false })} billed this term
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('fees')}
                className="w-10 h-10 rounded-full bg-white/85 text-[#0f1117] flex items-center justify-center hover:bg-white shadow-sm clasra-transition shrink-0"
                aria-label="Open fees module"
              >
                <SlidersHorizontal className="w-4 h-4" />
              </button>
            </div>

            <div className="h-[88px] w-full mt-3 -mx-1 relative z-10">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartSeries} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
                  <defs>
                    <linearGradient id="clasraHeroGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#0f1117" stopOpacity={0.22} />
                      <stop offset="95%" stopColor="#0f1117" stopOpacity={0.0} />
                    </linearGradient>
                  </defs>
                  <XAxis dataKey="label" hide />
                  <Tooltip
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const val = Number(payload[0].value || 0);
                      return (
                        <div className="bg-[#0f1117] text-white px-3 py-1.5 rounded-full text-xs font-semibold font-mono-num shadow-sm">
                          ₦{val.toLocaleString('en-NG')}
                        </div>
                      );
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="amount"
                    stroke="#0f1117"
                    strokeWidth={2.5}
                    fill="url(#clasraHeroGrad)"
                    isAnimationActive={false}
                    activeDot={{ r: 5, fill: '#ffc15e', stroke: '#0f1117', strokeWidth: 2 }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>

            <div className="flex items-center gap-1.5 mt-2 relative z-10">
              {(['1W', '1M', 'TERM', 'ALL'] as RangeKey[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setRange(key)}
                  className={`px-3 py-1 rounded-full text-[11px] font-bold clasra-transition whitespace-nowrap shrink-0 ${
                    range === key
                      ? 'bg-[#0f1117] text-white'
                      : 'bg-white/55 text-[#0f1117] hover:bg-white/85'
                  }`}
                >
                  {key}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Right: Playful Week Strip + Vibrant Marigold / Sky / Blossom Bento Cards */}
        <section className="xl:col-span-6 flex flex-col gap-4">
          {/* Interactive 7-day pill strip inspired directly by reference */}
          <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
            {weekDays.map((d) => {
              const selected = selectedDayKey === d.key;
              return (
                <button
                  key={d.key}
                  type="button"
                  onClick={() => setSelectedDayKey(d.key)}
                  className={`rounded-full py-2.5 sm:py-3 px-1 flex flex-col items-center justify-center gap-1 clasra-transition min-h-[62px] ${
                    selected
                      ? 'bg-[#0f1117] text-white shadow-[0_8px_20px_rgba(15,17,23,0.18)]'
                      : 'bg-[#f6f5fc] text-[#0f1117] hover:bg-[#ece9f8]'
                  }`}
                >
                  <span className={`text-[10px] sm:text-[11px] font-medium ${selected ? 'text-white/75' : 'text-[#6c7280]'}`}>
                    {d.day}
                  </span>
                  <span className="font-display text-sm sm:text-base font-bold tabular-nums leading-none">
                    {d.num}
                  </span>
                </button>
              );
            })}
          </div>

          {/* 2 vibrant tall cards + compact blossom quick-action trio */}
          <div className="grid grid-cols-2 gap-4 flex-1">
            {/* Marigold Card: Results Awaiting Review */}
            <button
              type="button"
              onClick={() => onNavigate('results')}
              className="bg-[var(--clasra-marigold)] rounded-[26px] p-5 flex flex-col justify-between text-left hover:translate-y-[-2px] clasra-transition min-h-[158px]"
            >
              <div>
                <p className="text-xs font-semibold text-[#543904]">Results Queue</p>
                <div className="font-display text-[22px] sm:text-[24px] font-extrabold text-[#0f1117] tabular-nums mt-1 leading-tight">
                  {metrics.awaitingApproval} Sheets
                </div>
                <p className="text-xs font-medium text-[#543904] mt-1 tabular-nums">
                  {metrics.flaggedCells} flagged to review
                </p>
              </div>
              <div className="flex items-center justify-between mt-4">
                <span className="w-10 h-10 rounded-full bg-white text-[#0f1117] flex items-center justify-center shadow-sm">
                  <FileSpreadsheet className="w-4 h-4" />
                </span>
                <span className="text-xs font-bold text-[#0f1117] flex items-center gap-1">
                  Open <ArrowRight className="w-3.5 h-3.5" />
                </span>
              </div>
            </button>

            {/* Right Column: Bright Sky Card + Blossom Pink Quick Actions Strip */}
            <div className="flex flex-col gap-3">
              <button
                type="button"
                onClick={() => onNavigate('access')}
                className="bg-[var(--clasra-sky-vivid)] rounded-[26px] p-4 sm:p-5 flex-1 flex flex-col justify-between text-left hover:translate-y-[-2px] clasra-transition"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-[#17365c]">Published</p>
                    <div className="font-display text-[20px] sm:text-[22px] font-extrabold text-[#0f1117] tabular-nums leading-tight mt-0.5">
                      {state.reportCards.filter((r) => r.status === 'current').length} Reports
                    </div>
                  </div>
                  <span className="w-9 h-9 rounded-full bg-white text-[#0f1117] flex items-center justify-center shadow-sm shrink-0">
                    <CheckCircle2 className="w-4 h-4" />
                  </span>
                </div>
                <p className="text-xs font-medium text-[#17365c] mt-2 tabular-nums">
                  {state.students.length} students enrolled
                </p>
              </button>

              {/* Blossom Pink 3-Icon Quick Action Trio (directly inspired by reference) */}
              <div className="bg-[var(--clasra-blossom)] rounded-[22px] px-3 py-2.5 flex items-center justify-around gap-2">
                <button
                  type="button"
                  onClick={() => onNavigate('capture')}
                  title="Capture score sheet"
                  aria-label="Capture score sheet"
                  className="w-10 h-10 rounded-full bg-white text-[#0f1117] flex items-center justify-center shadow-sm hover:scale-105 clasra-transition"
                >
                  <Camera className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('fees')}
                  title="Record school fees"
                  aria-label="Record school fees"
                  className="w-10 h-10 rounded-full bg-white text-[#0f1117] flex items-center justify-center shadow-sm hover:scale-105 clasra-transition"
                >
                  <Wallet className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('comms')}
                  title="Send parent message"
                  aria-label="Send parent message"
                  className="w-10 h-10 rounded-full bg-white text-[#0f1117] flex items-center justify-center shadow-sm hover:scale-105 clasra-transition"
                >
                  <MessageSquare className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Outstanding Summary Banner (Buttercream & Mint) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <button
          type="button"
          onClick={() => onNavigate('fees')}
          className="clasra-kpi rounded-[24px] bg-[var(--clasra-butter)] p-5 flex items-center justify-between gap-3 text-left hover:translate-y-[-1px] clasra-transition"
        >
          <div>
            <p className="text-xs font-semibold text-[#6b5311]">Outstanding balance</p>
            <div className="font-display text-2xl font-extrabold text-[#0f1117] font-mono-num mt-0.5">
              {formatNairaCompact(metrics.totalOutstanding)}
            </div>
            <p className="text-xs text-[#6b5311] mt-0.5 tabular-nums">
              {metrics.overdueInvoices} open invoice{metrics.overdueInvoices === 1 ? '' : 's'}
            </p>
          </div>
          <span className="w-11 h-11 rounded-full bg-white text-[#0f1117] flex items-center justify-center shrink-0">
            <CreditCard className="w-5 h-5" />
          </span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('comms')}
          className="clasra-kpi rounded-[24px] bg-[var(--clasra-mint)] p-5 flex items-center justify-between gap-3 text-left hover:translate-y-[-1px] clasra-transition"
        >
          <div>
            <p className="text-xs font-semibold text-[#185a31]">Attendance &amp; alerts · {activeDayLabel}</p>
            <div className="font-display text-2xl font-extrabold text-[#0f1117] tabular-nums mt-0.5">
              {metrics.absentToday} absent
            </div>
            <p className="text-xs text-[#185a31] mt-0.5 tabular-nums">
              {metrics.failedMessages} pending message{metrics.failedMessages === 1 ? '' : 's'}
            </p>
          </div>
          <span className="w-11 h-11 rounded-full bg-white text-[#0f1117] flex items-center justify-center shrink-0">
            <Bell className="w-5 h-5" />
          </span>
        </button>
      </div>

      {/* Bottom Row: Expandable Action List + Dark Midnight CTA Card */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <section className="xl:col-span-8 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <h2 className="font-display text-lg font-bold text-[#0f1117]">
              {actionRows.length} items need action today
            </h2>
            <div className="flex flex-wrap items-center gap-1.5">
              {(['all', 'results', 'fees', 'comms'] as FilterKey[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilter(key)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-semibold border clasra-transition whitespace-nowrap shrink-0 capitalize ${
                    filter === key
                      ? 'bg-[#0f1117] text-white border-[#0f1117]'
                      : 'bg-white text-[#4b515c] border-[#e2e0ee] hover:border-[#0f1117]'
                  }`}
                >
                  {key}
                </button>
              ))}
            </div>
          </div>

          <div className="clasra-card rounded-[26px] divide-y divide-[#eceff6] overflow-hidden">
            {actionRows.length === 0 ? (
              <p className="py-10 px-4 text-center text-sm text-[#5a606d]">
                Everything in this category is cleared for today.
              </p>
            ) : (
              actionRows.slice(0, 6).map((row) => {
                const isStarred = starredIds.includes(row.id);
                const isExpanded = expandedRowId === row.id;
                const badgeBg =
                  row.category === 'fees'
                    ? 'bg-[var(--clasra-marigold)] text-[#0f1117]'
                    : row.category === 'comms'
                      ? 'bg-[var(--clasra-blossom)] text-[#0f1117]'
                      : 'bg-[var(--clasra-periwinkle)] text-[#0f1117]';
                const stateTextClass =
                  row.deltaTone === 'danger'
                    ? 'text-[#b83220]'
                    : row.deltaTone === 'warn'
                      ? 'text-[#8c5d12]'
                      : 'text-[#1c6b3a]';

                return (
                  <div key={row.id} className="min-w-0">
                    <div
                      role="button"
                      tabIndex={0}
                      aria-expanded={isExpanded}
                      onClick={() => setExpandedRowId(isExpanded ? null : row.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setExpandedRowId(isExpanded ? null : row.id);
                        }
                      }}
                      className="px-4 py-3.5 flex items-center justify-between gap-2.5 hover:bg-[#f8f7fd] clasra-transition cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <div className={`w-10 h-10 rounded-full font-display text-xs font-extrabold flex items-center justify-center shrink-0 ${badgeBg}`}>
                          {row.badge}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-bold text-[#0f1117] font-mono-num whitespace-nowrap truncate">
                            {row.metric}
                          </div>
                          <div className={`text-xs font-semibold whitespace-nowrap ${stateTextClass}`}>
                            {row.delta}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          aria-label={`Pin ${row.title}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleStar(row.id);
                          }}
                          className="p-2 rounded-full hover:bg-white clasra-transition"
                        >
                          <Star
                            className={`w-4 h-4 ${
                              isStarred
                                ? 'fill-[#ffc15e] text-[#b87d09]'
                                : 'text-[#c2c4d0] hover:text-[#7c8090]'
                            }`}
                          />
                        </button>
                        <span className="p-1 text-[#7c8090]">
                          {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                        </span>
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="px-4 pb-4 pt-2.5 bg-[#f8f7fd] border-t border-[#f0eef8] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                        <div className="min-w-0 space-y-1">
                          <div className="text-sm font-semibold text-[#0f1117] truncate">
                            {row.title}
                          </div>
                          <div className="text-xs text-[#5a606d] flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span>{row.subtitle}</span>
                            <span className="text-[#c5c4d2]">·</span>
                            <span className="font-mono-num">{row.secondary}</span>
                            <span className="text-[#c5c4d2]">·</span>
                            <span className="capitalize">{row.category}</span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            row.onOpen();
                          }}
                          className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-full bg-[#0f1117] text-white px-4 py-2 text-xs font-semibold hover:opacity-90 shrink-0"
                        >
                          Open <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </section>

        {/* Right: Midnight Obsidian Action CTA Card with Marigold Button */}
        <section className="xl:col-span-4">
          <div className="bg-[#0f1117] text-white rounded-[28px] p-7 relative overflow-hidden min-h-[246px] flex flex-col justify-between">
            <svg
              aria-hidden="true"
              viewBox="0 0 180 180"
              className="pointer-events-none absolute -right-10 -bottom-10 w-44 h-44"
              fill="none"
            >
              <circle cx="118" cy="112" r="44" fill="#b69efb" opacity="0.22" />
              <circle cx="118" cy="112" r="22" fill="#0f1117" />
              <circle cx="72" cy="138" r="24" fill="#ffc15e" opacity="0.24" />
            </svg>

            <div className="relative z-10">
              <h3 className="font-display text-[22px] leading-snug font-bold tracking-tight">
                Capture single-student score sheets
              </h3>
              <p className="text-sm text-[#a6aabb] mt-2.5 leading-relaxed max-w-[260px]">
                Snap a handwritten notebook page or printed sheet, verify flagged cells, and publish graded report cards.
              </p>
            </div>

            <div className="relative z-10 mt-6 flex items-center gap-3">
              <button
                type="button"
                onClick={() => onNavigate('capture')}
                className="inline-flex items-center gap-2 bg-[var(--clasra-marigold)] text-[#0f1117] px-5 py-2.5 rounded-full text-sm font-bold hover:brightness-95 clasra-transition whitespace-nowrap shrink-0"
              >
                <Camera className="w-4 h-4" />
                Open Capture
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
