import React, { useState } from 'react';
import { CheckCircle2, KeyRound, Lock, ShieldAlert } from 'lucide-react';
import {
  DEFAULT_MAX_LOOKUP_ATTEMPTS,
  DEFAULT_OTP_EXPIRY_MINUTES,
  DEFAULT_PIN_LENGTH,
  evaluateResultAccess,
  isLookupLockedOut,
  isValidSixDigitCode,
  toLagosDateString,
} from '../domain/access';
import { formatNaira, nairaToKobo } from '../domain/money';
import { AccessAttempt, AccessMode, AccessRule, AppRole, WorkspaceState } from '../domain/types';

interface AccessViewProps {
  state: WorkspaceState;
  role: AppRole;
  paystackConnected: boolean;
  onUpdateRule: (rule: AccessRule) => void;
  onToggleWaiver: (studentId: string, grant: boolean, reason: string) => void;
  onLogAttempt: (attempt: AccessAttempt) => void;
  onOpenPublicPortal?: () => void;
}

function simpleHash(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `h_${(h >>> 0).toString(16)}`;
}

export const AccessView: React.FC<AccessViewProps> = ({
  state,
  role,
  paystackConnected,
  onUpdateRule,
  onToggleWaiver,
  onLogAttempt,
  onOpenPublicPortal,
}) => {
  const canEditRules =
    role === AppRole.OWNER || role === AppRole.PRINCIPAL || role === AppRole.ADMIN_OFFICER;
  const activeRule = state.accessRules[0];

  const [mode, setMode] = useState<AccessMode>(activeRule?.mode || AccessMode.FREE_UNTIL);
  const [priceNaira, setPriceNaira] = useState(String((activeRule?.priceKobo || 250000) / 100));
  const [freeUntilDate, setFreeUntilDate] = useState(
    activeRule?.freeUntilIso ? toLagosDateString(activeRule.freeUntilIso) : '2027-01-15'
  );
  const [enforceFeeHold, setEnforceFeeHold] = useState(activeRule?.enforceFeeHold ?? true);

  // Public lookup state
  const [admInput, setAdmInput] = useState(state.students[0]?.admissionNumber || '');
  const [codeInput, setCodeInput] = useState('');
  const [lookupResult, setLookupResult] = useState<{
    tone: 'ok' | 'warn' | 'error';
    message: string;
    verificationCode?: string;
  } | null>(null);
  const [waiverReason, setWaiverReason] = useState('Principal scholarship waiver');

  const handleSaveRule = () => {
    if (!canEditRules || !activeRule) return;
    let priceKobo = activeRule.priceKobo;
    try {
      priceKobo = Math.max(0, nairaToKobo(priceNaira || '0'));
    } catch {
      return;
    }
    onUpdateRule({
      ...activeRule,
      mode,
      priceKobo,
      freeUntilIso: `${freeUntilDate}T22:59:59Z`, // 23:59:59 Africa/Lagos
      enforceFeeHold,
    });
  };

  const handleLookup = (e: React.FormEvent) => {
    e.preventDefault();
    const nowIso = new Date().toISOString();
    const admNorm = admInput.trim().toUpperCase();
    const admHash = simpleHash(admNorm);
    const deviceHash = 'dev_browser';

    if (
      isLookupLockedOut(
        state.accessAttempts,
        admHash,
        nowIso,
        state.school.resultMaxLookupAttempts || DEFAULT_MAX_LOOKUP_ATTEMPTS,
        state.school.resultOtpExpiryMinutes || DEFAULT_OTP_EXPIRY_MINUTES
      )
    ) {
      onLogAttempt({
        id: `att-${Date.now()}`,
        admissionNumberHash: admHash,
        deviceHash,
        outcome: 'rate_limited',
        createdAt: nowIso,
      });
      setLookupResult({
        tone: 'error',
        message: 'Too many failed attempts. Lookup is temporarily locked for 1 hour.',
      });
      return;
    }

    const student = state.students.find((s) => s.admissionNumber.toUpperCase() === admNorm);
    const pinValid =
      student &&
      isValidSixDigitCode(codeInput, state.school.resultPinLength || DEFAULT_PIN_LENGTH) &&
      student.pinHash === codeInput.trim();

    if (!student || !pinValid) {
      onLogAttempt({
        id: `att-${Date.now()}`,
        admissionNumberHash: admHash,
        deviceHash,
        outcome: 'invalid_credentials',
        createdAt: nowIso,
      });
      // Always return the same generic error for any invalid combination
      setLookupResult({
        tone: 'error',
        message: 'Invalid admission number or verification code. Please check and try again.',
      });
      return;
    }

    const term = state.terms.find((t) => t.id === activeRule.termId);
    const card = state.reportCards.find((r) => r.studentId === student.id && r.status === 'current');
    const decision = evaluateResultAccess({
      isPublished: Boolean(term?.resultsPublishedAt && card),
      student,
      rule: activeRule,
      entitlements: state.entitlements,
      nowIso,
    });

    if (!decision.allowed) {
      onLogAttempt({
        id: `att-${Date.now()}`,
        admissionNumberHash: admHash,
        deviceHash,
        outcome: decision.reason,
        createdAt: nowIso,
      });
      if (decision.reason === 'fee_held') {
        setLookupResult({
          tone: 'warn',
          message: 'Result access is currently on hold pending fee clearance or principal waiver.',
        });
      } else if (decision.reason === 'payment_required') {
        setLookupResult({
          tone: 'warn',
          message: `Payment of ${formatNaira(decision.amountDueKobo || 0)} is required to download this result.${paystackConnected ? '' : ' Paystack is not connected yet on this server.'}`,
        });
      } else {
        setLookupResult({
          tone: 'warn',
          message: 'Results for this term have not been published yet.',
        });
      }
      return;
    }

    onLogAttempt({
      id: `att-${Date.now()}`,
      admissionNumberHash: admHash,
      deviceHash,
      outcome: 'ok',
      createdAt: nowIso,
    });
    setLookupResult({
      tone: 'ok',
      message: `Access granted (${decision.reason.replace('_', ' ')}). ${card?.studentName} — Average ${card?.averageScore.toFixed(2)}%`,
      verificationCode: card?.verificationCode,
    });
  };

  return (
    <div className="space-y-6">
      {onOpenPublicPortal && (
        <div className="rounded-[24px] bg-[var(--clasra-periwinkle)] p-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-extrabold text-[#0f1117]">
              Public Result &amp; Verification Portal
            </h2>
            <p className="text-xs text-[#1e1738]/80 mt-0.5">
              Share this no-login page with parents to check results, settle fees, or verify report card codes.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenPublicPortal}
            className="inline-flex items-center gap-2 rounded-full bg-[#0f1117] text-white px-5 py-2.5 text-xs font-bold hover:opacity-90 whitespace-nowrap shrink-0"
          >
            <KeyRound className="w-3.5 h-3.5" /> Open Public Portal
          </button>
        </div>
      )}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Public Result Lookup Portal */}
        <form onSubmit={handleLookup} className="xl:col-span-6 rounded-[24px] bg-[var(--clasra-sky)] p-6 space-y-4">
          <div className="flex items-start justify-between">
            <div>
              <h2 className="font-display text-lg font-bold text-[#141517]">Public Result Checker</h2>
              <p className="text-xs text-[#4f5d75] mt-0.5">
                6-digit PIN/OTP · 1-hour expiry · locked after {state.school.resultMaxLookupAttempts} failed tries.
              </p>
            </div>
            <KeyRound className="w-5 h-5 text-[#141517]" />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="text-xs font-semibold text-[#47556e]">
              Admission Number
              <input
                type="text"
                value={admInput}
                onChange={(e) => setAdmInput(e.target.value)}
                placeholder="CHC/2026/014"
                className="mt-1 w-full rounded-xl bg-white border border-[#dbe4f2] px-3.5 py-2.5 text-sm font-mono-num"
              />
            </label>
            <label className="text-xs font-semibold text-[#47556e]">
              6-Digit PIN / OTP
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={codeInput}
                onChange={(e) => setCodeInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="e.g. 482910"
                className="mt-1 w-full rounded-xl bg-white border border-[#dbe4f2] px-3.5 py-2.5 text-sm font-mono-num tracking-widest"
              />
            </label>
          </div>

          <button
            type="submit"
            className="w-full rounded-full bg-[#141517] text-white py-2.5 text-sm font-semibold hover:opacity-90 clasra-transition"
          >
            Check result
          </button>

          {lookupResult && (
            <div
              className={`rounded-2xl p-4 text-sm flex items-start gap-2.5 ${
                lookupResult.tone === 'ok'
                  ? 'bg-[var(--clasra-mint)] text-[#1c6b3a]'
                  : lookupResult.tone === 'warn'
                    ? 'bg-[var(--clasra-butter)] text-[#6b5614]'
                    : 'bg-[#fef2f0] text-[#b83220]'
              }`}
            >
              {lookupResult.tone === 'ok' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <div>
                <div className="font-medium">{lookupResult.message}</div>
                {lookupResult.verificationCode && (
                  <div className="text-xs font-mono-num mt-1">Verification: {lookupResult.verificationCode}</div>
                )}
              </div>
            </div>
          )}

          <p className="text-[11px] text-[#566276]">
            Demo test PINs: <span className="font-mono-num font-semibold">CHC/2026/014 → 482910</span> · <span className="font-mono-num font-semibold">CHC/2026/015 (fee hold) → 619304</span>
          </p>
        </form>

        {/* Access Policy Rule Editor */}
        <section className="xl:col-span-6 rounded-[24px] border border-[#eceef2] p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-bold text-[#141517]">Access Rules (Africa/Lagos)</h2>
            {!canEditRules && <Lock className="w-4 h-4 text-[#8a909b]" />}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="text-xs font-medium text-[#5c626d]">
              Access Mode
              <select
                value={mode}
                disabled={!canEditRules}
                onChange={(e) => setMode(e.target.value as AccessMode)}
                className="mt-1 w-full rounded-xl border border-[#dfe3ea] px-3 py-2 text-sm bg-white"
              >
                <option value={AccessMode.FREE}>Free for all</option>
                <option value={AccessMode.FREE_UNTIL}>Free until date, then paid</option>
                <option value={AccessMode.PAID}>Paid immediately</option>
              </select>
            </label>
            <label className="text-xs font-medium text-[#5c626d]">
              Result Access Price (₦)
              <input
                type="number"
                disabled={!canEditRules}
                value={priceNaira}
                onChange={(e) => setPriceNaira(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#dfe3ea] px-3 py-2 text-sm font-mono-num"
              />
            </label>
            {mode === AccessMode.FREE_UNTIL && (
              <label className="text-xs font-medium text-[#5c626d]">
                Free Until Date (WAT)
                <input
                  type="date"
                  disabled={!canEditRules}
                  value={freeUntilDate}
                  onChange={(e) => setFreeUntilDate(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#dfe3ea] px-3 py-2 text-sm"
                />
              </label>
            )}
            <label className="flex items-center gap-2 text-xs text-[#4b515c] pt-5">
              <input
                type="checkbox"
                disabled={!canEditRules}
                checked={enforceFeeHold}
                onChange={(e) => setEnforceFeeHold(e.target.checked)}
              />
              Hold results for fee defaulters
            </label>
          </div>
          {canEditRules && (
            <button
              type="button"
              onClick={handleSaveRule}
              className="rounded-full bg-[#141517] text-white px-5 py-2 text-xs font-semibold"
            >
              Save access rule
            </button>
          )}
        </section>
      </div>

      {/* Waivers & Fee Holds */}
      <section className="rounded-[24px] border border-[#eceef2] p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-lg font-bold text-[#141517]">Waivers &amp; Fee Hold Overrides</h2>
          <input
            type="text"
            placeholder="Waiver reason..."
            value={waiverReason}
            onChange={(e) => setWaiverReason(e.target.value)}
            className="rounded-full border border-[#dfe3ea] px-4 py-1.5 text-xs min-w-[220px]"
          />
        </div>
        <div className="divide-y divide-[#f2f4f7]">
          {state.students.map((st) => (
            <div key={st.id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-sm">
              <div>
                <span className="font-semibold text-[#141517]">{st.surname} {st.firstName}</span>
                <span className="text-xs font-mono-num text-[#8a909b] ml-2">{st.admissionNumber}</span>
                <div className="text-xs text-[#666b75]">
                  {st.hasFeeHold ? 'Fee hold active' : 'Cleared'} · {st.hasWaiver ? `Waiver: ${st.waiverReason}` : 'No waiver'}
                </div>
              </div>
              {canEditRules && (
                <button
                  type="button"
                  onClick={() => onToggleWaiver(st.id, !st.hasWaiver, waiverReason)}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-semibold ${
                    st.hasWaiver ? 'bg-[#f4f6f9] text-[#141517]' : 'bg-[var(--clasra-mint)] text-[#1c6b3a]'
                  }`}
                >
                  {st.hasWaiver ? 'Remove waiver' : 'Grant waiver'}
                </button>
              )}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
