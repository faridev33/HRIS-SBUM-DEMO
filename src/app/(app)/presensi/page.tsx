'use client';

import { useHrisShell } from '@/components/layout/HrisShellContext';
import { PresensiView } from '@/components/shared/PresensiView';

export default function PresensiPage() {
  const { openAttendanceModal, navigateTab } = useHrisShell();

  return (
    <PresensiView
      onOpenAttendance={openAttendanceModal}
      onNavigateToSettings={() => navigateTab('pengaturan')}
    />
  );
}
