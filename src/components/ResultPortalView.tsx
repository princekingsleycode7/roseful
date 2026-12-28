import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Copy,
  CreditCard,
  Eye,
  EyeOff,
  FileCheck2,
  KeyRound,
  Lock,
  Printer,
  Receipt,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { formatLagosDateTime } from '../domain/access';
import { formatNaira } from '../domain/money';
import { formatOrdinal } from '../domain/grading';
import { ReportCard } from '../domain/types';

interface ResultPortalViewProps {
  onBackToLogin: () => void;
  backLabel?: string;
  initialTab?: PortalTab;
  initialCode?: string;
}

type PortalTab = 'lookup' | 'verify';

type LookupMode = 'admission' | 'name_class';

interface PortalFeePayment {
  id: string;
  amountKobo: number;
  method: string;
  providerReference: string;
  receiptNumber?: string;
  status: string;
  createdAt: string;
}

interface PortalFeeSummary {
  totalBilledKobo: number;
  totalPaidKobo: number;
  totalBalanceKobo: number;
  status: 'none' | 'paid' | 'partial' | 'owing';
  dueDate?: string;
  invoiceNumber?: string;
  payments: PortalFeePayment[];
}

interface LookupResponse {
  allowed?: boolean;
  outcome: 'ok' | 'not_published' | 'fee_held' | 'payment_required' | 'invalid_credentials' | 'rate_limited';
  error?: string;
  accessReason?: string;
  paystackConnected?: boolean;
  school?: {
    name: string;
    code: string;
    motto?: string;
    logoText: string;
    address?: string;
    phone?: string;
    email?: string;
    primaryColor?: string;
  };
  student?: {
    name: string;
    admissionNumber: string;
    className: string;
    armName: string;
  };
  termName?: string;
  sessionName?: string;
  feeBalanceKobo?: number;
  invoiceNumber?: string;
  accessFeeKobo?: number;
  feeSummary?: PortalFeeSummary;
  reportCard?: ReportCard;
}

function formatMethodLabel(method: string): string {
  const m = method.toLowerCase();
  if (m === 'paystack') return 'Paystack';
  if (m === 'bank_teller' || m === 'teller') return 'Bank Teller';
  if (m === 'transfer' || m === 'bank_transfer') return 'Bank Transfer';
  if (m === 'pos') return 'POS';
  if (m === 'cash') return 'Cash';
  return method.replace(/_/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase());
}

const FeePaymentHistoryCard: React.FC<{ feeSummary: PortalFeeSummary; compact?: boolean }> = ({
  feeSummary,
  compact = false,
}) => {
  const statusStyles =
    feeSummary.status === 'paid'
      ? { bg: 'bg-[var(--clasra-mint)] text-[#185a31]', label: 'Paid in full' }
      : feeSummary.status === 'partial'
        ? { bg: 'bg-[var(--clasra-butter)] text-[#6b5311]', label: 'Partly paid' }
        : feeSummary.status === 'owing'
          ? { bg: 'bg-[#fef2f0] text-[#a62c1b]', label: 'Balance owing' }
          : { bg: 'bg-[#f4f6f9] text-[#4b515c]', label: 'No invoice yet' };

  return (
    <div className={`rounded-2xl border border-[var(--clasra-line)] bg-[#fafafe] ${compact ? 'p-4' : 'p-5'} space-y-3.5`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="w-8 h-8 rounded-full bg-white border border-[var(--clasra-line)] text-[#0f1117] flex items-center justify-center shrink-0">
            <Receipt className="w-4 h-4" />
          </span>
          <div>
            <h4 className="font-display text-sm font-bold text-[#0f1117] leading-tight">
              Fee Payment Status &amp; History
            </h4>
            <p className="text-[11px] text-[#5a606d]">
              {feeSummary.invoiceNumber ? `Invoice ${feeSummary.invoiceNumber}` : 'Current term fees'}
              {feeSummary.dueDate ? ` · Due ${feeSummary.dueDate}` : ''}
            </p>
          </div>
        </div>
        <span className={`rounded-full px-3 py-1 text-[11px] font-bold ${statusStyles.bg}`}>
          {statusStyles.label}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
        <div className="rounded-xl bg-white border border-[#eceaf5] p-3">
          <div className="text-[11px] text-[#5a606d]">Total Billed</div>
          <div className="font-display text-base font-extrabold text-[#0f1117] font-mono-num mt-0.5">
            {formatNaira(feeSummary.totalBilledKobo)}
          </div>
        </div>
        <div className="rounded-xl bg-white border border-[#eceaf5] p-3">
          <div className="text-[11px] text-[#185a31]">Total Paid</div>
          <div className="font-display text-base font-extrabold text-[#185a31] font-mono-num mt-0.5">
            {formatNaira(feeSummary.totalPaidKobo)}
          </div>
        </div>
        <div className="rounded-xl bg-white border border-[#eceaf5] p-3">
          <div className={`text-[11px] ${feeSummary.totalBalanceKobo > 0 ? 'text-[#a62c1b]' : 'text-[#185a31]'}`}>
            {feeSummary.totalBalanceKobo > 0 ? 'Currently Owing' : 'Balance Due'}
          </div>
          <div
            className={`font-display text-base font-extrabold font-mono-num mt-0.5 ${
              feeSummary.totalBalanceKobo > 0 ? 'text-[#a62c1b]' : 'text-[#0f1117]'
            }`}
          >
            {formatNaira(feeSummary.totalBalanceKobo)}
          </div>
        </div>
      </div>

      {feeSummary.payments.length > 0 ? (
        <div className="space-y-1.5">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-[#6b7280]">
            Recorded Payments ({feeSummary.payments.length})
          </div>
          <div className="divide-y divide-[#efedf7] rounded-xl bg-white border border-[#eceaf5] overflow-hidden">
            {feeSummary.payments.map((p) => {
              const isReversed = p.status === 'reversed';
              return (
                <div
                  key={p.id}
                  className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-[#0f1117]">{formatMethodLabel(p.method)}</span>
                      <span className="text-[11px] font-mono-num text-[#5a606d] break-all">
                        {p.receiptNumber || p.providerReference}
                      </span>
                      {isReversed && (
                        <span className="rounded-full bg-[#fef2f0] px-2 py-0.5 text-[10px] font-bold text-[#a62c1b]">
                          Reversed
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-[#6b7280] mt-0.5">
                      {formatLagosDateTime(p.createdAt)}
                      {p.receiptNumber && p.providerReference ? ` · Ref: ${p.providerReference}` : ''}
                    </div>
                  </div>
                  <div
                    className={`font-mono-num font-bold shrink-0 ${
                      isReversed ? 'line-through text-[#8a909b]' : 'text-[#185a31]'
                    }`}
                  >
                    {formatNaira(p.amountKobo)}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <p className="text-xs text-[#5a606d] bg-white rounded-xl border border-[#eceaf5] px-3.5 py-2.5">
          {feeSummary.totalBalanceKobo > 0
            ? `No payments recorded yet. Balance currently owing: ${formatNaira(feeSummary.totalBalanceKobo)}.`
            : 'No fee payment records found for this term.'}
        </p>
      )}
    </div>
  );
};

interface VerifyResponse {
  found: boolean;
  verificationCode: string;
  status?: 'current' | 'replaced';
  version?: number;
  schoolName?: string;
  schoolCode?: string;
  studentName?: string;
  admissionNumber?: string;
  className?: string;
  armName?: string;
  termName?: string;
  sessionName?: string;
  averageScore?: number;
  position?: number;
  classSize?: number;
  publishedAt?: string;
  correctionReason?: string;
}

export const ResultPortalView: React.FC<ResultPortalViewProps> = ({
  onBackToLogin,
  backLabel = 'Admin Sign In',
  initialTab = 'lookup',
  initialCode = '',
}) => {
  const [portalTab, setPortalTab] = useState<PortalTab>(initialCode ? 'verify' : initialTab);

  // Lookup form
  const [lookupMode, setLookupMode] = useState<LookupMode>('admission');
  const [admNumber, setAdmNumber] = useState('');
  const [studentName, setStudentName] = useState('');
  const [className, setClassName] = useState('');
  const [customClass, setCustomClass] = useState('');
  const [classOptions, setClassOptions] = useState<string[]>([]);
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupData, setLookupData] = useState<LookupResponse | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  // Payment panel
  const [payerEmail, setPayerEmail] = useState('');
  const [payLoading, setPayLoading] = useState(false);
  const [payNotice, setPayNotice] = useState<{
    tone: 'ok' | 'info' | 'error';
    message: string;
    reference?: string;
    authUrl?: string;
    schoolContact?: string;
  } | null>(null);

  // Verification form
  const [verifyCode, setVerifyCode] = useState(initialCode.toUpperCase());
  const [verifyLoading, setVerifyLoading] = useState(false);
  const [verifyError, setVerifyError] = useState('');
  const [verifyData, setVerifyData] = useState<VerifyResponse | null>(null);

  const runVerification = async (rawCode: string) => {
    setVerifyError('');
    setVerifyData(null);
    const code = rawCode.trim().toUpperCase();
    if (code.length < 4) {
      setVerifyError('Enter a valid report card verification code.');
      return;
    }
    setVerifyLoading(true);
    try {
      const resp = await fetch(`/api/public/results/verify?code=${encodeURIComponent(code)}`);
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        setVerifyError(json.error || 'Verification check failed.');
        return;
      }
      setVerifyData(json as VerifyResponse);
    } catch {
      setVerifyError('Could not reach the verification server.');
    } finally {
      setVerifyLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    fetch('/api/public/portal/classes')
      .then((resp) => (resp.ok ? resp.json() : null))
      .then((json) => {
        if (!active || !json) return;
        const list = Array.isArray(json.classes)
          ? json.classes.filter((c: unknown): c is string => typeof c === 'string' && c.trim().length > 0)
          : [];
        setClassOptions(list);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (initialCode && initialCode.trim().length >= 4) {
      setPortalTab('verify');
      setVerifyCode(initialCode.trim().toUpperCase());
      runVerification(initialCode);
    }
  }, [initialCode]);

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setPayNotice(null);
    setLookupData(null);
    const cleanedPin = pin.trim();
    if (!cleanedPin) return;

    let payload: Record<string, string>;
    if (lookupMode === 'name_class') {
      const selectedClass =
        classOptions.length > 0 && className !== '__custom__' ? className.trim() : customClass.trim();
      if (!studentName.trim() || !selectedClass) return;
      payload = {
        mode: 'name_class',
        studentName: studentName.trim(),
        className: selectedClass,
        pin: cleanedPin,
      };
    } else {
      if (!admNumber.trim()) return;
      payload = {
        mode: 'admission',
        admissionNumber: admNumber.trim().toUpperCase(),
        pin: cleanedPin,
      };
    }

    setLookupLoading(true);
    try {
      const resp = await fetch('/api/public/results/lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = (await resp.json().catch(() => ({}))) as LookupResponse;
      if (!resp.ok) {
        setLookupData({
          allowed: false,
          outcome: json.outcome || 'invalid_credentials',
          error: json.error || 'Could not verify those details. Check and try again.',
        });
        return;
      }
      setLookupData(json);
    } catch {
      setLookupData({
        allowed: false,
        outcome: 'invalid_credentials',
        error: 'Could not reach the school server. Please try again.',
      });
    } finally {
      setLookupLoading(false);
    }
  };

  const handleInitiatePayment = async (purpose: 'result_access' | 'school_fees', amountKobo: number) => {
    setPayNotice(null);
    if (!payerEmail.trim()) {
      setPayNotice({ tone: 'error', message: 'Enter your email address to receive the payment reference.' });
      return;
    }
    const targetAdmissionNumber = (
      lookupData?.student?.admissionNumber ||
      admNumber.trim()
    ).toUpperCase();
    if (!targetAdmissionNumber) {
      setPayNotice({ tone: 'error', message: 'Student admission ID is missing. Look up the result again.' });
      return;
    }
    setPayLoading(true);
    try {
      const resp = await fetch('/api/public/results/pay', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          admissionNumber: targetAdmissionNumber,
          email: payerEmail.trim(),
          purpose,
          amountKobo,
        }),
      });
      const json = await resp.json().catch(() => ({}));
      if (resp.status === 503 && json.code === 'NOT_CONNECTED') {
        setPayNotice({
          tone: 'info',
          message: json.error || 'Online checkout is not connected yet. Pay via bank transfer using this reference and share with the school bursar.',
          reference: json.reference,
          schoolContact: [json.schoolPhone, json.schoolEmail].filter(Boolean).join(' · '),
        });
        return;
      }
      if (!resp.ok) {
        setPayNotice({ tone: 'error', message: json.error || 'Could not start payment.' });
        return;
      }
      setPayNotice({
        tone: 'ok',
        message: 'Checkout initialized. Open the secure Paystack link below to complete payment.',
        reference: json.reference,
        authUrl: json.authorizationUrl,
      });
    } catch {
      setPayNotice({ tone: 'error', message: 'Could not reach payment service. Try again.' });
    } finally {
      setPayLoading(false);
    }
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    await runVerification(verifyCode);
  };

  const copyCode = (code: string) => {
    navigator.clipboard?.writeText(code).catch(() => {});
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  return (
    <div className="min-h-screen clasra-backdrop py-6 px-4 sm:px-6 lg:px-8 flex flex-col items-center">
      <div className="w-full max-w-[960px] space-y-6">
        {/* Clean Public Top Bar */}
        <header className="flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-full bg-[var(--clasra-marigold)] text-[#0f1117] font-display font-extrabold text-sm flex items-center justify-center shadow-sm shrink-0">
              CL
            </div>
            <div>
              <h1 className="font-display text-lg font-extrabold text-[#0f1117] leading-tight">
                Result Portal
              </h1>
              <p className="text-xs text-[#5a606d]">Student Results &amp; Authenticity Check</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onBackToLogin}
            className="inline-flex items-center gap-1.5 rounded-full bg-white text-[#0f1117] px-4 py-2 text-xs font-semibold border border-[#e3e0f2] hover:border-[#0f1117] clasra-transition whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> {backLabel}
          </button>
        </header>

        {/* Hero Banner + Mode Switcher */}
        <section className="rounded-[28px] bg-[var(--clasra-periwinkle)] p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-5 relative overflow-hidden no-print">
          <svg
            aria-hidden="true"
            viewBox="0 0 160 160"
            className="pointer-events-none absolute -right-8 -top-8 w-36 h-36 opacity-80"
            fill="none"
          >
            <circle cx="96" cy="54" r="34" fill="#ffc15e" />
            <circle cx="96" cy="54" r="14" fill="#b69efb" />
          </svg>

          <div className="relative z-10 max-w-md space-y-1.5">
            <h2 className="font-display text-2xl sm:text-[28px] font-extrabold tracking-tight text-[#0f1117] leading-tight">
              Access or verify official school results
            </h2>
            <p className="text-xs sm:text-sm text-[#1e1738]/80 leading-relaxed">
              Check results using either your Admission ID + PIN or your Student Name + Class + Parent PIN, see fee payment history, or verify any printed result code.
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Portal mode"
            className="relative z-10 bg-white/75 p-1.5 rounded-full grid grid-cols-2 gap-1 w-full sm:w-auto shrink-0"
          >
            <button
              type="button"
              role="tab"
              aria-selected={portalTab === 'lookup'}
              onClick={() => setPortalTab('lookup')}
              className={`inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-full text-xs font-bold clasra-transition whitespace-nowrap ${
                portalTab === 'lookup'
                  ? 'bg-[#0f1117] text-white shadow-sm'
                  : 'text-[#0f1117] hover:bg-white'
              }`}
            >
              <KeyRound className="w-3.5 h-3.5" /> Check Result
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={portalTab === 'verify'}
              onClick={() => setPortalTab('verify')}
              className={`inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-full text-xs font-bold clasra-transition whitespace-nowrap ${
                portalTab === 'verify'
                  ? 'bg-[#0f1117] text-white shadow-sm'
                  : 'text-[#0f1117] hover:bg-white'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" /> Verify Code
            </button>
          </div>
        </section>

        {/* TAB 1: Check Result */}
        {portalTab === 'lookup' && (
          <div className="space-y-6">
            <form
              onSubmit={handleLookup}
              className="rounded-[28px] bg-white p-6 sm:p-7 shadow-[0_12px_32px_rgba(15,17,23,0.06)] space-y-5 no-print"
            >
              {/* Lookup Method Toggle */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-base font-bold text-[#0f1117]">How would you like to check?</h3>
                  <p className="text-xs text-[#5a606d]">
                    {lookupMode === 'admission'
                      ? 'Use the student admission ID and 6-digit PIN.'
                      : 'No admission ID? Use student name, class, and parent PIN.'}
                  </p>
                </div>
                <div
                  role="tablist"
                  aria-label="Result lookup method"
                  className="bg-[#f4f3fa] p-1 rounded-full inline-grid grid-cols-2 gap-1 w-full sm:w-auto shrink-0"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={lookupMode === 'admission'}
                    onClick={() => {
                      setLookupMode('admission');
                      setLookupData(null);
                      setPayNotice(null);
                    }}
                    className={`px-3.5 py-2 rounded-full text-xs font-bold clasra-transition whitespace-nowrap ${
                      lookupMode === 'admission'
                        ? 'bg-[#0f1117] text-white shadow-sm'
                        : 'text-[#4b515c] hover:text-[#0f1117]'
                    }`}
                  >
                    Admission ID + PIN
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={lookupMode === 'name_class'}
                    onClick={() => {
                      setLookupMode('name_class');
                      setLookupData(null);
                      setPayNotice(null);
                    }}
                    className={`px-3.5 py-2 rounded-full text-xs font-bold clasra-transition whitespace-nowrap ${
                      lookupMode === 'name_class'
                        ? 'bg-[#0f1117] text-white shadow-sm'
                        : 'text-[#4b515c] hover:text-[#0f1117]'
                    }`}
                  >
                    Name + Class + PIN
                  </button>
                </div>
              </div>

              {lookupMode === 'admission' ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <label className="block text-xs font-semibold text-[#47556e]">
                    Admission Number
                    <input
                      type="text"
                      required
                      value={admNumber}
                      onChange={(e) => setAdmNumber(e.target.value)}
                      placeholder="e.g. RFA/2026/001"
                      className="mt-1.5 w-full rounded-2xl border border-[#e2e0ee] bg-[#f8f7fd] px-4 py-3 text-sm font-mono-num text-[#0f1117] uppercase focus:outline-none focus:bg-white focus:border-[#0f1117]"
                    />
                  </label>

                  <label className="block text-xs font-semibold text-[#47556e]">
                    6-Digit Result PIN
                    <div className="relative mt-1.5">
                      <input
                        type={showPin ? 'text' : 'password'}
                        required
                        inputMode="numeric"
                        maxLength={6}
                        value={pin}
                        onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="••••••"
                        className="w-full rounded-2xl border border-[#e2e0ee] bg-[#f8f7fd] pl-4 pr-11 py-3 text-sm font-mono-num tracking-widest text-[#0f1117] focus:outline-none focus:bg-white focus:border-[#0f1117]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPin((v) => !v)}
                        aria-label={showPin ? 'Hide PIN' : 'Show PIN'}
                        className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-[#5a606d] hover:text-[#0f1117]"
                      >
                        {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </label>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <label className="block text-xs font-semibold text-[#47556e]">
                    Student Full Name
                    <input
                      type="text"
                      required
                      value={studentName}
                      onChange={(e) => setStudentName(e.target.value)}
                      placeholder="e.g. Yusuf Adebayo"
                      className="mt-1.5 w-full rounded-2xl border border-[#e2e0ee] bg-[#f8f7fd] px-4 py-3 text-sm text-[#0f1117] focus:outline-none focus:bg-white focus:border-[#0f1117]"
                    />
                  </label>

                  <label className="block text-xs font-semibold text-[#47556e]">
                    Class
                    {classOptions.length > 0 ? (
                      <div className="mt-1.5 space-y-2">
                        <select
                          required={className !== '__custom__'}
                          value={className}
                          onChange={(e) => setClassName(e.target.value)}
                          className="w-full rounded-2xl border border-[#e2e0ee] bg-[#f8f7fd] px-4 py-3 text-sm text-[#0f1117] focus:outline-none focus:bg-white focus:border-[#0f1117]"
                        >
                          <option value="">Select class</option>
                          {classOptions.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                          <option value="__custom__">Other class...</option>
                        </select>
                        {className === '__custom__' && (
                          <input
                            type="text"
                            required
                            value={customClass}
                            onChange={(e) => setCustomClass(e.target.value)}
                            placeholder="e.g. JSS1 or SS2"
                            className="w-full rounded-2xl border border-[#e2e0ee] bg-[#f8f7fd] px-4 py-2.5 text-sm text-[#0f1117] focus:outline-none focus:bg-white focus:border-[#0f1117]"
                          />
                        )}
                      </div>
                    ) : (
                      <input
                        type="text"
                        required
                        value={customClass}
                        onChange={(e) => setCustomClass(e.target.value)}
                        placeholder="e.g. JSS1 or SS2"
                        className="mt-1.5 w-full rounded-2xl border border-[#e2e0ee] bg-[#f8f7fd] px-4 py-3 text-sm text-[#0f1117] focus:outline-none focus:bg-white focus:border-[#0f1117]"
                      />
                    )}
                  </label>

                  <label className="block text-xs font-semibold text-[#47556e]">
                    Parent Result PIN
                    <div className="relative mt-1.5">
                      <input
                        type={showPin ? 'text' : 'password'}
                        required
                        inputMode="numeric"
                        maxLength={6}
                        value={pin}
                        onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="••••••"
                        className="w-full rounded-2xl border border-[#e2e0ee] bg-[#f8f7fd] pl-4 pr-11 py-3 text-sm font-mono-num tracking-widest text-[#0f1117] focus:outline-none focus:bg-white focus:border-[#0f1117]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPin((v) => !v)}
                        aria-label={showPin ? 'Hide PIN' : 'Show PIN'}
                        className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-[#5a606d] hover:text-[#0f1117]"
                      >
                        {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </label>
                </div>
              )}

              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <p className="text-xs text-[#5a606d]">
                  Your school provides your 6-digit Parent Result PIN. Lookups lock for 1 hour after 3 failed attempts.
                </p>
                <button
                  type="submit"
                  disabled={lookupLoading}
                  className="inline-flex items-center justify-center gap-2 rounded-full bg-[#0f1117] text-white px-6 py-3 text-sm font-bold hover:opacity-90 disabled:opacity-50 clasra-transition whitespace-nowrap shrink-0"
                >
                  {lookupLoading ? 'Checking...' : 'View Result'}
                </button>
              </div>
            </form>

            {/* Error / Rate Limited */}
            {lookupData && (lookupData.outcome === 'invalid_credentials' || lookupData.outcome === 'rate_limited') && (
              <div className="rounded-[24px] bg-[#fef2f0] p-5 flex items-start gap-3 text-sm text-[#a62c1b]">
                <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold">Could not open result</div>
                  <p className="text-xs mt-0.5">{lookupData.error}</p>
                </div>
              </div>
            )}

            {/* Not Published */}
            {lookupData && lookupData.outcome === 'not_published' && (
              <div className="rounded-[24px] bg-[var(--clasra-sky)] p-6 space-y-1.5 text-[#0f1117]">
                <div className="font-display text-base font-bold">
                  Results not yet published for {lookupData.student?.name}
                </div>
                <p className="text-xs text-[#26466d]">
                  {lookupData.school?.name} · {lookupData.termName} ({lookupData.sessionName}). Check back once the Principal publishes your class report cards.
                </p>
              </div>
            )}

            {/* Fee Hold OR Payment Required */}
            {lookupData && (lookupData.outcome === 'fee_held' || lookupData.outcome === 'payment_required') && (
              <div className="rounded-[28px] bg-white p-6 sm:p-7 shadow-[0_12px_32px_rgba(15,17,23,0.06)] space-y-5">
                <div
                  className={`rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 ${
                    lookupData.outcome === 'fee_held' ? 'bg-[var(--clasra-butter)]' : 'bg-[var(--clasra-lavender)]'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <span className="w-10 h-10 rounded-full bg-white text-[#0f1117] flex items-center justify-center shrink-0">
                      <Lock className="w-4 h-4" />
                    </span>
                    <div>
                      <h3 className="font-display text-base font-bold text-[#0f1117]">
                        {lookupData.outcome === 'fee_held'
                          ? 'Result on hold — outstanding school fees'
                          : 'Result access payment required'}
                      </h3>
                      <p className="text-xs text-[#3b3a44] mt-0.5">
                        {lookupData.student?.name} ({lookupData.student?.admissionNumber}) · {lookupData.student?.className} {lookupData.student?.armName}
                        {lookupData.invoiceNumber ? ` · ${lookupData.invoiceNumber}` : ''}
                      </p>
                    </div>
                  </div>
                  <div className="text-left sm:text-right shrink-0">
                    <div className="text-[11px] font-semibold text-[#5a5040]">
                      {lookupData.outcome === 'fee_held' ? 'Balance Due' : 'Access Fee'}
                    </div>
                    <div className="font-display text-2xl font-extrabold text-[#0f1117] font-mono-num">
                      {formatNaira(
                        lookupData.outcome === 'fee_held'
                          ? lookupData.feeBalanceKobo || 0
                          : lookupData.accessFeeKobo || 0
                      )}
                    </div>
                  </div>
                </div>

                {lookupData.feeSummary && (
                  <FeePaymentHistoryCard feeSummary={lookupData.feeSummary} compact />
                )}

                <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-3">
                  <label className="flex-1 text-xs font-semibold text-[#47556e]">
                    Receipt / Confirmation Email
                    <input
                      type="email"
                      value={payerEmail}
                      onChange={(e) => setPayerEmail(e.target.value)}
                      placeholder="parent@example.com"
                      className="mt-1.5 w-full rounded-2xl border border-[#e2e0ee] bg-[#f8f7fd] px-4 py-3 text-sm text-[#0f1117] focus:outline-none focus:bg-white focus:border-[#0f1117]"
                    />
                  </label>
                  <button
                    type="button"
                    disabled={payLoading}
                    onClick={() =>
                      handleInitiatePayment(
                        lookupData.outcome === 'fee_held' ? 'school_fees' : 'result_access',
                        lookupData.outcome === 'fee_held'
                          ? Math.max(100, lookupData.feeBalanceKobo || 0)
                          : Math.max(100, lookupData.accessFeeKobo || 0)
                      )
                    }
                    className="inline-flex items-center justify-center gap-2 rounded-full bg-[var(--clasra-marigold)] text-[#0f1117] px-6 py-3 text-sm font-bold hover:brightness-95 disabled:opacity-50 clasra-transition whitespace-nowrap shrink-0"
                  >
                    <CreditCard className="w-4 h-4" />
                    {payLoading
                      ? 'Preparing...'
                      : lookupData.outcome === 'fee_held'
                        ? 'Pay School Fees'
                        : 'Pay & Unlock Result'}
                  </button>
                </div>

                {payNotice && (
                  <div
                    className={`rounded-2xl p-4 text-xs space-y-1.5 ${
                      payNotice.tone === 'ok'
                        ? 'bg-[var(--clasra-mint)] text-[#185a31]'
                        : payNotice.tone === 'error'
                          ? 'bg-[#fef2f0] text-[#a62c1b]'
                          : 'bg-[var(--clasra-sky)] text-[#1b3a5f]'
                    }`}
                  >
                    <p className="font-semibold">{payNotice.message}</p>
                    {payNotice.reference && (
                      <p className="font-mono-num">
                        Reference: <strong>{payNotice.reference}</strong>
                      </p>
                    )}
                    {payNotice.schoolContact && (
                      <p>School Bursary: {payNotice.schoolContact}</p>
                    )}
                    {payNotice.authUrl && (
                      <a
                        href={payNotice.authUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 mt-1 rounded-full bg-[#0f1117] text-white px-4 py-2 font-semibold"
                      >
                        Proceed to Paystack Checkout
                      </a>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Authorized: Full Official Report Card */}
            {lookupData?.allowed && lookupData.reportCard && (
              <article className="rounded-[28px] bg-white p-6 sm:p-8 shadow-[0_14px_36px_rgba(15,17,23,0.08)] space-y-6">
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--clasra-line)] pb-5">
                  <div className="flex items-center gap-3.5">
                    <div className="w-12 h-12 rounded-2xl bg-[#0f1117] text-[var(--clasra-marigold)] font-display font-extrabold text-base flex items-center justify-center shrink-0">
                      {lookupData.school?.logoText || 'RA'}
                    </div>
                    <div>
                      <h3 className="font-display text-xl font-extrabold text-[#0f1117] leading-tight">
                        {lookupData.school?.name}
                      </h3>
                      <p className="text-xs text-[#5a606d]">
                        {lookupData.termName} · {lookupData.sessionName} Official Report Card
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 no-print">
                    <button
                      type="button"
                      onClick={() => copyCode(lookupData.reportCard!.verificationCode)}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[var(--clasra-mint)] text-[#185a31] px-3.5 py-2 text-xs font-bold hover:brightness-95 whitespace-nowrap shrink-0"
                    >
                      {copiedCode ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      {copiedCode ? 'Copied' : lookupData.reportCard.verificationCode}
                    </button>
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[#0f1117] text-white px-4 py-2 text-xs font-bold hover:opacity-90 whitespace-nowrap shrink-0"
                    >
                      <Printer className="w-3.5 h-3.5" /> Print / PDF
                    </button>
                  </div>
                </div>

                {/* Summary Bento Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="rounded-2xl bg-[var(--clasra-lavender)] p-4">
                    <div className="text-[11px] font-semibold text-[#4e3a87]">Student</div>
                    <div className="font-display text-sm font-bold text-[#0f1117] mt-0.5 truncate">
                      {lookupData.reportCard.studentName}
                    </div>
                    <div className="text-[11px] text-[#5a606d] font-mono-num">
                      {lookupData.reportCard.admissionNumber}
                    </div>
                  </div>
                  <div className="rounded-2xl bg-[var(--clasra-sky)] p-4">
                    <div className="text-[11px] font-semibold text-[#1c406c]">Class</div>
                    <div className="font-display text-lg font-extrabold text-[#0f1117] mt-0.5">
                      {lookupData.reportCard.className} {lookupData.reportCard.armName}
                    </div>
                  </div>
                  <div className="rounded-2xl bg-[var(--clasra-butter)] p-4">
                    <div className="text-[11px] font-semibold text-[#6b5311]">Average</div>
                    <div className="font-display text-xl font-extrabold text-[#0f1117] font-mono-num mt-0.5">
                      {lookupData.reportCard.averageScore.toFixed(1)}%
                    </div>
                  </div>
                  <div className="rounded-2xl bg-[var(--clasra-mint)] p-4">
                    <div className="text-[11px] font-semibold text-[#185a31]">Position</div>
                    <div className="font-display text-xl font-extrabold text-[#0f1117] font-mono-num mt-0.5">
                      {formatOrdinal(lookupData.reportCard.position)}
                      <span className="text-xs font-semibold text-[#185a31] ml-1">
                        / {lookupData.reportCard.classSize}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Subject Scores Table */}
                <div className="overflow-x-auto rounded-2xl border border-[var(--clasra-line)]">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-[#f7f6fc] text-xs font-semibold text-[#4b515c]">
                      <tr>
                        <th className="py-3 px-4">Subject</th>
                        <th className="py-3 px-3 text-right">CA 1</th>
                        <th className="py-3 px-3 text-right">CA 2</th>
                        <th className="py-3 px-3 text-right">Exam</th>
                        <th className="py-3 px-3 text-right">Total</th>
                        <th className="py-3 px-3 text-center">Grade</th>
                        <th className="py-3 px-4">Remark</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#f2f1f8]">
                      {lookupData.reportCard.subjects.map((sub) => (
                        <tr key={sub.subjectId}>
                          <td className="py-3 px-4 font-semibold text-[#0f1117]">{sub.subjectName}</td>
                          <td className="py-3 px-3 text-right font-mono-num">{sub.scores.ca1 ?? '—'}</td>
                          <td className="py-3 px-3 text-right font-mono-num">{sub.scores.ca2 ?? '—'}</td>
                          <td className="py-3 px-3 text-right font-mono-num">{sub.scores.exam ?? '—'}</td>
                          <td className="py-3 px-3 text-right font-mono-num font-bold text-[#0f1117]">{sub.roundedTotal}</td>
                          <td className="py-3 px-3 text-center font-mono-num font-bold text-[#0f1117]">{sub.grade}</td>
                          <td className="py-3 px-4 text-xs text-[#5a606d]">{sub.remark}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Remarks & Attendance */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                  <div className="rounded-2xl bg-[#f8f7fd] p-4 space-y-1">
                    <div className="font-bold text-[#0f1117]">Form Teacher&apos;s Remark</div>
                    <p className="text-[#4b515c] leading-relaxed">{lookupData.reportCard.formTeacherRemark}</p>
                  </div>
                  <div className="rounded-2xl bg-[#f8f7fd] p-4 space-y-1">
                    <div className="font-bold text-[#0f1117]">Principal&apos;s Remark</div>
                    <p className="text-[#4b515c] leading-relaxed">{lookupData.reportCard.principalRemark}</p>
                  </div>
                </div>

                {lookupData.feeSummary && (
                  <FeePaymentHistoryCard feeSummary={lookupData.feeSummary} />
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#5a606d] pt-2 border-t border-[var(--clasra-line)]">
                  <span>
                    Attendance: <strong className="text-[#0f1117] tabular-nums">{lookupData.reportCard.attendancePresent} / {lookupData.reportCard.attendanceTotal} days</strong>
                  </span>
                  <span className="font-mono-num">
                    Verification Code: <strong className="text-[#0f1117]">{lookupData.reportCard.verificationCode}</strong> · v{lookupData.reportCard.version}
                  </span>
                </div>
              </article>
            )}
          </div>
        )}

        {/* TAB 2: Public Verification Code Checker */}
        {portalTab === 'verify' && (
          <div className="space-y-6">
            <form
              onSubmit={handleVerify}
              className="rounded-[28px] bg-white p-6 sm:p-7 shadow-[0_12px_32px_rgba(15,17,23,0.06)] space-y-4"
            >
              <div>
                <h3 className="font-display text-lg font-bold text-[#0f1117]">
                  Verify Report Card Authenticity
                </h3>
                <p className="text-xs text-[#5a606d] mt-1">
                  Enter the verification code printed on any official report card (e.g. <span className="font-mono-num font-semibold text-[#0f1117]">VRF-RFA-2026-001-V1</span>).
                </p>
              </div>
              <div className="flex flex-col sm:flex-row gap-3">
                <input
                  type="text"
                  required
                  value={verifyCode}
                  onChange={(e) => setVerifyCode(e.target.value)}
                  placeholder="VRF-RFA-2026-001-V1"
                  className="flex-1 rounded-2xl border border-[#e2e0ee] bg-[#f8f7fd] px-4 py-3 text-sm font-mono-num uppercase text-[#0f1117] focus:outline-none focus:bg-white focus:border-[#0f1117]"
                />
                <button
                  type="submit"
                  disabled={verifyLoading}
                  className="inline-flex items-center justify-center gap-2 rounded-full bg-[#0f1117] text-white px-6 py-3 text-sm font-bold hover:opacity-90 disabled:opacity-50 clasra-transition whitespace-nowrap shrink-0"
                >
                  <ShieldCheck className="w-4 h-4" />
                  {verifyLoading ? 'Verifying...' : 'Verify Code'}
                </button>
              </div>
              {verifyError && (
                <p className="text-xs font-semibold text-[#a62c1b]">{verifyError}</p>
              )}
            </form>

            {verifyData && !verifyData.found && (
              <div className="rounded-[24px] bg-[#fef2f0] p-6 flex items-start gap-3 text-[#a62c1b]">
                <XCircle className="w-6 h-6 shrink-0 mt-0.5" />
                <div>
                  <h4 className="font-display text-base font-bold">Verification code not found</h4>
                  <p className="text-xs mt-1">
                    No published report card matches <span className="font-mono-num font-semibold">{verifyData.verificationCode}</span>. Double-check the printed code or contact the school directly.
                  </p>
                </div>
              </div>
            )}

            {verifyData && verifyData.found && (
              <div
                className={`rounded-[28px] p-6 sm:p-7 space-y-4 ${
                  verifyData.status === 'current' ? 'bg-[var(--clasra-mint)]' : 'bg-[var(--clasra-butter)]'
                }`}
              >
                <div className="flex items-start gap-3">
                  <span className="w-11 h-11 rounded-full bg-white text-[#0f1117] flex items-center justify-center shrink-0">
                    <FileCheck2 className="w-5 h-5" />
                  </span>
                  <div>
                    <h4 className="font-display text-lg font-extrabold text-[#0f1117]">
                      {verifyData.status === 'current'
                        ? 'Authentic & Current Report Card'
                        : 'Replaced by a Newer Version'}
                    </h4>
                    <p className="text-xs text-[#26342a] mt-0.5">
                      {verifyData.schoolName} · {verifyData.termName} ({verifyData.sessionName})
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div className="rounded-2xl bg-white/80 p-3.5">
                    <div className="text-[#5a606d]">Student</div>
                    <div className="font-bold text-[#0f1117] mt-0.5">{verifyData.studentName}</div>
                  </div>
                  <div className="rounded-2xl bg-white/80 p-3.5">
                    <div className="text-[#5a606d]">Class</div>
                    <div className="font-bold text-[#0f1117] mt-0.5">{verifyData.className} {verifyData.armName}</div>
                  </div>
                  <div className="rounded-2xl bg-white/80 p-3.5">
                    <div className="text-[#5a606d]">Average</div>
                    <div className="font-bold text-[#0f1117] font-mono-num mt-0.5">{verifyData.averageScore?.toFixed(1)}%</div>
                  </div>
                  <div className="rounded-2xl bg-white/80 p-3.5">
                    <div className="text-[#5a606d]">Position</div>
                    <div className="font-bold text-[#0f1117] font-mono-num mt-0.5">
                      {verifyData.position ? `${formatOrdinal(verifyData.position)} / ${verifyData.classSize}` : '—'}
                    </div>
                  </div>
                </div>
                <p className="text-[11px] font-mono-num text-[#26342a]">
                  Code: <strong>{verifyData.verificationCode}</strong> · Version {verifyData.version}
                </p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
