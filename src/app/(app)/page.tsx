'use client';

import { useHris } from '@/context/HrisContext';
import { useHrisShell } from '@/components/layout/HrisShellContext';
import { AdminDashboardView } from '@/components/roles/admin/AdminDashboardView';
import { SupervisorDashboardView } from '@/components/roles/supervisor/SupervisorDashboardView';
import { DashboardHome } from '@/components/roles/karyawan/DashboardHome';

export default function BerandaPage() {
  const { currentUser } = useHris();
  const {
    openAttendanceModal,
    navigateTab,
    navigateSubmission,
    navigateDocument,
    openHrdSubTab,
    openSupervisorPanel,
    openEmployeeDirectory,
    showToast,
  } = useHrisShell();

  if (!currentUser) return null;

  if (currentUser.role === 'hrd') {
    return (
      <AdminDashboardView
        onOpenAttendance={openAttendanceModal}
        onNavigateTab={navigateTab}
        onOpenHrdSubTab={openHrdSubTab}
        onOpenEmployeeDirectory={openEmployeeDirectory}
        onShowToast={showToast}
      />
    );
  }

  if (currentUser.role === 'supervisor') {
    return (
      <SupervisorDashboardView
        onOpenPanel={openSupervisorPanel}
        onNavigateTab={navigateTab}
        onNavigateSubmission={navigateSubmission}
        onOpenAttendance={openAttendanceModal}
      />
    );
  }

  return (
    <DashboardHome
      onOpenAttendance={openAttendanceModal}
      onNavigateTab={navigateTab}
      onNavigateSubmission={navigateSubmission}
      onNavigateDocument={navigateDocument}
    />
  );
}
