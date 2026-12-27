'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { AlertTriangle, CheckCircle2, Loader2, RefreshCw, X } from 'lucide-react';
import { useHris } from '@/context/HrisContext';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import type { DocumentSubTab, MainTab, SubmissionSubTab } from '@/types/hris';
import { describeCloudTarget, formatWaitSeconds, shouldWarnSlowCloud } from '@/utils/cloudStatus';
import { NO_SCHEDULE_ATTENDANCE_NOTICE } from '@/utils/hrisLogic';
import { AppVersionBadge } from '@/components/shared/AppVersionBadge';
import { AttendanceModal } from '@/components/shared/AttendanceModal';
import { BottomNav } from '@/components/shared/BottomNav';
import { HeaderBar } from '@/components/shared/HeaderBar';
import { LoginView } from '@/components/shared/LoginView';
import { ResetPasswordView } from '@/components/shared/ResetPasswordView';
import { SbumBadgeIcon } from '@/components/shared/SbumLogo';
import { StarryBackdrop } from '@/components/shared/StarryBackdrop';
import type { HrdSubTab } from '@/components/roles/admin/HrdView';
import type { SupervisorSubTab } from '@/components/roles/supervisor/SupervisorPanelView';
import { HrisShellProvider } from './HrisShellContext';

const MAIN_TAB_ROUTES: Record<MainTab, string> = {
  beranda: '/',
  presensi: '/presensi',
  schedule: '/schedule',
  pengajuan: '/pengajuan',
  dokumen: '/dokumen',
  hrd: '/hrd',
  ai: '/ai',
  pengaturan: '/pengaturan',
};

const VALID_MAIN_TABS: Record<string, true> = {
  beranda: true,
  presensi: true,
  schedule: true,
  pengajuan: true,
  dokumen: true,
  hrd: true,
  ai: true,
  pengaturan: true,
};

function isMainTab(value: string | null): value is MainTab {
  return value !== null && Boolean(VALID_MAIN_TABS[value]);
}

function isIsoDate(value: string | null): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function pathnameToMainTab(pathname: string): MainTab {
  if (pathname.startsWith('/presensi')) return 'presensi';
  if (pathname.startsWith('/schedule')) return 'schedule';
  if (pathname.startsWith('/pengajuan')) return 'pengajuan';
  if (pathname.startsWith('/dokumen')) return 'dokumen';
  if (pathname.startsWith('/hrd')) return 'hrd';
  if (pathname.startsWith('/ai')) return 'ai';
  if (pathname.startsWith('/pengaturan')) return 'pengaturan';
  return 'beranda';
}

function recordPushClick(url: string): void {
  const client = getSupabaseBrowserClient();
  if (!client) return;
  void client.rpc('record_push_click', { p_url: url }).then(
    () => undefined,
    () => undefined
  );
}

function CloudConnectingSplash({
  elapsedMs,
  cloudTarget,
  onRetry,
  onKeepWaiting,
}: {
  elapsedMs: number;
  cloudTarget: string;
  onRetry: () => void;
  onKeepWaiting: () => void;
}) {
  const slow = shouldWarnSlowCloud(elapsedMs);
  return (
    <div className="relative min-h-screen bg-[#F4F7FB] flex flex-col items-center justify-center p-6 text-center gap-4">
      <StarryBackdrop />
      <div className="relative z-10 rounded-3xl bg-white/90 border border-slate-200 px-6 py-5 shadow-lg flex flex-col items-center gap-3.5">
        <SbumBadgeIcon className="w-14 h-14" />
        <div className="flex items-center gap-2 text-sm font-bold text-[#0B2453]">
          {slow ? (
            <AlertTriangle className="w-4 h-4 text-amber-600" />
          ) : (
            <Loader2 className="w-4 h-4 animate-spin text-[#C69214]" />
          )}
          <span>
            {slow
              ? 'Cloud HRIS belum merespons'
              : 'Menghubungkan ke Cloud HRIS PT Sinar Bunga Mas...'}
          </span>
        </div>
        {slow && (
          <>
            <p className="max-w-xs text-[11px] leading-relaxed text-slate-600">
              Sudah menunggu {formatWaitSeconds(elapsedMs)} tanpa jawaban dari{' '}
              <strong className="text-[#0B2453]">{cloudTarget}</strong>. Servernya sedang lambat,
              sedang bangun dari mode tidur, atau tidak dapat dihubungi — data Anda tidak hilang.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={onRetry}
                className="h-9 px-3 rounded-xl bg-[#C69214] hover:bg-[#b18212] text-[#0B2453] text-[11px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Coba lagi
              </button>
              <button
                type="button"
                onClick={onKeepWaiting}
                className="h-9 px-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-[11px] font-bold text-slate-600 inline-flex items-center gap-1.5 cursor-pointer"
              >
                Tetap tunggu
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export function HrisShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname() || '/';
  const searchParams = useSearchParams();

  const {
    authReady,
    firebaseUser,
    needsEmailVerification,
    isPasswordRecovery,
    currentUser,
    leaves,
    overtimes,
    shiftSwaps,
    exitClearances,
    canReview,
    isDivisionShiftSwapAllowed,
    todayAttendanceAvailability,
  } = useHris();

  const cloudTarget = describeCloudTarget(process.env.NEXT_PUBLIC_SUPABASE_URL);
  const bootWaiting = !authReady || (Boolean(firebaseUser) && !currentUser);
  const [cloudWaitMs, setCloudWaitMs] = useState(0);
  const [slowWarningDismissed, setSlowWarningDismissed] = useState(false);

  useEffect(() => {
    if (!bootWaiting) {
      setCloudWaitMs(0);
      return;
    }
    const startedAt = Date.now();
    setCloudWaitMs(0);
    const timer = window.setInterval(() => setCloudWaitMs(Date.now() - startedAt), 1000);
    return () => window.clearInterval(timer);
  }, [bootWaiting]);

  useEffect(() => {
    if (!bootWaiting) setSlowWarningDismissed(false);
  }, [bootWaiting]);

  const waitMsShown = slowWarningDismissed ? 0 : cloudWaitMs;

  const [submissionSubTab, setSubmissionSubTab] = useState<SubmissionSubTab>('izin');
  const [documentSubTab, setDocumentSubTab] = useState<DocumentSubTab>('slip');
  const [hrdSubTab, setHrdSubTab] = useState<HrdSubTab>('persetujuan');
  const [supervisorSubTab, setSupervisorSubTab] = useState<SupervisorSubTab>('persetujuan');
  const [employeeSearchSeed, setEmployeeSearchSeed] = useState('');
  const [attendanceModalMode, setAttendanceModalMode] = useState<'in' | 'out' | null>(null);
  const [focusScheduleDate, setFocusScheduleDate] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const deepLinkAppliedRef = useRef(false);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 3500);
  }, []);

  const openAttendanceModal = useCallback(
    (mode: 'in' | 'out') => {
      if (mode === 'in' && !todayAttendanceAvailability?.canClockIn) {
        showToast(todayAttendanceAvailability?.clockInBlockReason ?? NO_SCHEDULE_ATTENDANCE_NOTICE);
        return;
      }
      if (mode === 'out' && !todayAttendanceAvailability?.canClockOut) {
        showToast(todayAttendanceAvailability?.clockOutBlockReason ?? NO_SCHEDULE_ATTENDANCE_NOTICE);
        return;
      }
      setAttendanceModalMode(mode);
    },
    [showToast, todayAttendanceAvailability]
  );

  const sessionActive = Boolean(currentUser && firebaseUser && !needsEmailVerification);
  const activeTab = pathnameToMainTab(pathname);

  const navigateTab = useCallback(
    (tab: MainTab) => {
      const isHrd = currentUser?.role === 'hrd';
      const isSupervisor = currentUser?.role === 'supervisor';
      const canAccessHrdPanel = isHrd || isSupervisor;

      let targetTab = tab;
      if (targetTab === 'hrd' && !canAccessHrdPanel) targetTab = 'beranda';
      if (targetTab === 'ai' && !isHrd) targetTab = 'beranda';
      if (targetTab === 'presensi' && currentUser?.attendanceExempt === true) targetTab = 'beranda';

      router.push(MAIN_TAB_ROUTES[targetTab]);
    },
    [currentUser?.attendanceExempt, currentUser?.role, router]
  );

  // Deep link dari notifikasi: /?tab=schedule&date=YYYY-MM-DD&push=1
  useEffect(() => {
    if (!sessionActive) {
      deepLinkAppliedRef.current = false;
      return;
    }
    if (deepLinkAppliedRef.current) return;
    deepLinkAppliedRef.current = true;

    const dateParam = searchParams.get('date');
    const tabParam = searchParams.get('tab');
    const isPushClick = searchParams.get('push') === '1';
    const nextDate = isIsoDate(dateParam) ? dateParam : null;
    let nextTab = isMainTab(tabParam) ? tabParam : null;

    if (nextTab === 'hrd' && currentUser?.role !== 'hrd' && currentUser?.role !== 'supervisor') {
      nextTab = 'beranda';
    }
    if (nextTab === 'ai' && currentUser?.role !== 'hrd') {
      nextTab = 'beranda';
    }
    if (nextTab === 'presensi' && currentUser?.attendanceExempt === true) {
      nextTab = 'beranda';
    }

    if (isPushClick) {
      recordPushClick(`${pathname}?${searchParams.toString()}`);
    }

    if (nextDate) setFocusScheduleDate(nextDate);

    if (nextTab || nextDate) {
      const target = nextTab ? MAIN_TAB_ROUTES[nextTab] : '/schedule';
      const nextParams = new URLSearchParams(searchParams.toString());
      nextParams.delete('tab');
      nextParams.delete('push');
      const qs = nextParams.toString();
      router.replace(qs ? `${target}?${qs}` : target);
    }
  }, [currentUser, pathname, router, searchParams, sessionActive]);

  // Service worker notification click message
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;

    const handleNotificationClick = (event: MessageEvent) => {
      const data = event.data as { type?: unknown; url?: unknown } | null;
      if (!data || data.type !== 'SBM_NOTIFICATION_CLICK' || typeof data.url !== 'string') {
        return;
      }

      let target: URL;
      try {
        target = new URL(data.url, window.location.origin);
      } catch {
        return;
      }

      const tab = target.searchParams.get('tab');
      const date = target.searchParams.get('date');
      if (target.searchParams.get('push') === '1') {
        recordPushClick(`${target.pathname}${target.search}`);
      }
      if (isIsoDate(date)) setFocusScheduleDate(date);

      if (isMainTab(tab)) {
        navigateTab(tab);
      } else if (isIsoDate(date)) {
        router.push(`/schedule?date=${date}`);
      }
    };

    navigator.serviceWorker.addEventListener('message', handleNotificationClick);
    return () => navigator.serviceWorker.removeEventListener('message', handleNotificationClick);
  }, [navigateTab, router]);

  const pendingApprovalsCount = useMemo(
    () =>
      leaves.filter((l) => l.status === 'Menunggu' && canReview(l.uid, l.supervisorUid)).length +
      overtimes.filter(
        (o) =>
          o.status === 'Menunggu' &&
          canReview(o.uid, o.supervisorUid) &&
          !(currentUser?.role === 'supervisor' && o.supervisorStatus === 'Disetujui')
      ).length +
      shiftSwaps.filter((s) => s.status === 'Menunggu' && canReview(s.uid, s.supervisorUid)).length +
      exitClearances.filter((e) => e.status === 'Menunggu' && canReview(e.uid, e.supervisorUid)).length,
    [leaves, overtimes, shiftSwaps, exitClearances, canReview, currentUser?.role]
  );

  const canCurrentDivisionSwapShift = currentUser
    ? isDivisionShiftSwapAllowed(currentUser.division)
    : true;

  useEffect(() => {
    if (!canCurrentDivisionSwapShift && submissionSubTab === 'shift') {
      setSubmissionSubTab('izin');
    }
  }, [canCurrentDivisionSwapShift, submissionSubTab]);

  const navigateSubmission = useCallback(
    (sub: SubmissionSubTab) => {
      setSubmissionSubTab(sub === 'shift' && !canCurrentDivisionSwapShift ? 'izin' : sub);
      navigateTab('pengajuan');
    },
    [canCurrentDivisionSwapShift, navigateTab]
  );

  const navigateDocument = useCallback(
    (sub: DocumentSubTab) => {
      setDocumentSubTab(sub);
      navigateTab('dokumen');
    },
    [navigateTab]
  );

  const openHrdSubTab = useCallback(
    (sub: HrdSubTab) => {
      setHrdSubTab(sub);
      navigateTab('hrd');
    },
    [navigateTab]
  );

  const openSupervisorPanel = useCallback(
    (sub: SupervisorSubTab = 'persetujuan') => {
      setSupervisorSubTab(sub);
      navigateTab('hrd');
    },
    [navigateTab]
  );

  const openEmployeeDirectory = useCallback(
    (searchTerm: string) => {
      setEmployeeSearchSeed(searchTerm);
      setHrdSubTab('karyawan');
      navigateTab('hrd');
    },
    [navigateTab]
  );

  const shellContextValue = useMemo(
    () => ({
      openAttendanceModal,
      showToast,
      navigateTab,
      navigateSubmission,
      navigateDocument,
      openHrdSubTab,
      openSupervisorPanel,
      openEmployeeDirectory,
      employeeSearchSeed,
      hrdSubTab,
      setHrdSubTab,
      supervisorSubTab,
      setSupervisorSubTab,
      submissionSubTab,
      setSubmissionSubTab,
      documentSubTab,
      setDocumentSubTab,
      focusScheduleDate,
    }),
    [
      openAttendanceModal,
      showToast,
      navigateTab,
      navigateSubmission,
      navigateDocument,
      openHrdSubTab,
      openSupervisorPanel,
      openEmployeeDirectory,
      employeeSearchSeed,
      hrdSubTab,
      supervisorSubTab,
      submissionSubTab,
      documentSubTab,
      focusScheduleDate,
    ]
  );

  // Enforce role-based route access even if user types URL directly
  useEffect(() => {
    if (!sessionActive || !currentUser) return;
    const isHrd = currentUser.role === 'hrd';
    const isSupervisor = currentUser.role === 'supervisor';
    if (activeTab === 'hrd' && !isHrd && !isSupervisor) {
      router.replace('/');
    } else if (activeTab === 'ai' && !isHrd) {
      router.replace('/');
    } else if (activeTab === 'presensi' && currentUser.attendanceExempt === true) {
      router.replace('/');
    }
  }, [activeTab, currentUser, router, sessionActive]);

  if (!authReady) {
    return (
      <CloudConnectingSplash
        elapsedMs={waitMsShown}
        cloudTarget={cloudTarget}
        onRetry={() => window.location.reload()}
        onKeepWaiting={() => setSlowWarningDismissed(true)}
      />
    );
  }

  if (isPasswordRecovery) {
    return <ResetPasswordView />;
  }

  if (firebaseUser && !needsEmailVerification && !currentUser) {
    return (
      <CloudConnectingSplash
        elapsedMs={waitMsShown}
        cloudTarget={cloudTarget}
        onRetry={() => window.location.reload()}
        onKeepWaiting={() => setSlowWarningDismissed(true)}
      />
    );
  }

  if (!currentUser || !firebaseUser || needsEmailVerification) {
    return <LoginView onLoginSuccess={() => router.replace('/')} />;
  }

  const isHrd = currentUser.role === 'hrd';
  const isSupervisor = currentUser.role === 'supervisor';
  const canAccessHrdPanel = isHrd || isSupervisor;

  return (
    <HrisShellProvider value={shellContextValue}>
      <div className="relative min-h-screen bg-[#F4F7FB] text-slate-900 flex flex-col">
        <StarryBackdrop />
        <HeaderBar
          activeTab={activeTab}
          onSelectTab={navigateTab}
          pendingCount={pendingApprovalsCount}
        />

        <main className="relative z-10 flex-1 w-full mx-auto px-4 sm:px-6 lg:px-8 lg:w-[92%] max-w-[1900px] pt-5 pb-24 lg:pb-10">
          {toast && (
            <div
              role="status"
              className="no-print toast-enter mb-4 rounded-2xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-xs sm:text-sm font-bold text-emerald-800 flex items-center justify-between gap-2 shadow-xs"
            >
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
                <span>{toast}</span>
              </div>
              <button
                type="button"
                onClick={() => setToast(null)}
                aria-label="Tutup notifikasi"
                className="p-1 text-emerald-700 hover:text-emerald-950 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          <div key={pathname} className="view-enter">
            {children}
          </div>

          <footer className="no-print mt-8 border-t border-slate-200/70 pt-5 pb-2">
            <AppVersionBadge className="w-full" />
          </footer>
        </main>

        <BottomNav
          activeTab={activeTab}
          onSelectTab={navigateTab}
          pendingCount={pendingApprovalsCount}
          panelAccess={canAccessHrdPanel}
        />

        {attendanceModalMode && (
          <AttendanceModal
            mode={attendanceModalMode}
            onClose={() => setAttendanceModalMode(null)}
            onSuccess={(msg) => {
              setAttendanceModalMode(null);
              showToast(msg);
            }}
          />
        )}
      </div>
    </HrisShellProvider>
  );
}
