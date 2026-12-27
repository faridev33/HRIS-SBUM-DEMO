'use client';

import { useRouter } from 'next/navigation';
import { useHris } from '@/context/HrisContext';
import { useHrisShell } from '@/components/layout/HrisShellContext';
import { NewEmployeePage } from '@/components/roles/admin/NewEmployeePage';

export default function NewEmployeeRoutePage() {
  const router = useRouter();
  const { currentUser } = useHris();
  const { showToast, setHrdSubTab, setSupervisorSubTab } = useHrisShell();

  if (!currentUser || (currentUser.role !== 'hrd' && currentUser.role !== 'supervisor')) {
    return null;
  }

  const mode = currentUser.role === 'supervisor' ? 'supervisor' : 'hrd';

  return (
    <NewEmployeePage
      mode={mode}
      onBack={() => {
        if (mode === 'supervisor') setSupervisorSubTab('karyawan');
        else setHrdSubTab('karyawan');
        router.push('/hrd');
      }}
      onCreated={(employee) => {
        router.replace(`/hrd/karyawan/${encodeURIComponent(employee.uid)}`);
      }}
      onShowToast={showToast}
    />
  );
}
