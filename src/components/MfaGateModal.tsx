import React, { useState } from 'react';
import { ShieldCheck } from 'lucide-react';

interface MfaGateModalProps {
  schoolName: string;
  roleLabel: string;
  onVerify: () => void;
  onDisableNotice: () => void;
}

export const MfaGateModal: React.FC<MfaGateModalProps> = ({
  schoolName,
  roleLabel,
  onVerify,
  onDisableNotice,
}) => {
  const [code, setCode] = useState('');
  const [error, setError] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(code.trim())) {
      setError('Enter any valid 6-digit authenticator code.');
      return;
    }
    setError('');
    onVerify();
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#141517]/55 flex items-center justify-center p-4">
      <div className="bg-white rounded-[28px] max-w-md w-full p-7 space-y-5 shadow-xl">
        <div className="w-12 h-12 rounded-2xl bg-[var(--clasra-sky)] flex items-center justify-center text-[#141517]">
          <ShieldCheck className="w-6 h-6" />
        </div>
        <div>
          <h2 className="font-display text-xl font-bold text-[#141517]">Two-factor check required</h2>
          <p className="text-sm text-[#666b75] mt-1">
            {schoolName} requires a 6-digit verification code for <span className="font-semibold text-[#141517]">{roleLabel}</span> accounts. You can turn this off inside Settings.
          </p>
        </div>
        <form onSubmit={handleSubmit} className="space-y-4">
          <input
            type="text"
            inputMode="numeric"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            placeholder="000000"
            className="w-full text-center tracking-[0.5em] font-mono-num text-2xl font-bold rounded-2xl border border-[#dfe3ea] py-3.5 focus:outline-none focus:border-[#141517]"
          />
          {error && <p className="text-xs text-[#c94a38]">{error}</p>}
          <button
            type="submit"
            className="w-full rounded-full bg-[#141517] text-white py-3 text-sm font-semibold hover:opacity-90 clasra-transition"
          >
            Verify &amp; continue
          </button>
          <button
            type="button"
            onClick={onDisableNotice}
            className="w-full text-xs text-[#666b75] hover:text-[#141517] py-1"
          >
            Turn off 2FA in Settings
          </button>
        </form>
      </div>
    </div>
  );
};
