'use client';

import { useHrisShell } from '@/components/layout/HrisShellContext';
import { ScheduleView } from '@/components/roles/karyawan/ScheduleView';

export default function SchedulePage() {
  const { navigateSubmission, focusScheduleDate } = useHrisShell();

  return <ScheduleView onOpenShiftSwap={navigateSubmission} focusDate={focusScheduleDate} />;
}
