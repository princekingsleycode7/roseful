import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Building2,
  Check,
  Copy,
  KeyRound,
  LogOut,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Unplug,
  UserCheck,
  UserX,
} from 'lucide-react';
import { apiFetch } from '../lib/authClient';
import { ProviderStatusMap } from './SetupView';

export interface SchoolAdminRecord {
  id: string;
  schoolName: string;
  email: string;
  status: 'active' | 'suspended';
  createdAt: string;
  updatedAt: string;
}

interface SuperAdminViewProps {
  superAdminEmail: string;
  logoText: string;
  providers?: ProviderStatusMap;
  onSignOut: () => void;
  onOpenSchoolWorkspace: () => void;
}

export const SuperAdminView: React.FC<SuperAdminViewProps> = ({
  superAdminEmail,
  logoText,
  providers,
  onSignOut,
  onOpenSchoolWorkspace,
}) => {
  const [schools, setSchools] = useState<SchoolAdminRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');

  const [schoolName, setSchoolName] = useState('');
  const [email, setEmail] = useState('');
  const [customPassword, setCustomPassword] = useState('');
  const [isCreating, setIsCreating] = useState(false);

  const [issuedCredentials, setIssuedCredentials] = useState<{
    schoolName: string;
    email: string;
    password: string;
    action: 'created' | 'reset';
  } | null>(null);
  const [copiedField, setCopiedField] = useState<'email' | 'password' | 'both' | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadSchools = async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const resp = await apiFetch('/api/super-admin/schools');
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        setErrorMsg(json.error || 'Could not load school accounts.');
        return;
      }
      setSchools(Array.isArray(json.schools) ? json.schools : []);
    } catch {
      setErrorMsg('Could not reach the server.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSchools();
  }, []);

  const handleCopy = async (text: string, field: 'email' | 'password' | 'both') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(field);
      window.setTimeout(() => setCopiedField(null), 1800);
    } catch {
      // Clipboard API unavailable in restricted contexts
    }
  };

  const handleIssueAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setIsCreating(true);
    try {
      const resp = await apiFetch('/api/super-admin/schools', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          schoolName: schoolName.trim(),
          email: email.trim().toLowerCase(),
          password: customPassword.trim() || undefined,
        }),
      });
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        setErrorMsg(json.error || 'Could not create school admin login.');
        return;
      }
      setSchools((prev) => [json.account, ...prev]);
      setIssuedCredentials({
        schoolName: json.account.schoolName,
        email: json.account.email,
        password: json.generatedPassword,
        action: 'created',
      });
      setSchoolName('');
      setEmail('');
      setCustomPassword('');
    } catch {
      setErrorMsg('Network error while creating school account.');
    } finally {
      setIsCreating(false);
    }
  };

  const handleResetPassword = async (acc: SchoolAdminRecord) => {
    setBusyId(acc.id);
    setErrorMsg('');
    try {
      const resp = await apiFetch(`/api/super-admin/schools/${acc.id}/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        setErrorMsg(json.error || 'Could not reset password.');
        return;
      }
      setSchools((prev) => prev.map((s) => (s.id === acc.id ? json.account : s)));
      setIssuedCredentials({
        schoolName: json.account.schoolName,
        email: json.account.email,
        password: json.generatedPassword,
        action: 'reset',
      });
    } catch {
      setErrorMsg('Failed to reset password.');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleStatus = async (acc: SchoolAdminRecord) => {
    const nextStatus = acc.status === 'active' ? 'suspended' : 'active';
    setBusyId(acc.id);
    setErrorMsg('');
    try {
      const resp = await apiFetch(`/api/super-admin/schools/${acc.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus }),
      });
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        setErrorMsg(json.error || 'Could not update school status.');
        return;
      }
      setSchools((prev) => prev.map((s) => (s.id === acc.id ? json.account : s)));
    } catch {
      setErrorMsg('Failed to update status.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (acc: SchoolAdminRecord) => {
    setBusyId(acc.id);
    setErrorMsg('');
    try {
      const resp = await apiFetch(`/api/super-admin/schools/${acc.id}`, {
        method: 'DELETE',
      });
      if (!resp.ok) {
        const json = await resp.json().catch(() => ({}));
        setErrorMsg(json.error || 'Could not delete account.');
        return;
      }
      setSchools((prev) => prev.filter((s) => s.id !== acc.id));
    } catch {
      setErrorMsg('Failed to delete account.');
    } finally {
      setBusyId(null);
    }
  };

  const activeCount = schools.filter((s) => s.status === 'active').length;
  const suspendedCount = schools.filter((s) => s.status === 'suspended').length;

  return (
    <div className="min-h-screen clasra-backdrop p-0 sm:p-4 lg:p-6 flex items-stretch justify-center">
      <div className="w-full max-w-[1280px] bg-[#141517] sm:rounded-[34px] flex flex-col overflow-hidden shadow-[0_24px_60px_rgba(20,21,23,0.14)] min-h-screen sm:min-h-[calc(100vh-3rem)]">
        {/* Top Obsidian Bar */}
        <header className="px-5 sm:px-8 py-5 flex flex-wrap items-center justify-between gap-3 text-white">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-[14px] bg-[var(--clasra-logo-bg)] text-[#141517] font-display font-extrabold text-sm flex items-center justify-center shrink-0">
              {logoText || 'CL'}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--clasra-sky-cta)]">
                <ShieldCheck className="w-3.5 h-3.5" /> Super Admin Console
              </div>
              <div className="text-xs text-[#a6aab3] truncate">{superAdminEmail}</div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenSchoolWorkspace}
              className="inline-flex items-center gap-1.5 rounded-full bg-[var(--clasra-sky-cta)] text-[#141517] px-4 py-2 text-xs font-bold hover:brightness-95"
            >
              School Workspace <ArrowRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center gap-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white px-4 py-2 text-xs font-semibold"
            >
              <LogOut className="w-3.5 h-3.5" /> Sign out
            </button>
          </div>
        </header>

        {/* Rounded Pure-White Inner Panel */}
        <main className="flex-1 bg-white sm:mx-3 sm:mb-3 sm:rounded-[28px] p-5 sm:p-8 space-y-6 min-w-0">
          {/* KPI Strip */}
          <div className="grid grid-cols-3 gap-3 sm:gap-4">
            <div className="rounded-[22px] bg-[var(--clasra-sky)] p-4 sm:p-5">
              <div className="font-display text-2xl sm:text-3xl font-bold font-mono-num text-[#141517]">
                {schools.length}
              </div>
              <div className="text-xs text-[#4f5d75] mt-0.5">Issued Schools</div>
            </div>
            <div className="rounded-[22px] bg-[var(--clasra-mint)] p-4 sm:p-5">
              <div className="font-display text-2xl sm:text-3xl font-bold font-mono-num text-[#141517]">
                {activeCount}
              </div>
              <div className="text-xs text-[#237a45] mt-0.5">Active</div>
            </div>
            <div className="rounded-[22px] bg-[var(--clasra-butter)] p-4 sm:p-5">
              <div className="font-display text-2xl sm:text-3xl font-bold font-mono-num text-[#141517]">
                {suspendedCount}
              </div>
              <div className="text-xs text-[#8c5d12] mt-0.5">Suspended</div>
            </div>
          </div>

          {/* One-Time Generated Credentials Banner */}
          {issuedCredentials && (
            <div className="rounded-[24px] bg-[#141517] text-white p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-[var(--clasra-sky-cta)]">
                    {issuedCredentials.action === 'created'
                      ? 'New School Admin Credentials Issued'
                      : 'School Admin Password Reset'}
                  </div>
                  <h2 className="font-display text-lg font-bold mt-0.5">
                    {issuedCredentials.schoolName}
                  </h2>
                  <p className="text-xs text-[#a6aab3] mt-1">
                    Copy and share these login details with the school now — the password is only shown once.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIssuedCredentials(null)}
                  className="text-xs text-[#a6aab3] hover:text-white"
                >
                  Dismiss
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="rounded-2xl bg-white/10 p-3.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[11px] text-[#a6aab3]">Email</div>
                    <div className="text-sm font-mono-num font-semibold truncate">
                      {issuedCredentials.email}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopy(issuedCredentials.email, 'email')}
                    className="p-2 rounded-xl bg-white/10 hover:bg-white/20 shrink-0"
                    aria-label="Copy email"
                  >
                    {copiedField === 'email' ? <Check className="w-4 h-4 text-[#72d699]" /> : <Copy className="w-4 h-4" />}
                  </button>
                </div>
                <div className="rounded-2xl bg-white/10 p-3.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[11px] text-[#a6aab3]">Password</div>
                    <div className="text-sm font-mono-num font-semibold truncate">
                      {issuedCredentials.password}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopy(issuedCredentials.password, 'password')}
                    className="p-2 rounded-xl bg-white/10 hover:bg-white/20 shrink-0"
                    aria-label="Copy password"
                  >
                    {copiedField === 'password' ? <Check className="w-4 h-4 text-[#72d699]" /> : <Copy className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={() =>
                  handleCopy(
                    `Clasra School Admin Login\nSchool: ${issuedCredentials.schoolName}\nEmail: ${issuedCredentials.email}\nPassword: ${issuedCredentials.password}`,
                    'both'
                  )
                }
                className="inline-flex items-center gap-2 rounded-full bg-[var(--clasra-sky-cta)] text-[#141517] px-5 py-2 text-xs font-bold"
              >
                {copiedField === 'both' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedField === 'both' ? 'Copied!' : 'Copy full login details'}
              </button>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-2xl bg-[#fef2f0] px-4 py-3 text-xs text-[#b83220] flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Issue New School Admin Account Form */}
            <section className="lg:col-span-5 rounded-[24px] border border-[#eceef2] p-5 sm:p-6 space-y-4">
              <div>
                <h2 className="font-display text-lg font-bold text-[#141517] flex items-center gap-2">
                  <Plus className="w-4 h-4" /> Issue School Admin Login
                </h2>
                <p className="text-xs text-[#666b75] mt-0.5">
                  Create an email and password so a school administrator can sign in and manage their school.
                </p>
              </div>

              <form onSubmit={handleIssueAccount} className="space-y-3.5">
                <label className="block text-xs font-semibold text-[#47556e]">
                  School Name
                  <input
                    type="text"
                    required
                    value={schoolName}
                    onChange={(e) => setSchoolName(e.target.value)}
                    placeholder="e.g. Crescent Heights College"
                    className="mt-1 w-full rounded-xl border border-[#dfe3ea] bg-[#f8f9fc] px-3.5 py-2.5 text-sm text-[#141517] focus:bg-white focus:border-[#141517] focus:outline-none"
                  />
                </label>

                <label className="block text-xs font-semibold text-[#47556e]">
                  School Admin Email
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="e.g. admin@crescentheights.edu.ng"
                    className="mt-1 w-full rounded-xl border border-[#dfe3ea] bg-[#f8f9fc] px-3.5 py-2.5 text-sm text-[#141517] focus:bg-white focus:border-[#141517] focus:outline-none"
                  />
                </label>

                <label className="block text-xs font-semibold text-[#47556e]">
                  Password <span className="font-normal text-[#8a909b]">(leave blank to auto-generate)</span>
                  <input
                    type="text"
                    value={customPassword}
                    onChange={(e) => setCustomPassword(e.target.value)}
                    placeholder="Auto-generated strong password"
                    className="mt-1 w-full rounded-xl border border-[#dfe3ea] bg-[#f8f9fc] px-3.5 py-2.5 text-sm font-mono-num text-[#141517] focus:bg-white focus:border-[#141517] focus:outline-none"
                  />
                </label>

                <button
                  type="submit"
                  disabled={isCreating}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-[#141517] text-white py-3 text-xs font-semibold hover:opacity-90 disabled:opacity-50"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  {isCreating ? 'Creating...' : 'Generate School Admin Account'}
                </button>
              </form>
            </section>

            {/* Issued School Admin Accounts List */}
            <section className="lg:col-span-7 rounded-[24px] border border-[#eceef2] p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-lg font-bold text-[#141517]">
                  Issued School Accounts ({schools.length})
                </h2>
                <button
                  type="button"
                  onClick={loadSchools}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#4b515c] hover:text-[#141517]"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Refresh
                </button>
              </div>

              {loading ? (
                <p className="py-8 text-center text-xs text-[#8a909b]">Loading school accounts...</p>
              ) : schools.length === 0 ? (
                <div className="rounded-2xl bg-[#f6f7f9] p-6 text-center space-y-1.5">
                  <Building2 className="w-7 h-7 mx-auto text-[#8a909b]" />
                  <p className="text-sm font-semibold text-[#141517]">No school logins issued yet</p>
                  <p className="text-xs text-[#666b75]">
                    Use the form to create a school administrator email and password.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-[#f2f4f7] rounded-2xl border border-[#eceef2] overflow-hidden">
                  {schools.map((acc) => {
                    const isBusy = busyId === acc.id;
                    return (
                      <div key={acc.id} className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-white">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-bold text-[#141517] truncate">
                              {acc.schoolName}
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold capitalize ${
                                acc.status === 'active'
                                  ? 'bg-[var(--clasra-mint)] text-[#1c6b3a]'
                                  : 'bg-[#fef2f0] text-[#b83220]'
                              }`}
                            >
                              {acc.status}
                            </span>
                          </div>
                          <div className="text-xs font-mono-num text-[#666b75] truncate mt-0.5">
                            {acc.email}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleResetPassword(acc)}
                            className="inline-flex items-center gap-1 rounded-full border border-[#dfe3ea] px-3 py-1.5 text-[11px] font-semibold text-[#141517] hover:bg-[#f6f7f9] disabled:opacity-50"
                          >
                            <KeyRound className="w-3 h-3" /> Reset password
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleToggleStatus(acc)}
                            className="inline-flex items-center gap-1 rounded-full border border-[#dfe3ea] px-3 py-1.5 text-[11px] font-semibold text-[#141517] hover:bg-[#f6f7f9] disabled:opacity-50"
                          >
                            {acc.status === 'active' ? (
                              <>
                                <UserX className="w-3 h-3" /> Suspend
                              </>
                            ) : (
                              <>
                                <UserCheck className="w-3 h-3" /> Activate
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            aria-label={`Delete ${acc.schoolName}`}
                            onClick={() => handleDelete(acc)}
                            className="inline-flex items-center justify-center rounded-full border border-[#e9c8c3] p-1.5 text-[#b83220] hover:bg-[#fef2f0] disabled:opacity-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          {/* Super-Admin-Only External Provider Connections */}
          {providers && (
            <section className="rounded-[24px] border border-[#eceef2] p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-lg font-bold text-[#141517]">
                    System &amp; External Provider Connections
                  </h2>
                  <p className="text-xs text-[#666b75] mt-0.5">
                    Visible only to Super Admins. Schools see a clean operational check inside Settings.
                  </p>
                </div>
                <span className="rounded-full bg-[#f4f6f9] px-3 py-1 text-[11px] font-semibold text-[#141517]">
                  {Object.values(providers).filter((p) => p?.connected).length} / {Object.keys(providers).length} connected
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {Object.entries(providers).map(([key, info]) => (
                  <div
                    key={key}
                    className={`rounded-[20px] p-4 flex items-center justify-between gap-3 ${
                      info.connected ? 'bg-[var(--clasra-mint)]' : 'bg-[#f6f7f9]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-[#141517] truncate">{info.name}</div>
                      <div className="text-[11px] font-mono-num text-[#566276] truncate mt-0.5">
                        {info.envVar || (info.connected ? 'Configured' : 'Pending setup')}
                      </div>
                      <div
                        className={`text-[11px] font-semibold mt-1 ${
                          info.connected ? 'text-[#1c6b3a]' : 'text-[#8c5d12]'
                        }`}
                      >
                        {info.connected ? 'Connected' : 'Not connected'}
                      </div>
                    </div>
                    {info.connected ? (
                      <Check className="w-5 h-5 text-[#1c6b3a] shrink-0" />
                    ) : (
                      <Unplug className="w-5 h-5 text-[#8a909b] shrink-0" />
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}
        </main>
      </div>
    </div>
  );
};
