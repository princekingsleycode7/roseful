import { addKobo, assertIntegerKobo, subtractKobo } from './money.js';
import {
  FeeStructure,
  Invoice,
  InvoiceLine,
  LedgerEntry,
  LedgerEntryType,
  PaymentRecord,
  Student,
} from './types.js';

export function buildStudentInvoice(params: {
  schoolId: string;
  student: Student;
  structure: FeeStructure;
  invoiceNumber: string;
  includeOptionalIds?: string[];
  discountKobo?: number;
  discountLabel?: string;
  arrearsKobo?: number;
  creditAppliedKobo?: number;
  nowIso: string;
}): Invoice {
  const {
    schoolId,
    student,
    structure,
    invoiceNumber,
    includeOptionalIds = [],
    discountKobo = 0,
    discountLabel = 'Scholarship / Discount',
    arrearsKobo = 0,
    creditAppliedKobo = 0,
    nowIso,
  } = params;

  const lines: InvoiceLine[] = [];
  let subtotalKobo = 0;

  for (const item of structure.items) {
    if (item.isOptional && !includeOptionalIds.includes(item.id)) continue;
    assertIntegerKobo(item.amountKobo, item.label);
    lines.push({
      id: `line-${item.id}`,
      label: item.label,
      amountKobo: item.amountKobo,
      lineType: item.isOptional ? 'optional' : 'fee_item',
    });
    subtotalKobo = addKobo(subtotalKobo, item.amountKobo);
  }

  if (arrearsKobo > 0) {
    lines.push({
      id: 'line-arrears',
      label: 'Arrears Brought Forward',
      amountKobo: assertIntegerKobo(arrearsKobo),
      lineType: 'arrears_bf',
    });
  }
  if (discountKobo > 0) {
    lines.push({
      id: 'line-discount',
      label: discountLabel,
      amountKobo: -assertIntegerKobo(discountKobo),
      lineType: 'discount',
    });
  }
  if (creditAppliedKobo > 0) {
    lines.push({
      id: 'line-credit',
      label: 'Prior Credit Applied',
      amountKobo: -assertIntegerKobo(creditAppliedKobo),
      lineType: 'credit_applied',
    });
  }

  const totalKobo = Math.max(
    0,
    subtractKobo(addKobo(subtotalKobo, arrearsKobo), addKobo(discountKobo, creditAppliedKobo))
  );

  return {
    id: `inv-${student.id}-${structure.termId}`,
    schoolId,
    termId: structure.termId,
    studentId: student.id,
    studentName: `${student.surname} ${student.firstName}`,
    admissionNumber: student.admissionNumber,
    classId: student.classId,
    invoiceNumber,
    dueDate: structure.dueDate,
    lines,
    subtotalKobo,
    discountKobo,
    arrearsKobo,
    totalKobo,
    paidKobo: 0,
    creditKobo: 0,
    balanceKobo: totalKobo,
    status: totalKobo === 0 ? 'paid' : 'issued',
    createdAt: nowIso,
  };
}

/**
 * Applies a verified payment to an invoice idempotently.
 * Returns null/duplicate flag if providerReference already exists in ledgerEntries.
 */
export function applyPaymentIdempotent(params: {
  invoice: Invoice;
  payment: PaymentRecord;
  existingLedger: LedgerEntry[];
  actorUserId: string;
  nowIso: string;
}): {
  duplicate: boolean;
  updatedInvoice: Invoice;
  newLedgerEntries: LedgerEntry[];
  receiptNumber?: string;
} {
  const { invoice, payment, existingLedger, actorUserId, nowIso } = params;
  assertIntegerKobo(payment.amountKobo);
  if (payment.amountKobo <= 0) {
    throw new Error('Payment amount must be strictly positive in kobo.');
  }

  const referenceKey = `pay:${payment.providerReference}`;
  if (existingLedger.some((e) => e.referenceKey === referenceKey)) {
    return {
      duplicate: true,
      updatedInvoice: invoice,
      newLedgerEntries: [],
    };
  }

  const newPaid = addKobo(invoice.paidKobo, payment.amountKobo);
  const rawBalance = subtractKobo(invoice.totalKobo, newPaid);
  const balanceKobo = Math.max(0, rawBalance);
  const creditKobo = rawBalance < 0 ? Math.abs(rawBalance) : invoice.creditKobo;
  const status: Invoice['status'] = balanceKobo === 0 ? 'paid' : 'partial';

  const newLedgerEntries: LedgerEntry[] = [
    {
      id: `led-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      schoolId: invoice.schoolId,
      studentId: invoice.studentId,
      invoiceId: invoice.id,
      paymentId: payment.id,
      entryType: LedgerEntryType.PAYMENT_RECEIPT,
      amountKobo: -payment.amountKobo,
      referenceKey,
      description: `${payment.method.toUpperCase()} payment ${payment.providerReference} for ${invoice.invoiceNumber}`,
      actorUserId,
      createdAt: nowIso,
    },
  ];

  if (rawBalance < 0) {
    newLedgerEntries.push({
      id: `led-cr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      schoolId: invoice.schoolId,
      studentId: invoice.studentId,
      invoiceId: invoice.id,
      paymentId: payment.id,
      entryType: LedgerEntryType.CREDIT,
      amountKobo: rawBalance,
      referenceKey: `credit:${payment.providerReference}`,
      description: `Overpayment credit carried forward from ${payment.providerReference}`,
      actorUserId,
      createdAt: nowIso,
    });
  }

  const receiptNumber = payment.receiptNumber || `RCP-${invoice.invoiceNumber.replace(/^INV-/, '')}-${existingLedger.length + 1}`;
  return {
    duplicate: false,
    updatedInvoice: {
      ...invoice,
      paidKobo: newPaid,
      creditKobo,
      balanceKobo,
      status,
    },
    newLedgerEntries,
    receiptNumber,
  };
}

/**
 * Reversing entry helper — ledger is append-only; never delete or mutate prior entries.
 */
export function buildReversingLedgerEntry(params: {
  original: LedgerEntry;
  actorUserId: string;
  reason: string;
  nowIso: string;
}): LedgerEntry {
  const { original, actorUserId, reason, nowIso } = params;
  if (!reason.trim()) throw new Error('Reversal reason is required.');
  return {
    id: `led-rev-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    schoolId: original.schoolId,
    studentId: original.studentId,
    invoiceId: original.invoiceId,
    paymentId: original.paymentId,
    entryType: LedgerEntryType.REVERSAL,
    amountKobo: -original.amountKobo,
    reversesEntryId: original.id,
    referenceKey: `rev:${original.referenceKey}`,
    description: `REVERSAL of ${original.referenceKey}: ${reason.trim()}`,
    actorUserId,
    createdAt: nowIso,
  };
}

export interface ReconciliationMismatch {
  providerReference: string;
  reason: 'missing_in_ledger' | 'amount_mismatch' | 'missing_at_provider';
  providerAmountKobo?: number;
  ledgerAmountKobo?: number;
}

export function reconcileTransactions(
  providerTxs: Array<{ reference: string; amountKobo: number }>,
  ledgerEntries: LedgerEntry[]
): ReconciliationMismatch[] {
  const mismatches: ReconciliationMismatch[] = [];
  const ledgerPayments = new Map<string, number>();

  for (const e of ledgerEntries) {
    if (e.entryType === LedgerEntryType.PAYMENT_RECEIPT && e.referenceKey.startsWith('pay:')) {
      const ref = e.referenceKey.slice(4);
      ledgerPayments.set(ref, Math.abs(e.amountKobo));
    }
  }

  const seenRefs = new Set<string>();
  for (const tx of providerTxs) {
    seenRefs.add(tx.reference);
    const ledgerAmt = ledgerPayments.get(tx.reference);
    if (ledgerAmt === undefined) {
      mismatches.push({
        providerReference: tx.reference,
        reason: 'missing_in_ledger',
        providerAmountKobo: tx.amountKobo,
      });
    } else if (ledgerAmt !== tx.amountKobo) {
      mismatches.push({
        providerReference: tx.reference,
        reason: 'amount_mismatch',
        providerAmountKobo: tx.amountKobo,
        ledgerAmountKobo: ledgerAmt,
      });
    }
  }

  for (const [ref, amt] of ledgerPayments.entries()) {
    if (!seenRefs.has(ref) && ref.startsWith('PSK-')) {
      mismatches.push({
        providerReference: ref,
        reason: 'missing_at_provider',
        ledgerAmountKobo: amt,
      });
    }
  }

  return mismatches;
}
