import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  CreditCard,
  Download,
  History,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  Unplug,
  X,
} from 'lucide-react';
import { addKobo, formatNaira, nairaToKobo } from '../domain/money';
import { buildStudentInvoice, reconcileTransactions } from '../domain/fees';
import { formatLagosDateTime, formatLagosShortDate } from '../domain/access';
import {
  AccessMode,
  AccessRule,
  AppRole,
  FeeItem,
  FeeStructure,
  Invoice,
  PaymentRecord,
  WorkspaceState,
} from '../domain/types';
import { apiFetch } from '../lib/authClient';

interface FeesViewProps {
  state: WorkspaceState;
  role: AppRole;
  paystackConnected: boolean;
  onAddInvoice: (inv: Invoice) => void;
  onSyncInvoices?: (nextInvoices: Invoice[], summary: string) => void;
  onUpsertFeeStructure: (structure: FeeStructure) => void;
  onDeleteFeeStructure: (structureId: string) => void;
  onUpdateAccessRule?: (rule: AccessRule) => void;
  onAdjustInvoice?: (invoiceId: string, discountKobo: number, arrearsKobo: number, reason: string) => void;
  onRecordPayment: (invoiceId: string, amountKobo: number, method: PaymentRecord['method'], reference: string, evidenceNote: string) => void;
  onReverseLedger: (entryId: string, reason: string) => void;
  onOpenStudent?: (studentId: string) => void;
}

interface DraftItem {
  id: string;
  label: string;
  amountNaira: string;
  isOptional: boolean;
}

const DEFAULT_FEE_ITEMS: DraftItem[] = [
  { id: 'item-tuition', label: 'Tuition Fee', amountNaira: '85000', isOptional: false },
  { id: 'item-pta', label: 'PTA Levy', amountNaira: '5000', isOptional: false },
  { id: 'item-exam', label: 'Examination & Materials', amountNaira: '10000', isOptional: false },
];

export const FeesView: React.FC<FeesViewProps> = ({
  state,
  role,
  paystackConnected,
  onAddInvoice,
  onSyncInvoices,
  onUpsertFeeStructure,
  onDeleteFeeStructure,
  onUpdateAccessRule,
  onAdjustInvoice,
  onRecordPayment,
  onReverseLedger,
  onOpenStudent,
}) => {
  const canManageFees =
    role === AppRole.OWNER ||
    role === AppRole.PRINCIPAL ||
    role === AppRole.ADMIN_OFFICER ||
    role === AppRole.BURSAR;

  const currentTermId = state.terms.find((t) => t.isCurrent)?.id || state.terms[0]?.id || 'all';
  const [selectedTermId, setSelectedTermId] = useState<string>(currentTermId);

  // Scoped invoices for accurate per-term calculations
  const termInvoices = useMemo(
    () =>
      selectedTermId === 'all'
        ? state.invoices
        : state.invoices.filter((i) => i.termId === selectedTermId),
    [state.invoices, selectedTermId]
  );

  const termStructures = useMemo(
    () =>
      selectedTermId === 'all'
        ? state.feeStructures
        : state.feeStructures.filter((f) => f.termId === selectedTermId),
    [state.feeStructures, selectedTermId]
  );

  const termPayments = useMemo(() => {
    const invIds = new Set(termInvoices.map((i) => i.id));
    return state.payments.filter((p) => invIds.has(p.invoiceId));
  }, [state.payments, termInvoices]);

  const totals = useMemo(() => {
    const billed = termInvoices.reduce((s, i) => addKobo(s, i.totalKobo), 0);
    const collected = termInvoices.reduce((s, i) => addKobo(s, i.paidKobo), 0);
    const balance = termInvoices.reduce((s, i) => addKobo(s, i.balanceKobo), 0);
    const discount = termInvoices.reduce((s, i) => addKobo(s, i.discountKobo), 0);
    const credit = termInvoices.reduce((s, i) => addKobo(s, i.creditKobo), 0);
    const paidCount = termInvoices.filter((i) => i.status === 'paid').length;
    const partialCount = termInvoices.filter((i) => i.status === 'partial').length;
    const unpaidCount = termInvoices.filter((i) => i.balanceKobo > 0 && i.paidKobo === 0).length;
    const pct = billed > 0 ? Math.round((collected / billed) * 100) : 0;
    return { billed, collected, balance, discount, credit, paidCount, partialCount, unpaidCount, pct };
  }, [termInvoices]);

  // Payment recording state
  const [payInvId, setPayInvId] = useState(
    () => termInvoices.find((i) => i.balanceKobo > 0)?.id || termInvoices[0]?.id || ''
  );
  const [payNaira, setPayNaira] = useState('25000');
  const [payMethod, setPayMethod] = useState<PaymentRecord['method']>('bank_teller');
  const [payRef, setPayRef] = useState(`TLR-${Date.now().toString().slice(-6)}`);
  const [payEvidence, setPayEvidence] = useState('');
  const [notice, setNotice] = useState('');
  const [paystackMsg, setPaystackMsg] = useState('');

  // Fee Structure Editor state
  const [showStructureForm, setShowStructureForm] = useState(false);
  const [editingStructureId, setEditingStructureId] = useState<string | null>(null);
  const [fsTermId, setFsTermId] = useState(currentTermId === 'all' ? state.terms[0]?.id || '' : currentTermId);
  const [fsClassId, setFsClassId] = useState('all');
  const [fsName, setFsName] = useState('');
  const [fsDueDate, setFsDueDate] = useState('2027-01-31');
  const [fsItems, setFsItems] = useState<DraftItem[]>(DEFAULT_FEE_ITEMS);

  // Result Checker Fee Editor state (for selected term)
  const termAccessRule = useMemo(
    () =>
      state.accessRules.find((r) => r.termId === selectedTermId) ||
      state.accessRules[0] ||
      null,
    [state.accessRules, selectedTermId]
  );
  const [checkerMode, setCheckerMode] = useState<AccessMode>(termAccessRule?.mode || AccessMode.FREE);
  const [checkerPriceNaira, setCheckerPriceNaira] = useState(
    String(((termAccessRule?.priceKobo ?? 250000) / 100))
  );
  const [checkerFeeHold, setCheckerFeeHold] = useState<boolean>(termAccessRule?.enforceFeeHold ?? true);

  useEffect(() => {
    if (termAccessRule) {
      setCheckerMode(termAccessRule.mode);
      setCheckerPriceNaira(String((termAccessRule.priceKobo ?? 0) / 100));
      setCheckerFeeHold(Boolean(termAccessRule.enforceFeeHold));
    }
  }, [termAccessRule?.id, termAccessRule?.mode, termAccessRule?.priceKobo, termAccessRule?.enforceFeeHold]);

  // Invoice search, status filter, expanded history & adjustment state
  const [invoiceSearch, setInvoiceSearch] = useState('');
  const [invoiceStatusFilter, setInvoiceStatusFilter] = useState<'all' | 'owing' | 'partial' | 'paid'>('all');
  const [expandedInvoiceId, setExpandedInvoiceId] = useState<string | null>(null);
  const [showAllInvoices, setShowAllInvoices] = useState(false);
  const [adjustingInvoice, setAdjustingInvoice] = useState<Invoice | null>(null);
  const [adjDiscountNaira, setAdjDiscountNaira] = useState('0');
  const [adjArrearsNaira, setAdjArrearsNaira] = useState('0');
  const [adjReason, setAdjReason] = useState('');

  const activePayInvoice = termInvoices.some((i) => i.id === payInvId)
    ? payInvId
    : termInvoices.find((i) => i.balanceKobo > 0)?.id || termInvoices[0]?.id || '';

  const filteredInvoices = useMemo(() => {
    const q = invoiceSearch.trim().toLowerCase();
    return termInvoices.filter((i) => {
      if (invoiceStatusFilter === 'paid' && i.balanceKobo > 0) return false;
      if (invoiceStatusFilter === 'partial' && !(i.balanceKobo > 0 && i.paidKobo > 0)) return false;
      if (invoiceStatusFilter === 'owing' && i.balanceKobo <= 0) return false;
      if (!q) return true;
      return (
        i.studentName.toLowerCase().includes(q) ||
        i.invoiceNumber.toLowerCase().includes(q) ||
        i.admissionNumber.toLowerCase().includes(q)
      );
    });
  }, [termInvoices, invoiceSearch, invoiceStatusFilter]);

  const visibleInvoices = showAllInvoices ? filteredInvoices : filteredInvoices.slice(0, 25);

  const reconciliation = useMemo(() => {
    const providerTxs = termPayments
      .filter((p) => p.method === 'paystack')
      .map((p) => ({ reference: p.providerReference, amountKobo: p.amountKobo }));
    return reconcileTransactions(providerTxs, state.ledgerEntries);
  }, [termPayments, state.ledgerEntries]);

  const draftTotals = useMemo(() => {
    let mandatoryKobo = 0;
    let optionalKobo = 0;
    for (const it of fsItems) {
      let amt = 0;
      try {
        amt = Math.max(0, nairaToKobo(it.amountNaira || '0'));
      } catch {
        amt = 0;
      }
      if (it.isOptional) optionalKobo = addKobo(optionalKobo, amt);
      else mandatoryKobo = addKobo(mandatoryKobo, amt);
    }
    return { mandatoryKobo, optionalKobo, allKobo: addKobo(mandatoryKobo, optionalKobo) };
  }, [fsItems]);

  const openNewStructure = () => {
    setEditingStructureId(null);
    setFsTermId(selectedTermId === 'all' ? currentTermId : selectedTermId);
    setFsClassId('all');
    setFsName('');
    setFsDueDate('2027-01-31');
    setFsItems(DEFAULT_FEE_ITEMS);
    setShowStructureForm(true);
  };

  const openEditStructure = (fs: FeeStructure) => {
    setEditingStructureId(fs.id);
    setFsTermId(fs.termId);
    setFsClassId(fs.classId || 'all');
    setFsName(fs.name);
    setFsDueDate(fs.dueDate);
    setFsItems(
      fs.items.map((it) => ({
        id: it.id,
        label: it.label,
        amountNaira: String(it.amountKobo / 100),
        isOptional: it.isOptional,
      }))
    );
    setShowStructureForm(true);
  };

  const handleSaveStructure = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedItems: FeeItem[] = fsItems
      .map((it, idx) => {
        let amountKobo = 0;
        try {
          amountKobo = Math.max(0, nairaToKobo(it.amountNaira || '0'));
        } catch {
          amountKobo = 0;
        }
        return {
          id: it.id || `item-${Date.now()}-${idx}`,
          label: it.label.trim(),
          amountKobo,
          isOptional: it.isOptional,
        };
      })
      .filter((it) => it.label.length > 0 && it.amountKobo > 0);

    if (cleanedItems.length === 0) {
      setNotice('Add at least one fee item with a positive Naira amount.');
      return;
    }

    const termLabel = state.terms.find((t) => t.id === fsTermId)?.name || 'Term';
    const classLabel =
      fsClassId === 'all' ? 'All Classes' : state.classes.find((c) => c.id === fsClassId)?.name || 'Class';
    const structure: FeeStructure = {
      id: editingStructureId || `fs-${Date.now()}`,
      schoolId: state.school.id,
      termId: fsTermId || currentTermId,
      classId: fsClassId,
      name: fsName.trim() || `${classLabel} ${termLabel} Fees`,
      dueDate: fsDueDate || '2027-01-31',
      items: cleanedItems,
    };

    onUpsertFeeStructure(structure);
    setShowStructureForm(false);
    setEditingStructureId(null);
    setNotice(`Saved fee structure "${structure.name}" (${formatNaira(draftTotals.mandatoryKobo, { showKobo: false })} mandatory per student).`);
  };

  const handleGenerateFromStructure = (structure: FeeStructure, syncUnpaid = false) => {
    const matchingStudents = state.students.filter(
      (s) => structure.classId === 'all' || !structure.classId || s.classId === structure.classId
    );
    if (matchingStudents.length === 0) {
      setNotice('No students match this fee structure class yet.');
      return;
    }

    let created = 0;
    let updated = 0;
    const nextInvoices = [...state.invoices];
    const nowIso = new Date().toISOString();

    for (const st of matchingStudents) {
      const existingIdx = nextInvoices.findIndex(
        (i) => i.studentId === st.id && i.termId === structure.termId
      );
      if (existingIdx >= 0) {
        if (syncUnpaid) {
          const existing = nextInvoices[existingIdx];
          const rebuilt = buildStudentInvoice({
            schoolId: state.school.id,
            student: st,
            structure,
            invoiceNumber: existing.invoiceNumber,
            discountKobo: existing.discountKobo,
            arrearsKobo: existing.arrearsKobo,
            nowIso,
          });
          const rawBal = rebuilt.totalKobo - existing.paidKobo;
          nextInvoices[existingIdx] = {
            ...rebuilt,
            id: existing.id,
            paidKobo: existing.paidKobo,
            balanceKobo: Math.max(0, rawBal),
            creditKobo: rawBal < 0 ? Math.abs(rawBal) : 0,
            status: rawBal <= 0 ? 'paid' : existing.paidKobo > 0 ? 'partial' : 'issued',
            createdAt: existing.createdAt,
          };
          updated++;
        }
        continue;
      }

      const inv = buildStudentInvoice({
        schoolId: state.school.id,
        student: st,
        structure,
        invoiceNumber: `INV-${new Date().getFullYear()}-${String(nextInvoices.length + 101).padStart(4, '0')}`,
        nowIso,
      });
      nextInvoices.unshift(inv);
      created++;
    }

    if (onSyncInvoices && (created > 0 || updated > 0)) {
      onSyncInvoices(
        nextInvoices,
        `Synced invoices for ${structure.name}: ${created} created, ${updated} updated`
      );
    } else if (!onSyncInvoices && created > 0) {
      nextInvoices.slice(0, created).forEach((inv) => onAddInvoice(inv));
    }
    setNotice(
      created > 0 || updated > 0
        ? `Synced "${structure.name}": ${created} new invoice(s) created${updated ? `, ${updated} recalculated` : ''}.`
        : `All ${matchingStudents.length} matching student(s) already have invoices for this term.`
    );
  };

  const handleSaveCheckerFee = () => {
    if (!onUpdateAccessRule || !termAccessRule) return;
    let priceKobo = 0;
    try {
      priceKobo = Math.max(0, nairaToKobo(checkerPriceNaira || '0'));
    } catch {
      setNotice('Enter a valid Naira amount for the result checker fee.');
      return;
    }
    onUpdateAccessRule({
      ...termAccessRule,
      termId: selectedTermId === 'all' ? termAccessRule.termId : selectedTermId,
      mode: checkerMode,
      priceKobo,
      enforceFeeHold: checkerFeeHold,
    });
    setNotice(
      `Updated result access fee: ${checkerMode === AccessMode.PAID ? formatNaira(priceKobo, { showKobo: false }) : checkerMode.replace('_', ' ')}.`
    );
  };

  const handleTryPaystack = async () => {
    setPaystackMsg('');
    try {
      const resp = await apiFetch('/api/payments/paystack/initialize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: state.school.email,
          amountKobo: nairaToKobo(payNaira || '0'),
          reference: `PSK-${Date.now()}`,
        }),
      });
      const json = await resp.json();
      if (!resp.ok) {
        setPaystackMsg(json.error || 'Paystack is not connected.');
        return;
      }
      setPaystackMsg(`Paystack transaction initialized: ${json.data?.reference || 'OK'}`);
    } catch (err) {
      setPaystackMsg(err instanceof Error ? err.message : 'Paystack request failed');
    }
  };

  const handleDownloadReceipt = async (payment: PaymentRecord) => {
    const invoice = state.invoices.find((i) => i.id === payment.invoiceId);
    if (!invoice) return;
    const resp = await apiFetch('/api/pdf/receipt', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ school: state.school, invoice, payment }),
    });
    if (!resp.ok) return;
    const blob = await resp.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `receipt-${payment.receiptNumber || payment.providerReference}.pdf`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const selectedTermLabel =
    selectedTermId === 'all'
      ? 'All Terms'
      : state.terms.find((t) => t.id === selectedTermId)?.name || 'Selected Term';

  return (
    <div className="space-y-6">
      {/* Per-Term Filter Header */}
      <div className="clasra-card rounded-[24px] p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-xs font-semibold text-[#5a606d]">Calculating totals for</div>
          <div className="font-display text-lg font-bold text-[#0f1117]">
            {selectedTermLabel} · {termInvoices.length} invoice(s)
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter fees by term"
            value={selectedTermId}
            onChange={(e) => setSelectedTermId(e.target.value)}
            className="rounded-full border border-[#d3d7e5] bg-[#f8f9fd] px-4 py-2 text-xs font-semibold text-[#0f1117]"
          >
            {state.terms.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} {t.isCurrent ? '(Current)' : ''}
              </option>
            ))}
            <option value="all">All Terms</option>
          </select>
          {canManageFees && (
            <button
              type="button"
              onClick={openNewStructure}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#0f1117] text-white px-4 py-2 text-xs font-semibold hover:opacity-90"
            >
              <Plus className="w-3.5 h-3.5" /> Set Term Fees
            </button>
          )}
        </div>
      </div>

      {/* Per-Term KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
        <div className="clasra-kpi rounded-[22px] bg-[var(--clasra-sky)] p-4 sm:p-5">
          <div className="text-xs font-semibold text-[#3f506b]">Total Billed</div>
          <div className="font-display text-xl sm:text-2xl font-bold text-[#141517] font-mono-num mt-1">
            {formatNaira(totals.billed, { showKobo: false })}
          </div>
          <div className="text-[11px] text-[#3f506b] mt-1">
            Discounts: {formatNaira(totals.discount, { showKobo: false })}
          </div>
        </div>
        <div className="clasra-kpi rounded-[22px] bg-[var(--clasra-mint)] p-4 sm:p-5">
          <div className="text-xs font-semibold text-[#2a5438]">Collected ({totals.pct}%)</div>
          <div className="font-display text-xl sm:text-2xl font-bold text-[#141517] font-mono-num mt-1">
            {formatNaira(totals.collected, { showKobo: false })}
          </div>
          <div className="text-[11px] text-[#2a5438] mt-1">
            {totals.paidCount} paid · {totals.partialCount} partial
          </div>
        </div>
        <div className="clasra-kpi rounded-[22px] bg-[var(--clasra-butter)] p-4 sm:p-5">
          <div className="text-xs font-semibold text-[#5f4a0c]">Outstanding Balance</div>
          <div className="font-display text-xl sm:text-2xl font-bold text-[#141517] font-mono-num mt-1">
            {formatNaira(totals.balance, { showKobo: false })}
          </div>
          <div className="text-[11px] text-[#5f4a0c] mt-1">
            {totals.unpaidCount} unpaid invoice(s)
          </div>
        </div>
        <div className="clasra-kpi rounded-[22px] bg-[var(--clasra-lavender)] p-4 sm:p-5">
          <div className="text-xs font-semibold text-[#483a6d]">Overpayment Credits</div>
          <div className="font-display text-xl sm:text-2xl font-bold text-[#141517] font-mono-num mt-1">
            {formatNaira(totals.credit, { showKobo: false })}
          </div>
          <div className="text-[11px] text-[#483a6d] mt-1">
            {termPayments.length} payment(s) posted
          </div>
        </div>
      </div>

      {notice && (
        <div className="rounded-2xl bg-[var(--clasra-mint)] px-4 py-3 text-sm text-[#1c6b3a] flex items-center justify-between gap-2">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice('')} aria-label="Dismiss notice">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Fee Structure & Term Payment Settings */}
      <section className="clasra-card rounded-[26px] p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#eceff6]">
          <div>
            <h2 className="font-display text-lg font-bold text-[#141517]">
              Fee Structures &amp; Payable Items ({selectedTermLabel})
            </h2>
            <p className="text-xs text-[#5a606d] mt-0.5">
              Set tuition, levies, exam fees, PTA, or optional items per class and term. Syncing recalculates invoices accurately in integer kobo.
            </p>
          </div>
          {canManageFees && !showStructureForm && (
            <button
              type="button"
              onClick={openNewStructure}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#cfd4e3] bg-[#f8f9fd] px-4 py-2 text-xs font-semibold text-[#0f1117] hover:bg-[#eef0f8]"
            >
              <Plus className="w-3.5 h-3.5" /> Add fee schedule
            </button>
          )}
        </div>

        {/* Create / Edit Fee Structure Form */}
        {canManageFees && showStructureForm && (
          <form
            onSubmit={handleSaveStructure}
            className="rounded-[22px] bg-[#f8f7fc] border border-[#e3dbfb] p-4 sm:p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#0f1117]">
                {editingStructureId ? 'Edit Fee Structure' : 'New Term Fee Structure'}
              </h3>
              <button
                type="button"
                onClick={() => setShowStructureForm(false)}
                className="text-xs font-semibold text-[#5a606d] hover:text-[#0f1117]"
              >
                Cancel
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <label className="block text-xs font-semibold text-[#342f49]">
                Term
                <select
                  value={fsTermId}
                  onChange={(e) => setFsTermId(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#dcd6f2] bg-white px-3 py-2 text-xs font-semibold"
                >
                  {state.terms.map((t) => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </select>
              </label>

              <label className="block text-xs font-semibold text-[#342f49]">
                Class Scope
                <select
                  value={fsClassId}
                  onChange={(e) => setFsClassId(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#dcd6f2] bg-white px-3 py-2 text-xs font-semibold"
                >
                  <option value="all">All Classes</option>
                  {state.classes.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </label>

              <label className="block text-xs font-semibold text-[#342f49]">
                Schedule Name
                <input
                  type="text"
                  value={fsName}
                  onChange={(e) => setFsName(e.target.value)}
                  placeholder="e.g. SS2 First Term Fees"
                  className="mt-1 w-full rounded-xl border border-[#dcd6f2] bg-white px-3 py-2 text-xs"
                />
              </label>

              <label className="block text-xs font-semibold text-[#342f49]">
                Due Date
                <input
                  type="date"
                  value={fsDueDate}
                  onChange={(e) => setFsDueDate(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#dcd6f2] bg-white px-3 py-2 text-xs"
                />
              </label>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#0f1117]">Fee Items (in Naira ₦)</span>
                <button
                  type="button"
                  onClick={() =>
                    setFsItems((prev) => [
                      ...prev,
                      { id: `item-${Date.now()}`, label: '', amountNaira: '', isOptional: false },
                    ])
                  }
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#312266] hover:underline"
                >
                  <Plus className="w-3.5 h-3.5" /> Add item
                </button>
              </div>
              {fsItems.map((item, idx) => (
                <div key={item.id} className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                  <input
                    type="text"
                    placeholder="Item name (e.g. Tuition, Lab Fee)"
                    value={item.label}
                    onChange={(e) =>
                      setFsItems((prev) =>
                        prev.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x))
                      )
                    }
                    className="flex-1 min-w-[150px] rounded-xl border border-[#dcd6f2] bg-white px-3 py-2 text-xs"
                  />
                  <input
                    type="number"
                    min="0"
                    placeholder="Amount ₦"
                    value={item.amountNaira}
                    onChange={(e) =>
                      setFsItems((prev) =>
                        prev.map((x, i) => (i === idx ? { ...x, amountNaira: e.target.value } : x))
                      )
                    }
                    className="w-32 rounded-xl border border-[#dcd6f2] bg-white px-3 py-2 text-xs font-mono-num"
                  />
                  <label className="inline-flex items-center gap-1.5 text-xs text-[#4b515c] shrink-0">
                    <input
                      type="checkbox"
                      checked={item.isOptional}
                      onChange={(e) =>
                        setFsItems((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, isOptional: e.target.checked } : x))
                        )
                      }
                    />
                    Optional
                  </label>
                  <button
                    type="button"
                    aria-label="Remove item"
                    onClick={() => setFsItems((prev) => prev.filter((_, i) => i !== idx))}
                    className="p-2 rounded-xl text-[#b83220] hover:bg-[#fef2f0]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#e5dff7]">
              <div className="text-xs text-[#342f49] font-mono-num">
                Mandatory total: <strong>{formatNaira(draftTotals.mandatoryKobo, { showKobo: false })}</strong>
                {draftTotals.optionalKobo > 0 && (
                  <> · Optional: <strong>{formatNaira(draftTotals.optionalKobo, { showKobo: false })}</strong></>
                )}
              </div>
              <button
                type="submit"
                className="rounded-full bg-[#0f1117] text-white px-5 py-2 text-xs font-semibold hover:opacity-90"
              >
                {editingStructureId ? 'Save fee changes' : 'Save fee structure'}
              </button>
            </div>
          </form>
        )}

        {/* Configured Fee Structures List */}
        {termStructures.length === 0 ? (
          <div className="rounded-2xl bg-[#f6f7f9] p-5 text-center space-y-1">
            <p className="text-sm font-semibold text-[#141517]">No fee structures set for {selectedTermLabel}</p>
            <p className="text-xs text-[#666b75]">Click &ldquo;Set Term Fees&rdquo; to add tuition, levies, and payable items.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {termStructures.map((fs, idx) => {
              const mandatoryTotal = fs.items
                .filter((i) => !i.isOptional)
                .reduce((s, i) => addKobo(s, i.amountKobo), 0);
              const className =
                !fs.classId || fs.classId === 'all'
                  ? 'All Classes'
                  : state.classes.find((c) => c.id === fs.classId)?.name || fs.classId;
              const termName = state.terms.find((t) => t.id === fs.termId)?.name || 'Term';
              const headerTones = [
                'bg-[#e9f2ff] border-b-[#cfe1fc] text-[#12335f]',
                'bg-[#efeaff] border-b-[#ddd1fb] text-[#2d1e5e]',
                'bg-[#e7f8ee] border-b-[#c5ebd5] text-[#194d2f]',
                'bg-[#fff5dc] border-b-[#f4dfa8] text-[#5e460c]',
                'bg-[#fdeaf7] border-b-[#f6c8e8] text-[#611d4a]',
              ];
              const headerTone = headerTones[idx % headerTones.length];
              return (
                <article
                  key={fs.id}
                  className="clasra-subcard rounded-[22px] overflow-hidden flex flex-col justify-between"
                >
                  <div>
                    {/* Distinct colored header band so sibling class cards never blur together */}
                    <div className={`px-5 py-4 border-b flex items-start justify-between gap-3 ${headerTone}`}>
                      <div className="min-w-0">
                        <div className="font-display text-base font-bold text-[#0f1117] truncate">
                          {fs.name}
                        </div>
                        <div className="text-[11px] font-medium opacity-80 mt-0.5">
                          {className} · {termName} · Due {fs.dueDate}
                        </div>
                      </div>
                      <div className="text-right font-mono-num shrink-0 bg-white/80 rounded-xl px-3 py-1.5 border border-black/5">
                        <div className="text-sm font-bold text-[#0f1117]">
                          {formatNaira(mandatoryTotal, { showKobo: false })}
                        </div>
                        <div className="text-[10px] text-[#5a606d]">mandatory / student</div>
                      </div>
                    </div>

                    {/* Crisp grouped line items */}
                    <div className="p-4 sm:p-5">
                      <div className="clasra-panel-soft rounded-2xl px-4 py-1 divide-y divide-[#e4e7f1] text-xs">
                        {fs.items.map((it) => (
                          <div key={it.id} className="py-2 flex items-center justify-between gap-2">
                            <span className="text-[#343a46] font-medium">
                              {it.label}
                              {it.isOptional && (
                                <span className="ml-1.5 text-[10px] font-normal text-[#7a8190]">(optional)</span>
                              )}
                            </span>
                            <span className="font-mono-num font-bold text-[#0f1117]">
                              {formatNaira(it.amountKobo, { showKobo: false })}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  {canManageFees && (
                    <div className="px-4 sm:px-5 py-3.5 bg-[#fafbfe] border-t border-[#e8ebf4] flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleGenerateFromStructure(fs, false)}
                          className="rounded-full bg-[#0f1117] text-white px-3.5 py-1.5 text-[11px] font-semibold hover:opacity-90"
                        >
                          Generate missing
                        </button>
                        <button
                          type="button"
                          onClick={() => handleGenerateFromStructure(fs, true)}
                          className="rounded-full border border-[#cfd4e3] bg-white px-3 py-1.5 text-[11px] font-semibold text-[#141517] hover:bg-[#f1f3f9]"
                        >
                          Recalculate term invoices
                        </button>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditStructure(fs)}
                          aria-label={`Edit ${fs.name}`}
                          className="p-2 rounded-full border border-[#cfd4e3] bg-white text-[#4b515c] hover:text-[#0f1117] hover:bg-[#f1f3f9]"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteFeeStructure(fs.id)}
                          aria-label={`Delete ${fs.name}`}
                          className="p-2 rounded-full border border-[#f0c7c2] bg-white text-[#b83220] hover:bg-[#fef2f0]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Result Access / Checker Fee Control */}
      {canManageFees && termAccessRule && onUpdateAccessRule && (
        <section className="clasra-kpi rounded-[24px] bg-[var(--clasra-sky)]/80 border border-[#bfd7f8] p-5 sm:p-6 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="space-y-1">
            <h2 className="font-display text-base font-bold text-[#0f1117]">
              Result Checker / Portal Payment Setting
            </h2>
            <p className="text-xs text-[#4f5d75]">
              Control whether parents pay to view results on <code>/verify</code> and whether unpaid school fees hold results.
            </p>
          </div>
          <div className="flex flex-wrap items-end gap-2.5">
            <label className="block text-[11px] font-semibold text-[#344054]">
              Mode
              <select
                value={checkerMode}
                onChange={(e) => setCheckerMode(e.target.value as AccessMode)}
                className="mt-1 block rounded-xl border border-[#c7dcf5] bg-white px-3 py-2 text-xs font-semibold"
              >
                <option value={AccessMode.FREE}>Free</option>
                <option value={AccessMode.FREE_UNTIL}>Free until date</option>
                <option value={AccessMode.PAID}>Paid</option>
              </select>
            </label>
            <label className="block text-[11px] font-semibold text-[#344054]">
              Checker Fee (₦)
              <input
                type="number"
                min="0"
                value={checkerPriceNaira}
                onChange={(e) => setCheckerPriceNaira(e.target.value)}
                className="mt-1 block w-28 rounded-xl border border-[#c7dcf5] bg-white px-3 py-2 text-xs font-mono-num"
              />
            </label>
            <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#344054] pb-2">
              <input
                type="checkbox"
                checked={checkerFeeHold}
                onChange={(e) => setCheckerFeeHold(e.target.checked)}
              />
              Hold unpaid fees
            </label>
            <button
              type="button"
              onClick={handleSaveCheckerFee}
              className="rounded-full bg-[#0f1117] text-white px-4 py-2 text-xs font-semibold"
            >
              Save access fee
            </button>
          </div>
        </section>
      )}

      {/* Payment Recording & Paystack Status */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <section className="xl:col-span-7 clasra-card rounded-[26px] p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#eceff6]">
            <h2 className="font-display text-lg font-bold text-[#141517]">Record Offline / Bank Payment</h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <select
              value={activePayInvoice}
              onChange={(e) => setPayInvId(e.target.value)}
              className="rounded-xl border border-[#dfe3ea] px-3 py-2 text-sm bg-white"
            >
              {termInvoices.length === 0 ? (
                <option value="">No invoices for this term yet</option>
              ) : (
                termInvoices.map((inv) => (
                  <option key={inv.id} value={inv.id}>
                    {inv.studentName} · Bal {formatNaira(inv.balanceKobo, { showKobo: false })} ({inv.invoiceNumber})
                  </option>
                ))
              )}
            </select>
            <input
              type="number"
              placeholder="Amount in Naira"
              value={payNaira}
              onChange={(e) => setPayNaira(e.target.value)}
              className="rounded-xl border border-[#dfe3ea] px-3 py-2 text-sm font-mono-num"
            />
            <select value={payMethod} onChange={(e) => setPayMethod(e.target.value as any)} className="rounded-xl border border-[#dfe3ea] px-3 py-2 text-sm bg-white">
              <option value="bank_teller">Bank Teller</option>
              <option value="transfer">Bank Transfer</option>
              <option value="cash">Cash (Bursar)</option>
            </select>
            <input
              type="text"
              placeholder="Unique reference"
              value={payRef}
              onChange={(e) => setPayRef(e.target.value)}
              className="rounded-xl border border-[#dfe3ea] px-3 py-2 text-sm font-mono-num"
            />
            <input
              type="text"
              placeholder="Evidence / teller note"
              value={payEvidence}
              onChange={(e) => setPayEvidence(e.target.value)}
              className="sm:col-span-2 rounded-xl border border-[#dfe3ea] px-3 py-2 text-sm"
            />
          </div>
          {canManageFees && (
            <button
              type="button"
              onClick={() => {
                const amountKobo = nairaToKobo(payNaira || '0');
                if (!activePayInvoice || amountKobo <= 0 || !payRef.trim()) return;
                onRecordPayment(activePayInvoice, amountKobo, payMethod, payRef.trim(), payEvidence.trim());
                setPayRef(`TLR-${Date.now().toString().slice(-6)}`);
                setPayEvidence('');
                setNotice(`Posted ${formatNaira(amountKobo)} to append-only ledger.`);
              }}
              className="rounded-full bg-[#141517] text-white px-5 py-2.5 text-xs font-semibold"
            >
              Post payment &amp; issue receipt
            </button>
          )}
        </section>

        <section className="xl:col-span-5 rounded-[26px] bg-[#141517] text-white p-6 shadow-[0_14px_32px_-16px_rgba(15,17,23,0.45)] flex flex-col justify-between gap-4">
          <div>
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold">Online Payment Checkout</h2>
              {!paystackConnected && <Unplug className="w-4 h-4 text-[#f5c16c]" />}
            </div>
            <p className="text-xs text-[#a6aab3] mt-2 leading-relaxed">
              {paystackConnected
                ? 'Online checkout is active. All verified payments post automatically to the append-only term ledger.'
                : 'Online checkout is currently in standby. Record bank transfers, tellers, or cash payments on the left until enabled.'}
            </p>
            {paystackMsg && (
              <p className="mt-3 text-xs text-[#ffd28a] bg-white/10 rounded-xl px-3 py-2">{paystackMsg}</p>
            )}
          </div>
          <button
            type="button"
            onClick={handleTryPaystack}
            className="inline-flex items-center justify-center gap-2 rounded-full bg-[var(--clasra-sky-cta)] text-[#141517] py-2.5 text-xs font-bold"
          >
            <CreditCard className="w-4 h-4" />
            {paystackConnected ? 'Initialize Online Checkout' : 'Check Checkout Status'}
          </button>
        </section>
      </div>

      {/* Inline Invoice Discount / Arrears Adjustment Modal */}
      {adjustingInvoice && onAdjustInvoice && (
        <div className="fixed inset-0 z-50 bg-[#0f1117]/45 flex items-center justify-center p-4">
          <div className="bg-white rounded-[26px] max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-bold text-[#0f1117]">Adjust Invoice</h3>
                <p className="text-xs text-[#666b75]">{adjustingInvoice.studentName} · {adjustingInvoice.invoiceNumber}</p>
              </div>
              <button type="button" onClick={() => setAdjustingInvoice(null)}>
                <X className="w-4 h-4 text-[#8a909b]" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-xs font-semibold text-[#344054]">
                Scholarship / Discount (₦)
                <input
                  type="number"
                  min="0"
                  value={adjDiscountNaira}
                  onChange={(e) => setAdjDiscountNaira(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#dfe3ea] px-3 py-2 text-xs font-mono-num"
                />
              </label>
              <label className="block text-xs font-semibold text-[#344054]">
                Arrears B/F (₦)
                <input
                  type="number"
                  min="0"
                  value={adjArrearsNaira}
                  onChange={(e) => setAdjArrearsNaira(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#dfe3ea] px-3 py-2 text-xs font-mono-num"
                />
              </label>
            </div>
            <input
              type="text"
              placeholder="Reason (e.g. Sibling discount, prior balance)"
              value={adjReason}
              onChange={(e) => setAdjReason(e.target.value)}
              className="w-full rounded-xl border border-[#dfe3ea] px-3 py-2 text-xs"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAdjustingInvoice(null)}
                className="rounded-full border border-[#dfe3ea] px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const discKobo = Math.max(0, nairaToKobo(adjDiscountNaira || '0'));
                  const arrKobo = Math.max(0, nairaToKobo(adjArrearsNaira || '0'));
                  onAdjustInvoice(adjustingInvoice.id, discKobo, arrKobo, adjReason.trim() || 'Admin fee adjustment');
                  setAdjustingInvoice(null);
                  setNotice(`Updated invoice ${adjustingInvoice.invoiceNumber} and recalculated term totals.`);
                }}
                className="rounded-full bg-[#0f1117] text-white px-4 py-2 text-xs font-semibold"
              >
                Apply adjustment
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Invoices & Per-Student Payment History Table */}
      <section className="clasra-card rounded-[26px] p-5 sm:p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 pb-3 border-b border-[#eceff6]">
          <div>
            <h2 className="font-display text-lg font-bold text-[#141517]">
              Student Fee Status &amp; Payment History ({filteredInvoices.length})
            </h2>
            <p className="text-xs text-[#5a606d] mt-0.5">
              See how much each student has paid, when they paid, and whether they are currently owing. Click History to view every payment.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-full bg-[#f4f6f9] p-1 gap-0.5">
              {([
                { key: 'all', label: `All (${termInvoices.length})` },
                { key: 'owing', label: `Owing (${totals.unpaidCount + totals.partialCount})` },
                { key: 'partial', label: `Partial (${totals.partialCount})` },
                { key: 'paid', label: `Paid (${totals.paidCount})` },
              ] as const).map((f) => (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => setInvoiceStatusFilter(f.key)}
                  className={`rounded-full px-3 py-1 text-[11px] font-semibold clasra-transition whitespace-nowrap ${
                    invoiceStatusFilter === f.key
                      ? 'bg-[#0f1117] text-white'
                      : 'text-[#4b515c] hover:text-[#0f1117]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <input
              type="search"
              placeholder="Search student or invoice..."
              value={invoiceSearch}
              onChange={(e) => setInvoiceSearch(e.target.value)}
              className="rounded-full border border-[#d3d7e5] bg-[#f8f9fd] px-4 py-1.5 text-xs w-full sm:w-56 focus:bg-white focus:outline-none focus:border-[#0f1117]"
            />
          </div>
        </div>
        <div className="overflow-x-auto rounded-2xl border border-[#e4e7f1]">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="text-xs text-[#5a606d] bg-[#f6f7fc] border-b border-[#e4e7f1]">
                <th className="py-2.5 pl-4 pr-3 font-semibold">Student</th>
                <th className="py-2.5 pr-3 font-semibold">Invoice</th>
                <th className="py-2.5 pr-3 font-semibold">Status</th>
                <th className="py-2.5 pr-3 font-semibold text-right">Total</th>
                <th className="py-2.5 pr-3 font-semibold text-right">Paid</th>
                <th className="py-2.5 pr-3 font-semibold text-right">Owing</th>
                <th className="py-2.5 pr-3 font-semibold">Last Paid</th>
                <th className="py-2.5 pr-4 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#eceff6] text-sm bg-white">
              {visibleInvoices.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-xs text-[#8a909b]">
                    No invoices match this filter.
                  </td>
                </tr>
              ) : (
                visibleInvoices.map((inv) => {
                  const invPayments = state.payments
                    .filter((p) => p.invoiceId === inv.id || (p.studentId === inv.studentId && !p.invoiceId))
                    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
                  const verifiedPayments = invPayments.filter((p) => p.status !== 'reversed');
                  const lastPayment = verifiedPayments[0] || null;
                  const isPaid = inv.balanceKobo <= 0;
                  const isPartial = inv.balanceKobo > 0 && inv.paidKobo > 0;
                  const isExpanded = expandedInvoiceId === inv.id;
                  const clsName = state.classes.find((c) => c.id === inv.classId)?.name || inv.classId;

                  return (
                    <React.Fragment key={inv.id}>
                      <tr className="hover:bg-[#fafbfe]">
                        <td className="py-3 pl-4 pr-3">
                          {onOpenStudent ? (
                            <button
                              type="button"
                              onClick={() => onOpenStudent(inv.studentId)}
                              className="font-semibold text-[#141517] hover:underline text-left block"
                            >
                              {inv.studentName}
                            </button>
                          ) : (
                            <div className="font-semibold text-[#141517]">{inv.studentName}</div>
                          )}
                          <div className="text-[11px] text-[#8a909b] font-mono-num">
                            {inv.admissionNumber} · {clsName}
                          </div>
                        </td>
                        <td className="py-3 pr-3 text-xs font-mono-num text-[#666b75] whitespace-nowrap">
                          <div>{inv.invoiceNumber}</div>
                          <div className="text-[10px] text-[#9aa0ab]">Due {inv.dueDate}</div>
                        </td>
                        <td className="py-3 pr-3 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                              isPaid
                                ? 'bg-[var(--clasra-mint)] text-[#1c6b3a]'
                                : isPartial
                                  ? 'bg-[var(--clasra-butter)] text-[#6b5614]'
                                  : 'bg-[#fef2f0] text-[#b83220]'
                            }`}
                          >
                            {isPaid ? 'Paid in full' : isPartial ? 'Partial' : 'Owing'}
                          </span>
                        </td>
                        <td className="py-3 pr-3 text-right font-mono-num whitespace-nowrap">
                          {formatNaira(inv.totalKobo, { showKobo: false })}
                        </td>
                        <td className="py-3 pr-3 text-right font-mono-num text-[#1c8549] font-semibold whitespace-nowrap">
                          {formatNaira(inv.paidKobo, { showKobo: false })}
                        </td>
                        <td
                          className={`py-3 pr-3 text-right font-mono-num font-bold whitespace-nowrap ${
                            isPaid ? 'text-[#1c6b3a]' : 'text-[#b83220]'
                          }`}
                        >
                          {isPaid ? '₦0' : formatNaira(inv.balanceKobo, { showKobo: false })}
                        </td>
                        <td className="py-3 pr-3 text-xs text-[#4b515c] whitespace-nowrap">
                          {lastPayment ? (
                            <div>
                              <div className="font-medium text-[#141517]">
                                {formatLagosShortDate(lastPayment.createdAt)}
                              </div>
                              <div className="text-[10px] text-[#8a909b] capitalize">
                                {verifiedPayments.length} {verifiedPayments.length === 1 ? 'payment' : 'payments'}
                              </div>
                            </div>
                          ) : (
                            <span className="text-[#9aa0ab]">Not paid yet</span>
                          )}
                        </td>
                        <td className="py-3 pr-4 text-right whitespace-nowrap space-x-1.5">
                          <button
                            type="button"
                            onClick={() => setExpandedInvoiceId(isExpanded ? null : inv.id)}
                            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold clasra-transition ${
                              isExpanded
                                ? 'bg-[#0f1117] text-white border-[#0f1117]'
                                : 'border-[#dfe3ea] text-[#141517] hover:bg-[#f4f6f9]'
                            }`}
                          >
                            <History className="w-3 h-3" />
                            History
                            {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                          </button>
                          {canManageFees && onAdjustInvoice && (
                            <button
                              type="button"
                              onClick={() => {
                                setAdjustingInvoice(inv);
                                setAdjDiscountNaira(String(inv.discountKobo / 100));
                                setAdjArrearsNaira(String(inv.arrearsKobo / 100));
                                setAdjReason('');
                              }}
                              className="inline-flex items-center gap-1 rounded-full border border-[#dfe3ea] px-2.5 py-1 text-[11px] font-semibold text-[#4b515c] hover:text-[#0f1117]"
                            >
                              Adjust
                            </button>
                          )}
                          {lastPayment && (
                            <button
                              type="button"
                              onClick={() => handleDownloadReceipt(lastPayment)}
                              className="inline-flex items-center gap-1 rounded-full bg-[#f4f6f9] hover:bg-[#e6e9ef] px-2.5 py-1 text-[11px] font-semibold text-[#141517]"
                            >
                              <Download className="w-3 h-3" /> PDF
                            </button>
                          )}
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr className="bg-[#f8f9fd]">
                          <td colSpan={8} className="px-4 py-4">
                            <div className="rounded-2xl bg-white border border-[#e4e7f1] p-4 space-y-3">
                              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#eceff6]">
                                <div className="text-xs font-bold text-[#0f1117]">
                                  Payment History for {inv.studentName} ({inv.invoiceNumber})
                                </div>
                                <div className="text-xs font-mono-num">
                                  Paid <strong className="text-[#1c6b3a]">{formatNaira(inv.paidKobo, { showKobo: false })}</strong> of{' '}
                                  <strong>{formatNaira(inv.totalKobo, { showKobo: false })}</strong> ·{' '}
                                  {isPaid ? (
                                    <span className="font-semibold text-[#1c6b3a]">Settled in full</span>
                                  ) : (
                                    <span className="font-semibold text-[#b83220]">
                                      Owing {formatNaira(inv.balanceKobo, { showKobo: false })}
                                    </span>
                                  )}
                                </div>
                              </div>
                              {invPayments.length === 0 ? (
                                <p className="text-xs text-[#666b75] py-2">
                                  No payments have been recorded for this invoice yet. Current balance due is{' '}
                                  <strong className="font-mono-num text-[#b83220]">
                                    {formatNaira(inv.balanceKobo, { showKobo: false })}
                                  </strong>{' '}
                                  (due {inv.dueDate}).
                                </p>
                              ) : (
                                <div className="divide-y divide-[#f2f4f7]">
                                  {invPayments.map((p) => (
                                    <div key={p.id} className="py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                                      <div className="space-y-0.5 min-w-0">
                                        <div className="flex flex-wrap items-center gap-2">
                                          <span className="font-semibold text-[#0f1117]">
                                            {formatLagosDateTime(p.createdAt)}
                                          </span>
                                          <span className="rounded-full bg-[#f4f6f9] px-2 py-0.5 text-[10px] font-semibold capitalize text-[#4b515c]">
                                            {p.method.replace('_', ' ')}
                                          </span>
                                          {p.status === 'reversed' && (
                                            <span className="rounded-full bg-[#fef2f0] text-[#b83220] px-2 py-0.5 text-[10px] font-semibold">
                                              Reversed
                                            </span>
                                          )}
                                        </div>
                                        <div className="text-[11px] text-[#666b75] font-mono-num">
                                          Ref: {p.providerReference}
                                          {p.receiptNumber ? ` · Receipt: ${p.receiptNumber}` : ''}
                                          {p.recordedBy ? ` · By ${p.recordedBy}` : ''}
                                          {p.evidenceNote ? ` · ${p.evidenceNote}` : ''}
                                        </div>
                                      </div>
                                      <div className="flex items-center gap-2 shrink-0">
                                        <span className={`font-mono-num font-bold text-sm ${p.status === 'reversed' ? 'text-[#8a909b] line-through' : 'text-[#1c6b3a]'}`}>
                                          {formatNaira(p.amountKobo, { showKobo: false })}
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() => handleDownloadReceipt(p)}
                                          className="inline-flex items-center gap-1 rounded-full bg-[#f4f6f9] hover:bg-[#e6e9ef] px-2.5 py-1 text-[11px] font-semibold text-[#141517]"
                                        >
                                          <Download className="w-3 h-3" /> Receipt
                                        </button>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        {filteredInvoices.length > 25 && (
          <div className="pt-2 text-center">
            <button
              type="button"
              onClick={() => setShowAllInvoices((v) => !v)}
              className="rounded-full border border-[#dfe3ea] px-4 py-1.5 text-xs font-semibold text-[#141517] hover:bg-[#f6f7f9]"
            >
              {showAllInvoices ? 'Show first 25' : `Show all ${filteredInvoices.length} invoices`}
            </button>
          </div>
        )}
      </section>

      {/* Append-Only Ledger & Reconciliation */}
      <section className="clasra-card rounded-[26px] p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#eceff6]">
          <div>
            <h2 className="font-display text-lg font-bold text-[#141517]">Append-Only Ledger (Integer Kobo)</h2>
            <p className="text-xs text-[#5a606d] mt-0.5">Corrections post reversing entries — prior entries are never mutated or deleted.</p>
          </div>
          <span className="rounded-full bg-[var(--clasra-mint)] px-3 py-1 text-xs font-semibold text-[#1c6b3a]">
            Reconciliation mismatches: {reconciliation.length}
          </span>
        </div>
        <div className="overflow-x-auto rounded-2xl border border-[#e4e7f1]">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="text-[#5a606d] bg-[#f6f7fc] border-b border-[#e4e7f1]">
                <th className="py-2.5 pl-4 pr-3 font-semibold">Reference Key</th>
                <th className="py-2.5 pr-3 font-semibold">Type</th>
                <th className="py-2.5 pr-3 font-semibold">Description</th>
                <th className="py-2.5 pr-3 font-semibold text-right">Amount</th>
                <th className="py-2.5 pr-4 font-semibold text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#eceff6] bg-white">
              {state.ledgerEntries.slice(0, 40).map((le) => (
                <tr key={le.id} className="hover:bg-[#fafbfe]">
                  <td className="py-2.5 pl-4 pr-3 font-mono-num text-[#141517] whitespace-nowrap">{le.referenceKey}</td>
                  <td className="py-2.5 pr-3 capitalize text-[#566276]">{String(le.entryType).replace('_', ' ')}</td>
                  <td className="py-2.5 pr-3 text-[#4b515c]">{le.description}</td>
                  <td className={`py-2.5 pr-3 text-right font-mono-num font-semibold whitespace-nowrap ${le.amountKobo < 0 ? 'text-[#1c8549]' : 'text-[#141517]'}`}>
                    {formatNaira(le.amountKobo)}
                  </td>
                  <td className="py-2.5 pr-4 text-right">
                    {canManageFees && String(le.entryType) === 'payment_receipt' && (
                      <button
                        type="button"
                        onClick={() => onReverseLedger(le.id, 'Principal/bursar approved reversal')}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#b83220] hover:underline"
                      >
                        <RotateCcw className="w-3 h-3" /> Reverse
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
