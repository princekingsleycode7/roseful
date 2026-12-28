import React, { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import {
  Bell,
  CalendarDays,
  Camera,
  Download,
  FileSpreadsheet,
  KeyRound,
  LayoutGrid,
  LogOut,
  MessageSquare,
  MoreHorizontal,
  Search,
  Send,
  Settings,
  Sparkles,
  Users,
  Wallet,
  WifiOff,
  X,
} from 'lucide-react';
import principalAvatar from './assets/images/principal_avatar_1798268309385.jpg';
import {
  auth,
  loadWorkspaceFromFirestore,
  saveWorkspaceToFirestore,
  signOutUser,
  testFirestoreConnection,
} from './lib/firebase';
import { apiFetch, getAuthToken, setAuthToken } from './lib/authClient';
import { createInitialSeedState } from './lib/seedData';
import { createBlankSchoolState } from './lib/blankState';
import { createRosefulDemoState, ROSEFUL_DEMO_EMAIL } from './lib/rosefulDemoData';
import { applySchoolTheme } from './domain/theme';
import { formatNaira } from './domain/money';
import { applyPaymentIdempotent, buildReversingLedgerEntry } from './domain/fees';
import { canTransitionSheetStatus } from './domain/assessment';
import { resolveGrade } from './domain/grading';
import { generateParentPin } from './domain/access';
import {
  AccessRule,
  AiChatMessage,
  AppRole,
  AttendanceRecord,
  ExamTimetableSlot,
  FeeStructure,
  Guardian,
  Invoice,
  LevelBand,
  NotificationOutboxItem,
  PaymentRecord,
  ReportCard,
  SchoolConfig,
  ScoreSheet,
  SheetStatus,
  Student,
  TimetableSlot,
  Track,
  WorkspaceState,
} from './domain/types';
import { OverviewView } from './components/OverviewView';
import { ProviderStatusMap, SetupView } from './components/SetupView';
import { PeopleView } from './components/PeopleView';
import { CaptureView } from './components/CaptureView';
import { ResultsView } from './components/ResultsView';
import { AccessView } from './components/AccessView';
import { FeesView } from './components/FeesView';
import { CommsOpsView } from './components/CommsOpsView';
import { MfaGateModal } from './components/MfaGateModal';
import { AuthScreen } from './components/AuthScreen';
import { SuperAdminView } from './components/SuperAdminView';
import { ResultPortalView } from './components/ResultPortalView';
import { ParsedStudentImportRow } from './domain/importParser';

const DEMO_STORAGE_KEY = 'clasra_workspace_state_v1';

interface AdminSessionUser {
  email: string;
  role: 'super_admin' | 'school_admin';
  schoolName?: string;
  schoolAdminId?: string;
}

function getStorageKeyForUser(u: AdminSessionUser): string {
  if (u.role === 'school_admin') {
    const id = (u.schoolAdminId || u.email).replace(/[^a-zA-Z0-9_-]/g, '_');
    return `clasra_school_${id}_v1`;
  }
  return DEMO_STORAGE_KEY;
}

function loadWorkspaceForUser(u: AdminSessionUser): { storageKey: string; workspace: WorkspaceState } {
  const storageKey = getStorageKeyForUser(u);
  const isRosefulDemo =
    u.role === 'school_admin' && u.email.trim().toLowerCase() === ROSEFUL_DEMO_EMAIL;

  try {
    const saved = localStorage.getItem(storageKey);
    if (saved) {
      const parsed = JSON.parse(saved) as WorkspaceState;
      if (!isRosefulDemo || (Array.isArray(parsed?.students) && parsed.students.length >= 100)) {
        return { storageKey, workspace: parsed };
      }
    }
  } catch {
    // ignore corrupted cache and rebuild cleanly
  }
  if (isRosefulDemo) {
    const demo = createRosefulDemoState(
      u.schoolAdminId || 'sch-6a56a67c33a3',
      u.schoolName || 'ROSEFUL ACADEMY',
      u.email
    );
    try {
      localStorage.setItem(storageKey, JSON.stringify(demo));
    } catch {
      // ignore storage quota errors
    }
    return { storageKey, workspace: demo };
  }
  if (u.role === 'school_admin') {
    return {
      storageKey,
      workspace: createBlankSchoolState(
        u.schoolAdminId || `school-${Date.now()}`,
        u.schoolName || 'New School',
        u.email
      ),
    };
  }
  return { storageKey, workspace: createInitialSeedState() };
}

type NavTab = 'overview' | 'capture' | 'results' | 'fees' | 'people' | 'access' | 'comms' | 'ops' | 'setup';

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'overview', label: 'Overview', icon: LayoutGrid },
  { id: 'fees', label: 'Fees', icon: Wallet },
  { id: 'results', label: 'Results', icon: FileSpreadsheet },
  { id: 'capture', label: 'Capture', icon: Camera },
  { id: 'people', label: 'People', icon: Users },
  { id: 'access', label: 'Access', icon: KeyRound },
  { id: 'comms', label: 'Messages', icon: MessageSquare },
  { id: 'ops', label: 'Ops', icon: CalendarDays },
  { id: 'setup', label: 'Setup', icon: Settings },
];

const ROLE_OPTIONS: Array<{ value: AppRole; label: string }> = [
  { value: AppRole.ADMIN_OFFICER, label: 'Admin Officer' },
];

class AppErrorBoundary extends React.Component<{ children: React.ReactNode }, { hasError: boolean; message: string }> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error.message };
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#e8f1fb] p-6">
          <div className="bg-white rounded-[28px] p-8 max-w-md w-full text-center space-y-4">
            <h1 className="font-display text-xl font-bold text-[#141517]">Something went wrong</h1>
            <p className="text-sm text-[#666b75]">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-full bg-[#141517] text-white px-5 py-2 text-sm font-semibold"
            >
              Reload Clasra
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function ClasraApp() {
  const [state, setState] = useState<WorkspaceState>(() =>
    createBlankSchoolState('clasra-neutral', 'Clasra', 'classra.superadmin@classra.com')
  );
  const [activeStorageKey, setActiveStorageKey] = useState<string | null>(null);

  const [tab, setTab] = useState<NavTab>('overview');
  const [role] = useState<AppRole>(AppRole.ADMIN_OFFICER);
  const [activeCaptureSheetId, setActiveCaptureSheetId] = useState<string | undefined>(undefined);
  const [focusedStudentId, setFocusedStudentId] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [showSearch, setShowSearch] = useState(false);
  const [showMobileMore, setShowMobileMore] = useState(false);
  const [routePath, setRoutePath] = useState<string>(() => {
    if (typeof window === 'undefined') return '/';
    const p = window.location.pathname.replace(/\/+$/, '') || '/';
    if (window.location.search.includes('portal=results') || window.location.hash === '#results') {
      return '/verify';
    }
    return p;
  });
  const [verifyCodeParam, setVerifyCodeParam] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    return new URLSearchParams(window.location.search).get('code')?.trim() || '';
  });

  const navigatePath = (target: string) => {
    if (typeof window === 'undefined') return;
    const url = new URL(target, window.location.origin);
    window.history.pushState({}, '', `${url.pathname}${url.search}`);
    setRoutePath(url.pathname.replace(/\/+$/, '') || '/');
    setVerifyCodeParam(url.searchParams.get('code')?.trim() || '');
  };

  const [searchQuery, setSearchQuery] = useState('');
  const [searchMode, setSearchMode] = useState<'search' | 'ai'>('search');
  const [aiQueryBusy, setAiQueryBusy] = useState(false);
  const [providers, setProviders] = useState<ProviderStatusMap>({
    geminiVision: { name: 'Gemini Vision Extraction', connected: false },
    paystack: { name: 'Paystack Payments', connected: false },
    termii: { name: 'Termii SMS', connected: false },
    whatsapp: { name: 'WhatsApp Cloud API', connected: false },
    resend: { name: 'Resend Email', connected: false },
  });
  const [installPrompt, setInstallPrompt] = useState<any>(null);
  const [adminAuthLoading, setAdminAuthLoading] = useState(true);
  const [adminNeedsSetup, setAdminNeedsSetup] = useState(false);
  const [adminEmailHint, setAdminEmailHint] = useState('classra.superadmin@classra.com');
  const [adminUser, setAdminUser] = useState<AdminSessionUser | null>(null);
  const [superAdminMode, setSuperAdminMode] = useState<'console' | 'workspace'>('console');

  const activateAuthenticatedUser = (u: AdminSessionUser) => {
    const { storageKey, workspace } = loadWorkspaceForUser(u);
    setActiveStorageKey(storageKey);
    setState(workspace);
    setTab('overview');
    setActiveCaptureSheetId(undefined);
    setFocusedStudentId(null);
    setAdminUser(u);
    setSuperAdminMode(u.role === 'super_admin' ? 'console' : 'workspace');
    setAdminNeedsSetup(false);
    // Load latest persisted workspace from server database
    const isRosefulDemo =
      u.role === 'school_admin' && u.email.trim().toLowerCase() === ROSEFUL_DEMO_EMAIL;
    apiFetch('/api/workspace')
      .then((r) => r.json())
      .then((d) => {
        const savedWs = d?.workspace as WorkspaceState | null;
        if (
          d?.exists &&
          savedWs &&
          savedWs.school?.id &&
          (!isRosefulDemo || (savedWs.students?.length || 0) >= 100)
        ) {
          setState(savedWs);
        }
      })
      .catch(() => {
        // stay with local workspace if offline
      });
    if (auth.currentUser) {
      loadWorkspaceFromFirestore(workspace.school.id)
        .then((remote) => {
          if (
            remote &&
            remote.school?.id === workspace.school.id &&
            (!isRosefulDemo || (remote.students?.length || 0) >= 100)
          ) {
            setState(remote);
          }
        })
        .catch(() => {
          // stay with local/server workspace if remote doc not yet saved
        });
    }
  };

  // Boot: Check admin auth status, Firebase probe, Auth listener, provider statuses, PWA install prompt
  useEffect(() => {
    apiFetch('/api/auth/status')
      .then((r) => r.json())
      .then((d) => {
        setAdminNeedsSetup(Boolean(d?.needsSetup));
        if (d?.adminEmail) setAdminEmailHint(d.adminEmail);
        if (d?.authenticated && d?.user) {
          activateAuthenticatedUser(d.user);
        } else {
          setAdminUser(null);
          setActiveStorageKey(null);
        }
      })
      .catch(() => {})
      .finally(() => setAdminAuthLoading(false));

    testFirestoreConnection();
    const unsub = onAuthStateChanged(auth, async (u) => {
      setUser(u);
      setAuthReady(true);
    });

    fetch('/api/providers/status')
      .then((r) => r.json())
      .then((d) => {
        if (d?.providers) setProviders(d.providers);
      })
      .catch(() => {});

    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    const onPopState = () => {
      setRoutePath(window.location.pathname.replace(/\/+$/, '') || '/');
      setVerifyCodeParam(new URLSearchParams(window.location.search).get('code')?.trim() || '');
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('popstate', onPopState);

    return () => {
      unsub();
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('popstate', onPopState);
    };
  }, []);

  // Persist locally, mirror to server database (results, timetables, fees, chat history), and sync public portal
  useEffect(() => {
    let timer: number | undefined;
    if (activeStorageKey && adminUser) {
      try {
        localStorage.setItem(activeStorageKey, JSON.stringify(state));
      } catch {
        // ignore storage quota errors
      }
      if (getAuthToken() && state.school?.id && state.school.id !== 'clasra-neutral') {
        timer = window.setTimeout(() => {
          apiFetch('/api/workspace', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ workspace: state }),
          }).catch(() => {});
          apiFetch('/api/public/results/sync', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ workspace: state }),
          }).catch(() => {});
        }, 350);
      }
    }
    applySchoolTheme(state.school);
    return () => {
      if (timer) window.clearTimeout(timer);
    };
  }, [state, activeStorageKey, adminUser]);

  const mutateState = (updater: (prev: WorkspaceState) => WorkspaceState, audit?: { action: string; entityType: string; summary: string }) => {
    setState((prev) => {
      let next = updater(prev);
      if (audit) {
        next = {
          ...next,
          auditLog: [
            {
              id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              schoolId: next.school.id,
              actorUserId: user?.uid || 'local-user',
              actorName: user?.displayName || 'Dr. Babatunde Ogunleye',
              actorRole: role,
              action: audit.action,
              entityType: audit.entityType,
              summary: audit.summary,
              createdAt: new Date().toISOString(),
            },
            ...next.auditLog,
          ],
        };
      }
      if (authReady && user) {
        saveWorkspaceToFirestore(next.school.id, user.uid, next).catch(() => {});
      }
      return next;
    });
  };

  const requiresMfa =
    state.school.requireMfaForAdmins &&
    !state.mfaVerifiedSession &&
    (role === AppRole.OWNER ||
      role === AppRole.PRINCIPAL ||
      role === AppRole.ADMIN_OFFICER ||
      role === AppRole.BURSAR);

  const pageTitle = useMemo(() => {
    switch (tab) {
      case 'overview': return 'Overview';
      case 'capture': return 'Score Capture';
      case 'results': return 'Results & Report Cards';
      case 'fees': return 'Fees & Ledger';
      case 'people': return 'People & Admissions';
      case 'access': return 'Result Access';
      case 'comms': return 'Messages & Reminders';
      case 'ops': return 'Attendance & Timetable';
      case 'setup': return 'School Setup';
    }
  }, [tab]);

  const searchHits = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const hits: Array<{ label: string; sub: string; go: () => void }> = [];
    for (const s of state.students) {
      if (`${s.surname} ${s.firstName} ${s.middleName || ''} ${s.admissionNumber}`.toLowerCase().includes(q)) {
        const hasResult = state.reportCards.some((rc) => rc.studentId === s.id && rc.status === 'current');
        const clsName = state.classes.find((c) => c.id === s.classId)?.name || s.classId;
        hits.push({
          label: `${s.surname} ${s.firstName}`,
          sub: `${clsName} · ${s.admissionNumber}${hasResult ? ' · Result attached' : ' · No result yet'}`,
          go: () => {
            setFocusedStudentId(s.id);
            setTab('people');
          },
        });
      }
    }
    for (const rc of state.reportCards) {
      if (rc.verificationCode.toLowerCase().includes(q)) {
        hits.push({
          label: rc.verificationCode,
          sub: `Result · ${rc.studentName} (${rc.averageScore.toFixed(1)}%)`,
          go: () => {
            setFocusedStudentId(rc.studentId);
            setTab('people');
          },
        });
      }
    }
    for (const sh of state.scoreSheets) {
      if (sh.qrToken.toLowerCase().includes(q)) {
        hits.push({ label: sh.qrToken, sub: `Score Sheet · ${sh.status}`, go: () => { setActiveCaptureSheetId(sh.id); setTab('capture'); } });
      }
    }
    for (const inv of state.invoices) {
      if (`${inv.invoiceNumber} ${inv.studentName}`.toLowerCase().includes(q)) {
        hits.push({ label: inv.invoiceNumber, sub: `Invoice · ${inv.studentName}`, go: () => setTab('fees') });
      }
    }
    return hits.slice(0, 8);
  }, [searchQuery, state]);

  const handleAdminSignOut = async () => {
    try {
      if (getAuthToken()) {
        await apiFetch('/api/auth/logout', { method: 'POST' });
      }
    } catch {
      // ignore network error on logout
    }
    setAuthToken(null);
    setAdminUser(null);
    setActiveStorageKey(null);
    setSuperAdminMode('console');
    setAdminNeedsSetup(false);
    setTab('overview');
    setActiveCaptureSheetId(undefined);
    setFocusedStudentId(null);
    setState(createBlankSchoolState('clasra-neutral', 'Clasra', adminEmailHint));
    if (user) {
      signOutUser().catch(() => {});
    }
  };

  const isVerifyRoute = routePath === '/verify';
  const isAdminRoute = routePath === '/admin';

  if (isVerifyRoute) {
    return (
      <ResultPortalView
        initialTab="verify"
        initialCode={verifyCodeParam}
        onBackToLogin={() => navigatePath(adminUser?.role === 'super_admin' ? '/admin' : '/')}
        backLabel={adminUser ? 'Back to Workspace' : 'School Sign In'}
      />
    );
  }

  if (adminAuthLoading) {
    return (
      <div className="min-h-screen clasra-backdrop flex items-center justify-center p-6">
        <div className="rounded-3xl bg-white px-7 py-5 text-sm font-semibold text-[#141517] shadow-sm">
          Loading Clasra...
        </div>
      </div>
    );
  }

  if (isAdminRoute && adminUser?.role !== 'super_admin') {
    return (
      <AuthScreen
        mode="super"
        schoolName="Platform Administration"
        logoText="CL"
        needsSetup={adminNeedsSetup}
        defaultAdminEmail={adminEmailHint}
        onAuthenticated={(u) => {
          activateAuthenticatedUser(u);
          navigatePath('/admin');
        }}
        onNavigateSchoolLogin={() => navigatePath('/')}
      />
    );
  }

  if (!adminUser) {
    return (
      <AuthScreen
        mode="school"
        schoolName="School Administration"
        logoText="CL"
        needsSetup={false}
        defaultAdminEmail=""
        onAuthenticated={(u) => {
          activateAuthenticatedUser(u);
          navigatePath('/');
        }}
        onOpenResultPortal={() => navigatePath('/verify')}
      />
    );
  }

  if (adminUser.role === 'super_admin' && (isAdminRoute || superAdminMode === 'console')) {
    return (
      <SuperAdminView
        superAdminEmail={adminUser.email}
        logoText={state.school.logoText || 'CL'}
        providers={providers}
        onSignOut={() => {
          handleAdminSignOut();
          navigatePath('/admin');
        }}
        onOpenSchoolWorkspace={() => {
          setSuperAdminMode('workspace');
          navigatePath('/');
        }}
      />
    );
  }

  return (
    <div className="min-h-screen clasra-backdrop flex items-stretch justify-center p-0 sm:p-4 lg:p-6">
      {/* Main obsidian rounded frame inspired directly by design reference */}
      <div className="w-full max-w-[1440px] bg-[var(--clasra-rail)] sm:rounded-[34px] flex flex-col md:flex-row overflow-hidden shadow-[0_24px_60px_rgba(20,21,23,0.12)] min-h-screen sm:min-h-[calc(100vh-3rem)]">
        {/* Desktop Obsidian Vertical Icon Rail */}
        <aside className="hidden md:flex flex-col items-center justify-between w-[88px] py-7 shrink-0 no-print">
          <div className="flex flex-col items-center gap-7">
            {/* Warm Marigold Rounded Logo Mark */}
            <button
              type="button"
              onClick={() => setTab('overview')}
              className="w-12 h-12 rounded-full bg-[var(--clasra-logo-bg)] flex items-center justify-center text-[#0f1117] font-display font-extrabold text-sm tracking-tight hover:scale-[1.05] shadow-[0_6px_18px_rgba(255,193,94,0.32)] clasra-transition"
              title={`${state.school.name} — Clasra`}
              aria-label="Go to Overview"
            >
              {state.school.logoText || 'CL'}
            </button>

            <nav className="flex flex-col items-center gap-2.5" aria-label="Primary navigation">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = tab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      if (item.id === 'people') setFocusedStudentId(null);
                      setTab(item.id);
                    }}
                    title={item.label}
                    aria-label={item.label}
                    aria-current={active ? 'page' : undefined}
                    className={`w-12 h-12 rounded-full flex items-center justify-center clasra-transition ${
                      active
                        ? 'bg-white text-[#0f1117] shadow-[0_6px_16px_rgba(255,255,255,0.18)] scale-[1.03]'
                        : 'text-[var(--clasra-rail-muted)] hover:text-white hover:bg-white/10'
                    }`}
                  >
                    <Icon className="w-[20px] h-[20px]" />
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="flex flex-col items-center gap-3">
            <button
              type="button"
              onClick={handleAdminSignOut}
              title={`Sign out (${adminUser.email})`}
              aria-label="Sign out"
              className="w-11 h-11 rounded-full flex items-center justify-center text-[var(--clasra-rail-muted)] hover:text-white hover:bg-white/10 clasra-transition"
            >
              <LogOut className="w-[19px] h-[19px]" />
            </button>
          </div>
        </aside>

        {/* Rounded Soft-Canvas Inner Workspace Panel */}
        <main className="flex-1 bg-[var(--clasra-canvas)] sm:my-3 sm:mr-3 sm:rounded-[28px] shadow-[0_18px_48px_-24px_rgba(15,17,23,0.18)] flex flex-col min-w-0 pb-28 md:pb-6">
          {/* Header Bar */}
          <header className="px-5 sm:px-8 pt-6 pb-5 flex flex-wrap items-center justify-between gap-4 no-print">
            <div className="flex items-center gap-3 min-w-0">
              <div className="md:hidden w-9 h-9 rounded-xl bg-[#141517] text-[#f8f4e3] font-display font-bold text-xs flex items-center justify-center shrink-0">
                {state.school.logoText || 'CL'}
              </div>
              <div className="min-w-0">
                <h1 className="font-display text-[24px] sm:text-[28px] leading-tight font-bold tracking-tight text-[#141517] truncate">
                  {pageTitle}
                </h1>
                {adminUser.role === 'school_admin' && (
                  <p className="text-xs text-[#666b75] truncate">{state.school.name}</p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              {installPrompt && (
                <button
                  type="button"
                  onClick={async () => {
                    installPrompt.prompt();
                    await installPrompt.userChoice;
                    setInstallPrompt(null);
                  }}
                  className="hidden sm:inline-flex items-center gap-1.5 rounded-full bg-[#f4f6f9] hover:bg-[#e8ecf2] px-3.5 py-2 text-xs font-semibold text-[#141517]"
                >
                  <Download className="w-3.5 h-3.5" /> Install
                </button>
              )}

              {adminUser.role === 'super_admin' && (
                <button
                  type="button"
                  onClick={() => {
                    setSuperAdminMode('console');
                    navigatePath('/admin');
                  }}
                  className="rounded-full bg-[#141517] text-white px-3.5 py-2 text-xs font-semibold hover:opacity-90 whitespace-nowrap"
                >
                  Super Admin
                </button>
              )}

              <button
                type="button"
                onClick={() => setShowSearch(true)}
                aria-label="Search students, sheets, invoices"
                className="w-10 h-10 rounded-full bg-[#f5f7fa] hover:bg-[#ebeff5] flex items-center justify-center text-[#141517] clasra-transition"
              >
                <Search className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => setTab('comms')}
                aria-label="Open notifications and outbox"
                className="w-10 h-10 rounded-full bg-[#f5f7fa] hover:bg-[#ebeff5] flex items-center justify-center text-[#141517] clasra-transition relative"
              >
                <Bell className="w-4 h-4" />
              </button>

              {/* Admin Officer Profile */}
              <div className="flex items-center gap-2 pl-1 pr-3 py-1 rounded-full bg-[#f5f7fa]">
                <img
                  src={principalAvatar}
                  alt="Admin Officer avatar"
                  referrerPolicy="no-referrer"
                  className="w-8 h-8 rounded-full object-cover bg-[#dce8fa]"
                />
                <span className="hidden sm:inline text-xs font-semibold text-[#141517] whitespace-nowrap">
                  Admin Officer
                </span>
              </div>

              <button
                type="button"
                onClick={handleAdminSignOut}
                title="Sign out"
                aria-label="Sign out"
                className="md:hidden w-10 h-10 rounded-full bg-[#f5f7fa] hover:bg-[#ebeff5] flex items-center justify-center text-[#141517] clasra-transition"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </header>

          {/* Subtle offline alert */}
          {!isOnline && (
            <div className="mx-5 sm:mx-8 mb-4 rounded-2xl bg-[var(--clasra-butter)] px-4 py-2.5 text-xs font-medium text-[#6b5614] flex items-center gap-2">
              <WifiOff className="w-4 h-4" /> Offline mode — changes and captured photos are queued locally until connected.
            </div>
          )}

          {/* Active View Body */}
          <div className="px-5 sm:px-8 pb-6 flex-1 min-w-0">
            {tab === 'overview' && (
              <OverviewView
                state={state}
                onNavigate={(next) => setTab(next as NavTab)}
                onQuickOpenSheet={(id) => {
                  setActiveCaptureSheetId(id);
                  setTab('capture');
                }}
              />
            )}

            {tab === 'setup' && (
              <SetupView
                state={state}
                role={role}
                providers={providers}
                onUpdateSchool={(patch: Partial<SchoolConfig>, summary: string) =>
                  mutateState(
                    (prev) => ({ ...prev, school: { ...prev.school, ...patch } }),
                    { action: 'school.updated', entityType: 'school', summary }
                  )
                }
                onAddClass={(name, levelBand, arms) =>
                  mutateState(
                    (prev) => ({
                      ...prev,
                      classes: [
                        ...prev.classes,
                        { id: `cls-${Date.now()}`, name, levelBand, sortOrder: prev.classes.length + 1, arms: arms.length ? arms : ['A'] },
                      ],
                    }),
                    { action: 'class.created', entityType: 'class', summary: `Added class ${name}` }
                  )
                }
                onAddSubject={(code, name, levelBand, track) =>
                  mutateState(
                    (prev) => ({
                      ...prev,
                      subjects: [...prev.subjects, { id: `sub-${Date.now()}`, code, name, levelBand, track }],
                    }),
                    { action: 'subject.created', entityType: 'subject', summary: `Added subject ${code} — ${name}` }
                  )
                }
                onAddAudit={(action, entityType, summary) =>
                  mutateState((prev) => prev, { action, entityType, summary })
                }
                onUpdateScheme={(schemeId, maxScores) =>
                  mutateState(
                    (prev) => ({
                      ...prev,
                      assessmentSchemes: prev.assessmentSchemes.map((s) =>
                        s.id === schemeId
                          ? { ...s, components: s.components.map((c) => ({ ...c, maxScore: maxScores[c.key] ?? c.maxScore })) }
                          : s
                      ),
                    }),
                    { action: 'assessment.updated', entityType: 'assessment_scheme', summary: 'Updated assessment component weights' }
                  )
                }
              />
            )}

            {tab === 'people' && (
              <PeopleView
                state={state}
                role={role}
                initialStudentId={focusedStudentId}
                onSelectedStudentChange={setFocusedStudentId}
                onOpenVerify={(code) => navigatePath(`/verify?code=${encodeURIComponent(code)}`)}
                onOpenResultsTab={() => setTab('results')}
                onOpenFeesTab={() => setTab('fees')}
                onUpdateParentPin={(studentId, newPin, applyToSiblings) => {
                  const cleanPin = newPin.trim();
                  if (!cleanPin) return;
                  mutateState(
                    (prev) => {
                      const target = prev.students.find((s) => s.id === studentId);
                      if (!target) return prev;
                      const targetGuardian = prev.guardians.find((g) => g.id === target.guardianId);
                      const normPhone = (targetGuardian?.phone || '').replace(/\D/g, '');
                      const siblingGuardianIds = new Set<string>([target.guardianId]);
                      if (applyToSiblings && normPhone.length >= 7) {
                        for (const g of prev.guardians) {
                          if ((g.phone || '').replace(/\D/g, '') === normPhone) {
                            siblingGuardianIds.add(g.id);
                          }
                        }
                      }
                      return {
                        ...prev,
                        students: prev.students.map((s) =>
                          s.id === studentId || (applyToSiblings && siblingGuardianIds.has(s.guardianId))
                            ? { ...s, pinHash: cleanPin }
                            : s
                        ),
                      };
                    },
                    {
                      action: 'student.pin_updated',
                      entityType: 'student',
                      summary: `Updated Parent Result PIN${applyToSiblings ? ' (synced with siblings)' : ''}`,
                    }
                  );
                }}
                onAddStudent={(student: Student, guardian: Guardian) =>
                  mutateState(
                    (prev) => ({
                      ...prev,
                      guardians: [...prev.guardians, guardian],
                      students: [student, ...prev.students],
                    }),
                    { action: 'student.admitted', entityType: 'student', summary: `Admitted ${student.surname} ${student.firstName} (${student.admissionNumber})` }
                  )
                }
                onCommitImport={(rows: ParsedStudentImportRow[]) =>
                  mutateState(
                    (prev) => {
                      const newGuardians: Guardian[] = [];
                      const newStudents: Student[] = [];
                      rows.forEach((r, idx) => {
                        const gid = `g-imp-${Date.now()}-${idx}`;
                        newGuardians.push({
                          id: gid,
                          fullName: r.guardianName,
                          phone: r.guardianPhone,
                          email: r.guardianEmail || `${r.surname.toLowerCase()}@example.com`,
                          relationship: 'Guardian',
                          preferredChannel: 'whatsapp' as any,
                          ndpaConsentAt: new Date().toISOString(),
                          channelConsent: { whatsapp: true, sms: true, email: true },
                        });
                        newStudents.push({
                          id: `st-imp-${Date.now()}-${idx}`,
                          schoolId: prev.school.id,
                          admissionNumber: r.admissionNumber,
                          surname: r.surname,
                          firstName: r.firstName,
                          gender: r.gender,
                          dob: '2011-01-01',
                          classId: r.classId,
                          armName: r.armName,
                          track: r.track || Track.SCIENCE,
                          status: 'active',
                          guardianId: gid,
                          admittedOn: new Date().toISOString().slice(0, 10),
                          subjectIds: prev.subjects.slice(0, 3).map((s) => s.id),
                          pinHash: generateParentPin(prev.school.resultPinLength || 6),
                        });
                      });
                      return {
                        ...prev,
                        guardians: [...prev.guardians, ...newGuardians],
                        students: [...newStudents, ...prev.students],
                      };
                    },
                    { action: 'students.bulk_imported', entityType: 'student', summary: `Atomically imported ${rows.length} student records` }
                  )
                }
                onAddHealthNote={(studentId, category, note) =>
                  mutateState(
                    (prev) => ({
                      ...prev,
                      healthNotes: [
                        { id: `hn-${Date.now()}`, studentId, category, note, recordedBy: role, createdAt: new Date().toISOString() },
                        ...prev.healthNotes,
                      ],
                    }),
                    { action: 'student.note_added', entityType: 'health_note', summary: `Added restricted ${category} note` }
                  )
                }
              />
            )}

            {tab === 'capture' && (
              <CaptureView
                state={state}
                initialSheetId={activeCaptureSheetId}
                geminiConnected={Boolean(providers.geminiVision?.connected)}
                onCreateSheet={(sheet: ScoreSheet) =>
                  mutateState(
                    (prev) => ({ ...prev, scoreSheets: [sheet, ...prev.scoreSheets] }),
                    { action: 'sheet.created', entityType: 'score_sheet', summary: `Created QR score sheet ${sheet.qrToken}` }
                  )
                }
                onSaveSheet={(sheet: ScoreSheet, summary: string) =>
                  mutateState(
                    (prev) => ({
                      ...prev,
                      scoreSheets: prev.scoreSheets.map((s) => (s.id === sheet.id ? sheet : s)),
                    }),
                    { action: 'sheet.updated', entityType: 'score_sheet', summary }
                  )
                }
              />
            )}

            {tab === 'results' && (
              <ResultsView
                state={state}
                role={role}
                onTransitionSheet={(sheetId, to, reason) =>
                  mutateState(
                    (prev) => ({
                      ...prev,
                      scoreSheets: prev.scoreSheets.map((s) => {
                        if (s.id !== sheetId) return s;
                        if (!canTransitionSheetStatus(s.status, to, reason).allowed) return s;
                        return {
                          ...s,
                          status: to,
                          rejectionReason: to === SheetStatus.REJECTED ? reason : undefined,
                          approvedAt: to === SheetStatus.APPROVED ? new Date().toISOString() : s.approvedAt,
                          publishedAt: to === SheetStatus.PUBLISHED ? new Date().toISOString() : s.publishedAt,
                          updatedAt: new Date().toISOString(),
                        };
                      }),
                    }),
                    { action: `sheet.${to}`, entityType: 'score_sheet', summary: `Moved score sheet ${sheetId} to ${to}${reason ? `: ${reason}` : ''}` }
                  )
                }
                onPublishReportCards={(cards: ReportCard[]) =>
                  mutateState(
                    (prev) => {
                      const updatedExisting = prev.reportCards.map((rc) =>
                        cards.some((c) => c.studentId === rc.studentId && c.termId === rc.termId)
                          ? { ...rc, status: 'replaced' as const }
                          : rc
                      );
                      return {
                        ...prev,
                        reportCards: [...cards, ...updatedExisting],
                        scoreSheets: prev.scoreSheets.map((s) =>
                          s.status === SheetStatus.APPROVED ? { ...s, status: SheetStatus.PUBLISHED } : s
                        ),
                      };
                    },
                    { action: 'results.published', entityType: 'report_card', summary: `Published ${cards.length} versioned PDF report card(s)` }
                  )
                }
                onIssueCorrectedVersion={(cardId, subjectId, newScore, reason) =>
                  mutateState(
                    (prev) => {
                      const old = prev.reportCards.find((c) => c.id === cardId);
                      if (!old) return prev;
                      const scale = prev.gradingScales.find((g) => g.levelBand === LevelBand.SENIOR) || prev.gradingScales[0];
                      const nextSubjects = old.subjects.map((sub) => {
                        if (sub.subjectId !== subjectId) return sub;
                        const graded = resolveGrade(newScore, scale);
                        return { ...sub, total: newScore, roundedTotal: graded.roundedScore, grade: graded.grade, remark: graded.remark };
                      });
                      const totalScore = nextSubjects.reduce((s, x) => s + x.roundedTotal, 0);
                      const averageScore = nextSubjects.length ? Math.round((totalScore / nextSubjects.length) * 100) / 100 : 0;
                      const nextVersion = old.version + 1;
                      const replacement: ReportCard = {
                        ...old,
                        id: `${old.studentId}-v${nextVersion}-${Date.now()}`,
                        version: nextVersion,
                        status: 'current',
                        supersedesId: old.id,
                        subjects: nextSubjects,
                        totalScore,
                        averageScore,
                        correctionReason: reason,
                        verificationCode: `${old.verificationCode.replace(/-V\d+$/, '')}-V${nextVersion}`,
                        publishedAt: new Date().toISOString(),
                      };
                      return {
                        ...prev,
                        reportCards: [
                          replacement,
                          ...prev.reportCards.map((c) => (c.id === old.id ? { ...c, status: 'replaced' as const } : c)),
                        ],
                      };
                    },
                    { action: 'result.corrected', entityType: 'report_card', summary: `Issued corrected report card version: ${reason}` }
                  )
                }
              />
            )}

            {tab === 'access' && (
              <AccessView
                state={state}
                role={role}
                paystackConnected={Boolean(providers.paystack?.connected)}
                onUpdateRule={(rule: AccessRule) =>
                  mutateState(
                    (prev) => ({
                      ...prev,
                      accessRules: prev.accessRules.map((r) => (r.id === rule.id ? rule : r)),
                    }),
                    { action: 'access_rule.updated', entityType: 'access_rule', summary: `Updated result access rule to ${rule.mode}` }
                  )
                }
                onToggleWaiver={(studentId, grant, reason) =>
                  mutateState(
                    (prev) => ({
                      ...prev,
                      students: prev.students.map((s) =>
                        s.id === studentId ? { ...s, hasWaiver: grant, waiverReason: grant ? reason : undefined } : s
                      ),
                    }),
                    { action: grant ? 'waiver.granted' : 'waiver.removed', entityType: 'student', summary: `${grant ? 'Granted' : 'Removed'} result waiver (${reason})` }
                  )
                }
                onLogAttempt={(attempt) =>
                  mutateState((prev) => ({ ...prev, accessAttempts: [attempt, ...prev.accessAttempts].slice(0, 100) }))
                }
                onOpenPublicPortal={() => navigatePath('/verify')}
                onUpdateParentPin={(studentId, newPin, applyToSiblings) => {
                  const cleanPin = newPin.trim();
                  if (!cleanPin) return;
                  mutateState(
                    (prev) => {
                      const target = prev.students.find((s) => s.id === studentId);
                      if (!target) return prev;
                      const targetGuardian = prev.guardians.find((g) => g.id === target.guardianId);
                      const normPhone = (targetGuardian?.phone || '').replace(/\D/g, '');
                      const siblingGuardianIds = new Set<string>([target.guardianId]);
                      if (applyToSiblings && normPhone.length >= 7) {
                        for (const g of prev.guardians) {
                          if ((g.phone || '').replace(/\D/g, '') === normPhone) {
                            siblingGuardianIds.add(g.id);
                          }
                        }
                      }
                      return {
                        ...prev,
                        students: prev.students.map((s) =>
                          s.id === studentId || (applyToSiblings && siblingGuardianIds.has(s.guardianId))
                            ? { ...s, pinHash: cleanPin }
                            : s
                        ),
                      };
                    },
                    {
                      action: 'student.pin_updated',
                      entityType: 'student',
                      summary: `Updated Parent Result PIN${applyToSiblings ? ' (synced with siblings)' : ''}`,
                    }
                  );
                }}
                onBulkGeneratePins={(scope, classId) => {
                  mutateState(
                    (prev) => {
                      const pinLen = prev.school.resultPinLength || 6;
                      const guardianById = new Map(prev.guardians.map((g) => [g.id, g]));
                      const pinByHousehold = new Map<string, string>();
                      let updatedCount = 0;

                      const nextStudents = prev.students.map((st) => {
                        if (classId && st.classId !== classId) return st;
                        if (scope === 'missing' && st.pinHash && st.pinHash.trim().length > 0) {
                          return st;
                        }
                        const g = guardianById.get(st.guardianId);
                        const normPhone = (g?.phone || '').replace(/\D/g, '');
                        const householdKey = normPhone.length >= 7 ? `phone:${normPhone}` : `gid:${st.guardianId || st.id}`;
                        let pin = pinByHousehold.get(householdKey);
                        if (!pin) {
                          if (scope === 'missing') {
                            const existingSibling = prev.students.find((sib) => {
                              if (!sib.pinHash) return false;
                              const sg = guardianById.get(sib.guardianId);
                              const sgPhone = (sg?.phone || '').replace(/\D/g, '');
                              const sibKey = sgPhone.length >= 7 ? `phone:${sgPhone}` : `gid:${sib.guardianId || sib.id}`;
                              return sibKey === householdKey;
                            });
                            pin = existingSibling?.pinHash || generateParentPin(pinLen);
                          } else {
                            pin = generateParentPin(pinLen);
                          }
                          pinByHousehold.set(householdKey, pin);
                        }
                        updatedCount += 1;
                        return { ...st, pinHash: pin };
                      });

                      if (updatedCount === 0) return prev;
                      return { ...prev, students: nextStudents };
                    },
                    {
                      action: 'students.pins_generated',
                      entityType: 'student',
                      summary: `Generated Parent Result PINs (${scope === 'missing' ? 'missing only' : 'all'})`,
                    }
                  );
                }}
              />
            )}

            {tab === 'fees' && (
              <FeesView
                state={state}
                role={role}
                paystackConnected={Boolean(providers.paystack?.connected)}
                onAddInvoice={(inv: Invoice) =>
                  mutateState(
                    (prev) => ({ ...prev, invoices: [inv, ...prev.invoices] }),
                    { action: 'invoice.created', entityType: 'invoice', summary: `Issued invoice ${inv.invoiceNumber} for ${inv.studentName}` }
                  )
                }
                onSyncInvoices={(nextInvoices: Invoice[], summary: string) =>
                  mutateState(
                    (prev) => ({ ...prev, invoices: nextInvoices }),
                    { action: 'invoices.synced', entityType: 'invoice', summary }
                  )
                }
                onUpsertFeeStructure={(structure: FeeStructure) =>
                  mutateState(
                    (prev) => {
                      const exists = prev.feeStructures.some((f) => f.id === structure.id);
                      return {
                        ...prev,
                        feeStructures: exists
                          ? prev.feeStructures.map((f) => (f.id === structure.id ? structure : f))
                          : [structure, ...prev.feeStructures],
                      };
                    },
                    { action: 'fee_structure.saved', entityType: 'fee_structure', summary: `Saved fee schedule ${structure.name}` }
                  )
                }
                onDeleteFeeStructure={(structureId: string) =>
                  mutateState(
                    (prev) => ({
                      ...prev,
                      feeStructures: prev.feeStructures.filter((f) => f.id !== structureId),
                    }),
                    { action: 'fee_structure.deleted', entityType: 'fee_structure', summary: `Removed fee schedule ${structureId}` }
                  )
                }
                onUpdateAccessRule={(rule: AccessRule) =>
                  mutateState(
                    (prev) => ({
                      ...prev,
                      accessRules: prev.accessRules.map((r) => (r.id === rule.id ? rule : r)),
                    }),
                    { action: 'access_rule.updated', entityType: 'access_rule', summary: `Updated portal payment mode to ${rule.mode}` }
                  )
                }
                onAdjustInvoice={(invoiceId: string, discountKobo: number, arrearsKobo: number, reason: string) =>
                  mutateState(
                    (prev) => ({
                      ...prev,
                      invoices: prev.invoices.map((inv) => {
                        if (inv.id !== invoiceId) return inv;
                        const totalKobo = Math.max(0, inv.subtotalKobo + arrearsKobo - discountKobo);
                        const rawBal = totalKobo - inv.paidKobo;
                        return {
                          ...inv,
                          discountKobo,
                          arrearsKobo,
                          totalKobo,
                          balanceKobo: Math.max(0, rawBal),
                          creditKobo: rawBal < 0 ? Math.abs(rawBal) : 0,
                          status: rawBal <= 0 ? 'paid' : inv.paidKobo > 0 ? 'partial' : 'issued',
                        };
                      }),
                    }),
                    { action: 'invoice.adjusted', entityType: 'invoice', summary: `Adjusted invoice ${invoiceId}: ${reason}` }
                  )
                }
                onOpenStudent={(studentId: string) => {
                  setFocusedStudentId(studentId);
                  setTab('people');
                }}
                onRecordPayment={(invoiceId, amountKobo, method, reference, evidenceNote) =>
                  mutateState(
                    (prev) => {
                      const inv = prev.invoices.find((i) => i.id === invoiceId);
                      if (!inv) return prev;
                      const payment: PaymentRecord = {
                        id: `pay-${Date.now()}`,
                        schoolId: prev.school.id,
                        invoiceId,
                        studentId: inv.studentId,
                        amountKobo,
                        currency: 'NGN',
                        method,
                        providerReference: reference,
                        evidenceNote,
                        status: 'verified',
                        recordedBy: role,
                        createdAt: new Date().toISOString(),
                      };
                      const res = applyPaymentIdempotent({
                        invoice: inv,
                        payment,
                        existingLedger: prev.ledgerEntries,
                        actorUserId: user?.uid || role,
                        nowIso: payment.createdAt,
                      });
                      if (res.duplicate) return prev;
                      payment.receiptNumber = res.receiptNumber;
                      return {
                        ...prev,
                        invoices: prev.invoices.map((i) => (i.id === invoiceId ? res.updatedInvoice : i)),
                        payments: [payment, ...prev.payments],
                        ledgerEntries: [...res.newLedgerEntries, ...prev.ledgerEntries],
                        students: prev.students.map((s) =>
                          s.id === inv.studentId && res.updatedInvoice.balanceKobo === 0
                            ? { ...s, hasFeeHold: false }
                            : s
                        ),
                      };
                    },
                    { action: 'payment.recorded', entityType: 'payment', summary: `Posted ${method} payment ${reference}` }
                  )
                }
                onReverseLedger={(entryId, reason) =>
                  mutateState(
                    (prev) => {
                      const original = prev.ledgerEntries.find((e) => e.id === entryId);
                      if (!original) return prev;
                      const rev = buildReversingLedgerEntry({
                        original,
                        actorUserId: user?.uid || role,
                        reason,
                        nowIso: new Date().toISOString(),
                      });
                      return { ...prev, ledgerEntries: [rev, ...prev.ledgerEntries] };
                    },
                    { action: 'ledger.reversed', entityType: 'ledger', summary: `Reversed ledger entry ${entryId}: ${reason}` }
                  )
                }
              />
            )}

            {(tab === 'comms' || tab === 'ops') && (
              <CommsOpsView
                state={state}
                mode={tab}
                providers={providers}
                onQueueOutbox={(item: NotificationOutboxItem) =>
                  mutateState(
                    (prev) => ({ ...prev, outbox: [item, ...prev.outbox] }),
                    { action: 'outbox.queued', entityType: 'notification', summary: `Queued ${item.channel} message (${item.dedupeKey})` }
                  )
                }
                onUpdateOutboxStatus={(id, status, lastError) =>
                  mutateState((prev) => ({
                    ...prev,
                    outbox: prev.outbox.map((m) =>
                      m.id === id ? { ...m, status, lastError, attempts: m.attempts + 1 } : m
                    ),
                  }))
                }
                onMarkAttendance={(studentId, status: AttendanceRecord['status']) =>
                  mutateState((prev) => {
                    const today = '2026-12-18';
                    const existing = prev.attendance.find((a) => a.studentId === studentId && a.date === today);
                    if (existing) {
                      return {
                        ...prev,
                        attendance: prev.attendance.map((a) => (a.id === existing.id ? { ...a, status } : a)),
                      };
                    }
                    return {
                      ...prev,
                      attendance: [
                        ...prev.attendance,
                        {
                          id: `att-${Date.now()}`,
                          schoolId: prev.school.id,
                          termId: prev.terms.find((t) => t.isCurrent)?.id || prev.terms[0]?.id || 'term-1',
                          classId: prev.students.find((s) => s.id === studentId)?.classId || prev.classes[0]?.id || '',
                          armName: prev.students.find((s) => s.id === studentId)?.armName || '',
                          studentId,
                          date: today,
                          status,
                        },
                      ],
                    };
                  })
                }
                onUpdateTimetable={(slots: TimetableSlot[]) =>
                  mutateState(
                    (prev) => ({ ...prev, timetable: slots }),
                    { action: 'timetable.updated', entityType: 'timetable', summary: `Saved ${slots.length} class timetable slot(s)` }
                  )
                }
                onUpdateExamTimetable={(slots: ExamTimetableSlot[]) =>
                  mutateState(
                    (prev) => ({ ...prev, examTimetable: slots }),
                    { action: 'exam_timetable.updated', entityType: 'exam_timetable', summary: `Saved ${slots.length} exam timetable slot(s)` }
                  )
                }
                onSaveTimetableChat={(historyKey: string, messages: AiChatMessage[]) =>
                  mutateState((prev) => ({
                    ...prev,
                    timetableChatHistory: {
                      ...(prev.timetableChatHistory || {}),
                      [historyKey]: messages,
                    },
                  }))
                }
              />
            )}
          </div>
        </main>

        {/* Floating Midnight Pill Bottom Bar (< 768px) inspired by design reference */}
        <nav
          aria-label="Mobile navigation"
          className="md:hidden fixed left-4 right-4 max-w-[420px] mx-auto z-40 h-[66px] rounded-full bg-[#0f1117] px-2 flex items-center justify-between clasra-dock no-print"
        >
          {NAV_ITEMS.slice(0, 4).map((item) => {
            const Icon = item.icon;
            const active = !showMobileMore && tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setShowMobileMore(false);
                  if (item.id === 'people') setFocusedStudentId(null);
                  setTab(item.id);
                }}
                aria-label={item.label}
                aria-current={active ? 'page' : undefined}
                title={item.label}
                className={`w-[50px] h-[50px] rounded-full flex items-center justify-center clasra-transition ${
                  active
                    ? 'bg-white text-[#0f1117] shadow-[0_6px_16px_rgba(255,255,255,0.22)] scale-[1.03]'
                    : 'text-white/70 hover:text-white hover:bg-white/10 active:scale-95'
                }`}
              >
                <Icon className="w-[21px] h-[21px]" />
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setShowMobileMore((v) => !v)}
            aria-label="More modules"
            aria-expanded={showMobileMore}
            title="More modules"
            className={`w-[50px] h-[50px] rounded-full flex items-center justify-center clasra-transition ${
              showMobileMore || ['people', 'access', 'comms', 'ops', 'setup'].includes(tab)
                ? 'bg-white text-[#0f1117] shadow-[0_6px_16px_rgba(255,255,255,0.22)] scale-[1.03]'
                : 'text-white/70 hover:text-white hover:bg-white/10 active:scale-95'
            }`}
          >
            <MoreHorizontal className="w-[21px] h-[21px]" />
          </button>
        </nav>

        {/* Mobile "More Modules" Floating Sheet */}
        {showMobileMore && (
          <div
            className="md:hidden fixed inset-0 z-30 bg-[#0f1117]/40 backdrop-blur-[2px] flex items-end justify-center p-4 pb-24 no-print"
            onClick={() => setShowMobileMore(false)}
          >
            <div
              className="w-full max-w-[420px] rounded-[28px] bg-white p-5 shadow-[0_20px_50px_rgba(15,17,23,0.25)] space-y-3"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between px-1">
                <span className="font-display text-sm font-bold text-[#0f1117]">More modules</span>
                <button
                  type="button"
                  onClick={() => setShowMobileMore(false)}
                  aria-label="Close menu"
                  className="w-8 h-8 rounded-full bg-[#f4f3fa] flex items-center justify-center text-[#5a606d]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                {NAV_ITEMS.slice(4).map((item, idx) => {
                  const Icon = item.icon;
                  const active = tab === item.id;
                  const tilePalette = [
                    'bg-[var(--clasra-lavender)]',
                    'bg-[var(--clasra-butter)]',
                    'bg-[#ffd9f5]',
                    'bg-[var(--clasra-sky)]',
                    'bg-[var(--clasra-mint)]',
                  ];
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        if (item.id === 'people') setFocusedStudentId(null);
                        setTab(item.id);
                        setShowMobileMore(false);
                      }}
                      className={`rounded-2xl p-3.5 flex flex-col items-center gap-2 text-xs font-semibold clasra-transition ${
                        active
                          ? 'bg-[#0f1117] text-white shadow-sm'
                          : `${tilePalette[idx % tilePalette.length]} text-[#0f1117] hover:brightness-95`
                      }`}
                    >
                      <Icon className="w-5 h-5" />
                      <span className="whitespace-nowrap">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Global Search + Ask AI Intelligence Modal */}
      {showSearch && (() => {
        const aiHistory = state.aiAssistantHistory || [];
        const buildSnapshot = () => {
          const currentTerm = state.terms.find((t) => t.isCurrent) || state.terms[0];
          const termInvoices = currentTerm
            ? state.invoices.filter((i) => i.termId === currentTerm.id)
            : state.invoices;
          const activeInv = termInvoices.length > 0 ? termInvoices : state.invoices;
          const totalBilled = activeInv.reduce((s, i) => s + i.totalKobo, 0);
          const totalPaid = activeInv.reduce((s, i) => s + i.paidKobo, 0);
          const totalBal = activeInv.reduce((s, i) => s + i.balanceKobo, 0);
          const topDebtors = [...activeInv]
            .filter((i) => i.balanceKobo > 0)
            .sort((a, b) => b.balanceKobo - a.balanceKobo)
            .slice(0, 10)
            .map((i) => ({ student: i.studentName, invoice: i.invoiceNumber, balance: formatNaira(i.balanceKobo, { showKobo: false }) }));
          const currentCards = state.reportCards.filter((rc) => rc.status === 'current');
          const topStudents = [...currentCards]
            .sort((a, b) => b.averageScore - a.averageScore)
            .slice(0, 10)
            .map((rc) => ({ name: rc.studentName, class: rc.className, average: `${rc.averageScore.toFixed(1)}%`, position: rc.position }));
          const today = '2026-12-18';
          const attCounts = {
            present: state.attendance.filter((a) => a.date === today && a.status === 'present').length,
            late: state.attendance.filter((a) => a.date === today && a.status === 'late').length,
            absent: state.attendance.filter((a) => a.date === today && a.status === 'absent').length,
            excused: state.attendance.filter((a) => a.date === today && a.status === 'excused').length,
          };
          const absentNames = state.attendance
            .filter((a) => a.date === today && (a.status === 'absent' || a.status === 'excused'))
            .slice(0, 15)
            .map((a) => state.students.find((s) => s.id === a.studentId))
            .filter(Boolean)
            .map((s) => `${s!.surname} ${s!.firstName}`);
          return {
            school: { name: state.school.name, code: state.school.code, currentTerm: currentTerm?.name },
            counts: {
              students: state.students.length,
              classes: state.classes.map((c) => c.name),
              staff: state.staff.length,
              publishedReportCards: currentCards.length,
              scoreSheetsTotal: state.scoreSheets.length,
              scoreSheetsPending: state.scoreSheets.filter((s) => s.status !== 'published').map((s) => ({ qr: s.qrToken, status: s.status })),
              timetableSlots: state.timetable.length,
              examTimetableSlots: (state.examTimetable || []).length,
              outboxMessages: state.outbox.length,
            },
            feesSummary: {
              billed: formatNaira(totalBilled, { showKobo: false }),
              collected: formatNaira(totalPaid, { showKobo: false }),
              outstanding: formatNaira(totalBal, { showKobo: false }),
              feeStructures: state.feeStructures.map((f) => ({ name: f.name, dueDate: f.dueDate })),
              topDebtors,
            },
            resultsSummary: { topStudents },
            attendanceToday: { date: today, ...attCounts, absentOrExcusedSample: absentNames },
            recentStaff: state.staff.slice(0, 10).map((s) => ({ name: s.fullName, role: s.jobTitle })),
            classTimetableSample: state.timetable.slice(0, 30).map((t) => ({ day: t.day, period: t.period, subject: t.subjectName, classId: t.classId })),
          };
        };

        const runAskAi = async (customPrompt?: string) => {
          const question = (customPrompt ?? searchQuery).trim();
          if (!question || aiQueryBusy) return;
          setSearchMode('ai');
          const userMsg: AiChatMessage = {
            id: `sys-u-${Date.now()}`,
            role: 'user',
            text: question,
            createdAt: new Date().toISOString(),
            scope: 'system',
          };
          const updatedWithUser = [...aiHistory, userMsg];
          mutateState((prev) => ({ ...prev, aiAssistantHistory: updatedWithUser }));
          setSearchQuery('');
          setAiQueryBusy(true);
          try {
            const resp = await apiFetch('/api/assistant/ask', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                question,
                workspaceSnapshot: buildSnapshot(),
                history: updatedWithUser.slice(-8).map((m) => ({ role: m.role, text: m.text })),
              }),
            });
            const json = await resp.json().catch(() => ({}));
            const replyText = resp.ok
              ? String(json.reply || 'Done.')
              : String(json.error || 'AI assistant is currently unavailable.');
            mutateState((prev) => ({
              ...prev,
              aiAssistantHistory: [
                ...updatedWithUser,
                {
                  id: `sys-a-${Date.now()}`,
                  role: 'assistant',
                  text: replyText,
                  createdAt: json.createdAt || new Date().toISOString(),
                  scope: 'system',
                },
              ],
            }));
          } catch {
            mutateState((prev) => ({
              ...prev,
              aiAssistantHistory: [
                ...updatedWithUser,
                {
                  id: `sys-a-${Date.now()}`,
                  role: 'assistant',
                  text: 'Could not reach the AI assistant right now.',
                  createdAt: new Date().toISOString(),
                  scope: 'system',
                },
              ],
            }));
          } finally {
            setAiQueryBusy(false);
          }
        };

        return (
          <div
            className="fixed inset-0 z-50 bg-[#141517]/50 flex items-start justify-center pt-14 sm:pt-20 p-4"
            onClick={() => setShowSearch(false)}
          >
            <div
              className="bg-white rounded-[26px] max-w-xl w-full p-5 shadow-xl space-y-3"
              onClick={(e) => e.stopPropagation()}
            >
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (searchMode === 'ai' && searchQuery.trim()) {
                    runAskAi();
                  } else if (searchHits.length > 0 && searchMode === 'search') {
                    searchHits[0].go();
                    setShowSearch(false);
                    setSearchQuery('');
                  } else if (searchQuery.trim()) {
                    runAskAi();
                  }
                }}
                className="flex items-center gap-2 border-b border-[#eceef2] pb-3"
              >
                <Search className="w-4 h-4 text-[#8a909b] shrink-0" />
                <input
                  autoFocus
                  type="text"
                  placeholder={
                    searchMode === 'ai'
                      ? 'Ask AI anything about students, fees, results, attendance...'
                      : 'Search students, codes, invoices — or ask AI...'
                  }
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="flex-1 min-w-0 text-sm focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (searchQuery.trim()) {
                      runAskAi();
                    } else {
                      setSearchMode((m) => (m === 'ai' ? 'search' : 'ai'));
                    }
                  }}
                  title="Ask AI about your school database"
                  className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-bold shrink-0 clasra-transition ${
                    searchMode === 'ai' || searchQuery.trim().length > 10
                      ? 'bg-[#0f1117] text-white'
                      : 'bg-[var(--clasra-lavender)] text-[#312266] hover:brightness-95'
                  }`}
                >
                  <Sparkles className="w-3 h-3" />
                  Ask AI
                </button>
                <button
                  type="button"
                  onClick={() => setShowSearch(false)}
                  aria-label="Close search"
                  className="p-1"
                >
                  <X className="w-4 h-4 text-[#8a909b]" />
                </button>
              </form>

              {searchMode === 'search' ? (
                <div className="divide-y divide-[#f2f4f7]">
                  {searchHits.length === 0 ? (
                    <div className="py-5 text-center space-y-2.5">
                      <p className="text-xs text-[#8a909b]">
                        Type a name, admission number, verification code, or invoice — or click <strong>Ask AI</strong> to query your whole school database.
                      </p>
                      <div className="flex flex-wrap justify-center gap-1.5">
                        {[
                          'Who owes the most fees?',
                          'Summarize published results',
                          'Who was absent today?',
                        ].map((qp) => (
                          <button
                            key={qp}
                            type="button"
                            onClick={() => runAskAi(qp)}
                            className="rounded-full bg-[#f4f3fa] hover:bg-[var(--clasra-lavender)] px-3 py-1 text-[11px] font-semibold text-[#312266]"
                          >
                            {qp}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    searchHits.map((h, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => {
                          h.go();
                          setShowSearch(false);
                          setSearchQuery('');
                        }}
                        className="w-full py-2.5 text-left hover:bg-[#f7f9fc] px-2 rounded-xl"
                      >
                        <div className="text-sm font-semibold text-[#141517]">{h.label}</div>
                        <div className="text-xs text-[#8a909b]">{h.sub}</div>
                      </button>
                    ))
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-[#312266] flex items-center gap-1">
                      <Sparkles className="w-3 h-3" /> School Database Intelligence · Saved History
                    </span>
                    <button
                      type="button"
                      onClick={() => setSearchMode('search')}
                      className="text-[11px] font-semibold text-[#5a606d] hover:text-[#0f1117]"
                    >
                      Back to quick search
                    </button>
                  </div>

                  <div className="max-h-[300px] overflow-y-auto space-y-2 pr-1">
                    {aiHistory.length === 0 && (
                      <p className="text-xs text-[#666b75] py-4 text-center">
                        Ask anything across students, results, fees, attendance, timetables, or messages.
                      </p>
                    )}
                    {aiHistory.map((m) => (
                      <div
                        key={m.id}
                        className={`rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                          m.role === 'user'
                            ? 'bg-[#0f1117] text-white ml-8'
                            : 'bg-[#f4f3fa] text-[#141517] mr-6 whitespace-pre-wrap'
                        }`}
                      >
                        <div>{m.text}</div>
                        <div className={`text-[9px] mt-1 ${m.role === 'user' ? 'text-white/60' : 'text-[#666b75]'}`}>
                          {new Date(m.createdAt).toLocaleString('en-NG', {
                            hour: '2-digit',
                            minute: '2-digit',
                            day: 'numeric',
                            month: 'short',
                          })}
                        </div>
                      </div>
                    ))}
                    {aiQueryBusy && (
                      <div className="rounded-2xl px-3.5 py-2 text-xs bg-[#f4f3fa] text-[#5a606d] mr-6">
                        Checking school database...
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-1.5 pt-1">
                    <button
                      type="button"
                      disabled={aiQueryBusy || !searchQuery.trim()}
                      onClick={() => runAskAi()}
                      className="ml-auto inline-flex items-center gap-1.5 rounded-full bg-[#0f1117] text-white px-4 py-1.5 text-xs font-semibold disabled:opacity-40"
                    >
                      <Send className="w-3 h-3" /> Send prompt
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* 2FA Gate (required by default for Owner, Principal, Bursar — toggleable off in Settings) */}
      {requiresMfa && tab !== 'setup' && (
        <MfaGateModal
          schoolName={state.school.name}
          roleLabel={ROLE_OPTIONS.find((r) => r.value === role)?.label || role}
          onVerify={() => setState((prev) => ({ ...prev, mfaVerifiedSession: true }))}
          onDisableNotice={() => setTab('setup')}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <AppErrorBoundary>
      <ClasraApp />
    </AppErrorBoundary>
  );
}
