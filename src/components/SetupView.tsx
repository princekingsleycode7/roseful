import React, { useState } from 'react';
import { Check, Lock, Plus, ShieldCheck } from 'lucide-react';
import { validateGradingBands } from '../domain/grading';
import { validateAssessmentScheme } from '../domain/assessment';
import { AppRole, LevelBand, SchoolConfig, WorkspaceState } from '../domain/types';

export interface ProviderStatusMap {
  [key: string]: { name: string; connected: boolean; envVar?: string };
}

interface SetupViewProps {
  state: WorkspaceState;
  role: AppRole;
  providers: ProviderStatusMap;
  onUpdateSchool: (patch: Partial<SchoolConfig>, summary: string) => void;
  onAddClass: (name: string, band: LevelBand, arms: string[]) => void;
  onAddSubject: (code: string, name: string, band: LevelBand | 'both', track: 'core' | 'science' | 'arts' | 'commercial' | 'elective') => void;
  onAddAudit: (action: string, entityType: string, summary: string) => void;
  onUpdateScheme: (schemeId: string, maxScores: Record<string, number>) => void;
}

export const SetupView: React.FC<SetupViewProps> = ({
  state,
  role,
  providers,
  onUpdateSchool,
  onAddClass,
  onAddSubject,
  onUpdateScheme,
}) => {
  const canEditSettings =
    role === AppRole.OWNER || role === AppRole.PRINCIPAL || role === AppRole.ADMIN_OFFICER;
  const canManageStructure = canEditSettings;

  const [schoolName, setSchoolName] = useState(state.school.name);
  const [motto, setMotto] = useState(state.school.motto);
  const [primaryColor, setPrimaryColor] = useState(state.school.primaryColor);
  const [accentColor, setAccentColor] = useState(state.school.accentColor);
  const [savedNotice, setSavedNotice] = useState('');

  const [newClassName, setNewClassName] = useState('');
  const [newClassBand, setNewClassBand] = useState<LevelBand>(LevelBand.SENIOR);
  const [newClassArms, setNewClassArms] = useState('Science, Arts');

  const [newSubCode, setNewSubCode] = useState('');
  const [newSubName, setNewSubName] = useState('');
  const [newSubTrack, setNewSubTrack] = useState<'core' | 'science' | 'arts' | 'commercial' | 'elective'>('core');

  const [schemeDraft, setSchemeDraft] = useState<Record<string, number>>(() => {
    const def = state.assessmentSchemes[0];
    return Object.fromEntries((def?.components || []).map((c) => [c.key, c.maxScore]));
  });
  const [schemeError, setSchemeError] = useState('');

  const handleSaveBrand = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditSettings) return;
    onUpdateSchool(
      {
        name: schoolName.trim() || state.school.name,
        motto: motto.trim(),
        primaryColor,
        accentColor,
      },
      `Updated white-label branding for ${schoolName.trim()}`
    );
    setSavedNotice('School branding saved.');
    setTimeout(() => setSavedNotice(''), 2500);
  };

  const handleSaveScheme = () => {
    const target = state.assessmentSchemes[0];
    if (!target) return;
    const updated = {
      ...target,
      components: target.components.map((c) => ({
        ...c,
        maxScore: Number(schemeDraft[c.key] ?? c.maxScore),
      })),
    };
    const check = validateAssessmentScheme(updated);
    if (!check.valid) {
      setSchemeError(check.errors.join(' '));
      return;
    }
    setSchemeError('');
    onUpdateScheme(target.id, schemeDraft);
    setSavedNotice('Assessment weights updated.');
    setTimeout(() => setSavedNotice(''), 2500);
  };

  return (
    <div className="space-y-6">
      {!canEditSettings && (
        <div className="clasra-kpi rounded-2xl bg-[var(--clasra-butter)] px-5 py-3.5 text-sm text-[#6b5614] flex items-center gap-2.5">
          <Lock className="w-4 h-4 shrink-0" />
          School branding, 2FA policy, and grading scales are restricted to Owner or Principal roles.
        </div>
      )}

      {/* White-Label Branding & Security Policy */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form onSubmit={handleSaveBrand} className="lg:col-span-7 clasra-card rounded-[26px] p-6 space-y-5">
          <div className="flex items-center justify-between pb-3 border-b border-[#eceff6]">
            <div>
              <h2 className="font-display text-lg font-bold text-[#141517]">White-Label School Identity</h2>
              <p className="text-xs text-[#5a606d] mt-0.5">Shown on report cards, receipts, and your verification portal.</p>
            </div>
            {savedNotice && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--clasra-mint)] px-3 py-1 text-xs font-semibold text-[#1c6b3a]">
                <Check className="w-3.5 h-3.5" /> {savedNotice}
              </span>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block text-xs font-medium text-[#5c626d]">
              School Name
              <input
                type="text"
                value={schoolName}
                onChange={(e) => setSchoolName(e.target.value)}
                disabled={!canEditSettings}
                className="mt-1.5 w-full rounded-xl border border-[#dfe3ea] px-3.5 py-2.5 text-sm text-[#141517] disabled:bg-[#f6f7f9]"
              />
            </label>
            <label className="block text-xs font-medium text-[#5c626d]">
              Motto
              <input
                type="text"
                value={motto}
                onChange={(e) => setMotto(e.target.value)}
                disabled={!canEditSettings}
                className="mt-1.5 w-full rounded-xl border border-[#dfe3ea] px-3.5 py-2.5 text-sm text-[#141517] disabled:bg-[#f6f7f9]"
              />
            </label>
            <label className="block text-xs font-medium text-[#5c626d]">
              Primary Brand Colour
              <div className="mt-1.5 flex items-center gap-2">
                <input
                  type="color"
                  value={primaryColor}
                  onChange={(e) => setPrimaryColor(e.target.value)}
                  disabled={!canEditSettings}
                  className="h-10 w-12 rounded-lg border border-[#dfe3ea] cursor-pointer"
                />
                <input
                  type="text"
                  value={primaryColor}
                  onChange={(e) => setPrimaryColor(e.target.value)}
                  disabled={!canEditSettings}
                  className="flex-1 rounded-xl border border-[#dfe3ea] px-3 py-2 text-sm font-mono-num"
                />
              </div>
            </label>
            <label className="block text-xs font-medium text-[#5c626d]">
              Accent Colour
              <div className="mt-1.5 flex items-center gap-2">
                <input
                  type="color"
                  value={accentColor}
                  onChange={(e) => setAccentColor(e.target.value)}
                  disabled={!canEditSettings}
                  className="h-10 w-12 rounded-lg border border-[#dfe3ea] cursor-pointer"
                />
                <input
                  type="text"
                  value={accentColor}
                  onChange={(e) => setAccentColor(e.target.value)}
                  disabled={!canEditSettings}
                  className="flex-1 rounded-xl border border-[#dfe3ea] px-3 py-2 text-sm font-mono-num"
                />
              </div>
            </label>
          </div>
          {canEditSettings && (
            <button
              type="submit"
              className="rounded-full bg-[#141517] text-white px-5 py-2.5 text-sm font-semibold hover:opacity-90 clasra-transition"
            >
              Save branding
            </button>
          )}
        </form>

        {/* Security & 2FA Policy */}
        <div className="lg:col-span-5 clasra-kpi rounded-[26px] bg-[var(--clasra-sky)] p-6 space-y-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-bold text-[#141517]">Security &amp; 2FA Policy</h2>
              <p className="text-xs text-[#4f5d75] mt-1">
                Applies to Owner, Principal, and Bursar accounts.
              </p>
            </div>
            <ShieldCheck className="w-5 h-5 text-[#141517] shrink-0" />
          </div>

          <div className="rounded-2xl bg-white p-4 flex items-center justify-between gap-4">
            <div>
              <div className="text-sm font-semibold text-[#141517]">Require 2FA sign-in</div>
              <div className="text-xs text-[#666b75]">
                {state.school.requireMfaForAdmins ? 'Enabled (recommended)' : 'Turned off in settings'}
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={state.school.requireMfaForAdmins}
              aria-label="Toggle 2FA requirement for Owner, Principal and Bursar"
              disabled={!canEditSettings}
              onClick={() =>
                onUpdateSchool(
                  { requireMfaForAdmins: !state.school.requireMfaForAdmins },
                  `${!state.school.requireMfaForAdmins ? 'Enabled' : 'Disabled'} 2FA requirement for admin roles`
                )
              }
              className={`w-12 h-7 rounded-full p-1 clasra-transition shrink-0 ${
                state.school.requireMfaForAdmins ? 'bg-[#141517]' : 'bg-[#cbd2dc]'
              } ${!canEditSettings ? 'opacity-50 cursor-not-allowed' : ''}`}
            >
              <span
                className={`block w-5 h-5 rounded-full bg-white clasra-transition ${
                  state.school.requireMfaForAdmins ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          <div className="grid grid-cols-3 gap-3 text-center">
            <div className="rounded-2xl bg-white/80 p-3">
              <div className="font-display text-lg font-bold text-[#141517] font-mono-num">
                {state.school.resultPinLength} digits
              </div>
              <div className="text-[11px] text-[#566276]">OTP / PIN</div>
            </div>
            <div className="rounded-2xl bg-white/80 p-3">
              <div className="font-display text-lg font-bold text-[#141517] font-mono-num">
                {state.school.resultOtpExpiryMinutes}m
              </div>
              <div className="text-[11px] text-[#566276]">Expiry</div>
            </div>
            <div className="rounded-2xl bg-white/80 p-3">
              <div className="font-display text-lg font-bold text-[#141517] font-mono-num">
                {state.school.resultMaxLookupAttempts} tries
              </div>
              <div className="text-[11px] text-[#566276]">Max lookup</div>
            </div>
          </div>
        </div>
      </div>

      {/* School-facing System Status (no vendor names or env keys exposed) */}
      <section className="clasra-kpi rounded-[26px] bg-[#eaf9f0] border-[#bfe8cf] p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-full bg-white text-[#185a31] shadow-xs flex items-center justify-center shrink-0">
              <Check className="w-6 h-6" />
            </div>
            <div>
              <h2 className="font-display text-lg font-bold text-[#0f1117]">
                All systems operational
              </h2>
              <p className="text-xs text-[#5a606d] mt-0.5">
                Core workspace, report cards, verification portal, and school records are running smoothly.
              </p>
            </div>
          </div>
          <div className="text-xs font-semibold text-[#185a31] bg-[var(--clasra-mint)] px-4 py-2 rounded-full whitespace-nowrap">
            {Object.values(providers).some((p) => p?.connected) ? 'Healthy · Online' : 'Core Ready'}
          </div>
        </div>
      </section>

      {/* Classes, Subjects & Assessment Weights */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="clasra-card rounded-[26px] p-6 space-y-4">
          <div className="pb-3 border-b border-[#eceff6] flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-lg font-bold text-[#141517]">Classes &amp; Arms</h2>
              <p className="text-xs text-[#5a606d] mt-0.5">{state.classes.length} active classes configured</p>
            </div>
          </div>
          <div className="clasra-panel-soft rounded-2xl px-4 py-1 divide-y divide-[#e4e7f1]">
            {state.classes.map((c) => (
              <div key={c.id} className="py-2.5 flex items-center justify-between gap-2 text-sm">
                <div>
                  <span className="font-semibold text-[#141517]">{c.name}</span>
                  <span className="text-xs text-[#6a7180] ml-2">
                    {c.levelBand === LevelBand.JUNIOR ? 'Junior Secondary' : 'Senior Secondary'}
                  </span>
                </div>
                <span className="text-xs font-medium text-[#3b4250] bg-white border border-[#dfe3ee] rounded-full px-2.5 py-0.5">
                  {c.arms.join(' · ')}
                </span>
              </div>
            ))}
          </div>
          {canManageStructure && (
            <div className="pt-2 flex flex-wrap gap-2">
              <input
                type="text"
                placeholder="Class (e.g. JSS4)"
                value={newClassName}
                onChange={(e) => setNewClassName(e.target.value)}
                className="flex-1 min-w-[110px] rounded-xl border border-[#dfe3ea] px-3 py-2 text-sm"
              />
              <select
                value={newClassBand}
                onChange={(e) => setNewClassBand(e.target.value as LevelBand)}
                className="rounded-xl border border-[#dfe3ea] px-3 py-2 text-sm bg-white"
              >
                <option value={LevelBand.JUNIOR}>Junior</option>
                <option value={LevelBand.SENIOR}>Senior</option>
              </select>
              <input
                type="text"
                placeholder="Arms (comma sep)"
                value={newClassArms}
                onChange={(e) => setNewClassArms(e.target.value)}
                className="flex-1 min-w-[130px] rounded-xl border border-[#dfe3ea] px-3 py-2 text-sm"
              />
              <button
                type="button"
                onClick={() => {
                  if (!newClassName.trim()) return;
                  onAddClass(
                    newClassName.trim().toUpperCase(),
                    newClassBand,
                    newClassArms.split(',').map((a) => a.trim()).filter(Boolean)
                  );
                  setNewClassName('');
                }}
                className="inline-flex items-center gap-1 rounded-full bg-[#141517] text-white px-4 py-2 text-xs font-semibold"
              >
                <Plus className="w-3.5 h-3.5" /> Add
              </button>
            </div>
          )}
        </section>

        <section className="clasra-card rounded-[26px] p-6 space-y-4">
          <div className="pb-3 border-b border-[#eceff6] flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-lg font-bold text-[#141517]">Subjects &amp; Tracks</h2>
              <p className="text-xs text-[#5a606d] mt-0.5">{state.subjects.length} subjects available</p>
            </div>
          </div>
          <div className="clasra-panel-soft rounded-2xl px-4 py-1 divide-y divide-[#e4e7f1] max-h-[260px] overflow-y-auto">
            {state.subjects.map((sub) => (
              <div key={sub.id} className="py-2 flex items-center justify-between gap-2 text-sm">
                <div>
                  <span className="font-mono-num text-xs font-semibold text-[#5a606d] mr-2">{sub.code}</span>
                  <span className="font-medium text-[#141517]">{sub.name}</span>
                </div>
                <span className="text-[11px] font-medium text-[#3b4250] bg-white border border-[#dfe3ee] rounded-full px-2.5 py-0.5 capitalize">
                  {sub.track}
                </span>
              </div>
            ))}
          </div>
          {canManageStructure && (
            <div className="pt-2 flex flex-wrap gap-2">
              <input
                type="text"
                placeholder="Code"
                value={newSubCode}
                onChange={(e) => setNewSubCode(e.target.value)}
                className="w-20 rounded-xl border border-[#dfe3ea] px-3 py-2 text-sm uppercase"
              />
              <input
                type="text"
                placeholder="Subject name"
                value={newSubName}
                onChange={(e) => setNewSubName(e.target.value)}
                className="flex-1 min-w-[130px] rounded-xl border border-[#dfe3ea] px-3 py-2 text-sm"
              />
              <select
                value={newSubTrack}
                onChange={(e) => setNewSubTrack(e.target.value as any)}
                className="rounded-xl border border-[#dfe3ea] px-3 py-2 text-sm bg-white"
              >
                <option value="core">Core</option>
                <option value="science">Science</option>
                <option value="arts">Arts</option>
                <option value="commercial">Commercial</option>
              </select>
              <button
                type="button"
                onClick={() => {
                  if (!newSubCode.trim() || !newSubName.trim()) return;
                  onAddSubject(newSubCode.trim().toUpperCase(), newSubName.trim(), 'both', newSubTrack);
                  setNewSubCode('');
                  setNewSubName('');
                }}
                className="inline-flex items-center gap-1 rounded-full bg-[#141517] text-white px-4 py-2 text-xs font-semibold"
              >
                <Plus className="w-3.5 h-3.5" /> Add
              </button>
            </div>
          )}
        </section>
      </div>

      {/* Assessment Weights & Grading Scales */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-4 clasra-card rounded-[26px] p-6 space-y-4">
          <div className="pb-3 border-b border-[#eceff6]">
            <h2 className="font-display text-lg font-bold text-[#141517]">Assessment Weights</h2>
            <p className="text-xs text-[#5a606d] mt-0.5">Must sum strictly to 100 marks.</p>
          </div>
          <div className="clasra-panel-soft rounded-2xl p-3.5 space-y-2.5">
            {state.assessmentSchemes[0]?.components.map((comp) => (
              <label key={comp.key} className="flex items-center justify-between gap-2 text-sm">
                <span className="font-medium text-[#141517]">{comp.label}</span>
                <input
                  type="number"
                  value={schemeDraft[comp.key] ?? comp.maxScore}
                  disabled={!canEditSettings}
                  onChange={(e) => setSchemeDraft((prev) => ({ ...prev, [comp.key]: Number(e.target.value) }))}
                  className="w-24 rounded-xl border border-[#cfd4e3] bg-white px-3 py-1.5 text-right font-mono-num font-semibold"
                />
              </label>
            ))}
          </div>
          {schemeError && <p className="text-xs text-[#c94a38]">{schemeError}</p>}
          {canEditSettings && (
            <button
              type="button"
              onClick={handleSaveScheme}
              className="w-full rounded-full bg-[#141517] text-white px-4 py-2.5 text-xs font-semibold hover:opacity-90"
            >
              Validate &amp; save weights
            </button>
          )}
        </section>

        <section className="lg:col-span-8 clasra-card rounded-[26px] p-6 space-y-4">
          <div className="pb-3 border-b border-[#eceff6]">
            <h2 className="font-display text-lg font-bold text-[#141517]">Grading Scales (Half-Up Rounding)</h2>
            <p className="text-xs text-[#5a606d] mt-0.5">Each band maps score ranges to report card letter grades.</p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {state.gradingScales.map((scale, idx) => {
              const check = validateGradingBands(scale.bands);
              const bandHeader =
                idx % 2 === 0
                  ? 'bg-[#e9f2ff] border-b-[#cfe1fc]'
                  : 'bg-[#efeaff] border-b-[#ddd1fb]';
              return (
                <div key={scale.id} className="clasra-subcard rounded-[20px] overflow-hidden">
                  <div className={`px-4 py-3 border-b flex items-center justify-between gap-2 ${bandHeader}`}>
                    <div className="text-sm font-bold text-[#141517]">{scale.name}</div>
                    <span className="rounded-full bg-white/85 px-2.5 py-0.5 text-[11px] font-semibold text-[#1c6b3a]">
                      {check.valid ? 'Valid 0–100' : 'Invalid'}
                    </span>
                  </div>
                  <div className="p-4 grid grid-cols-3 gap-2 text-xs">
                    {scale.bands.map((b) => (
                      <div
                        key={b.grade}
                        className="clasra-panel-soft rounded-xl px-2.5 py-1.5 flex items-center justify-between font-mono-num"
                      >
                        <span className="font-bold text-[#141517]">{b.grade}</span>
                        <span className="text-[#5a606d]">{b.min}–{b.max}</span>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Append-Only Audit Log */}
      <section className="clasra-card rounded-[26px] p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#eceff6]">
          <h2 className="font-display text-lg font-bold text-[#141517]">Append-Only Audit Log</h2>
          <span className="rounded-full bg-[#f1f3f9] px-3 py-1 text-xs font-semibold text-[#4b515c] tabular-nums">
            {state.auditLog.length} immutable entries
          </span>
        </div>
        <div className="overflow-x-auto rounded-2xl border border-[#e4e7f1]">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="text-xs text-[#5a606d] bg-[#f6f7fc] border-b border-[#e4e7f1]">
                <th className="py-2.5 pl-4 pr-3 font-semibold">Action</th>
                <th className="py-2.5 pr-3 font-semibold">Actor</th>
                <th className="py-2.5 pr-3 font-semibold">Summary</th>
                <th className="py-2.5 pr-4 font-semibold text-right">Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#eceff6] bg-white">
              {state.auditLog.slice(0, 12).map((entry) => (
                <tr key={entry.id} className="hover:bg-[#fafbfe]">
                  <td className="py-2.5 pl-4 pr-3 font-mono-num text-xs font-semibold text-[#141517] whitespace-nowrap">
                    {entry.action}
                  </td>
                  <td className="py-2.5 pr-3 text-xs text-[#4b515c] whitespace-nowrap">
                    {entry.actorName} · {entry.actorRole}
                  </td>
                  <td className="py-2.5 pr-3 text-xs text-[#141517]">{entry.summary}</td>
                  <td className="py-2.5 pr-4 text-right text-xs text-[#6a7180] font-mono-num whitespace-nowrap">
                    {new Date(entry.createdAt).toLocaleDateString('en-NG')}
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
