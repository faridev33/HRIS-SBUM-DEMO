'use client';

import { useRouter } from 'next/navigation';
import { useHris } from '@/context/HrisContext';
import { useHrisShell } from '@/components/layout/HrisShellContext';
import { HrdView } from '@/components/roles/admin/HrdView';
import { SupervisorPanelView } from '@/components/roles/supervisor/SupervisorPanelView';

export default function HrdPage() {
  const router = useRouter();
  const { currentUser } = useHris();
  const {
    hrdSubTab,
    setHrdSubTab,
    supervisorSubTab,
    setSupervisorSubTab,
    employeeSearchSeed,
    showToast,
  } = useHrisShell();

  if (!currentUser) return null;

  const openDetail = (uid: string) => {
    router.push(`/hrd/karyawan/${encodeURIComponent(uid)}`);
  };

  if (currentUser.role === 'hrd') {
    return (
      <HrdView
        activeSubTab={hrdSubTab}
        onChangeSubTab={setHrdSubTab}
        employeeSearchSeed={employeeSearchSeed}
        detailUid={null}
        onOpenDetail={openDetail}
        onCloseDetail={() => router.push('/hrd')}
      />
    );
  }

  if (currentUser.role === 'supervisor') {
    return (
      <SupervisorPanelView
        onShowToast={showToast}
        activeSubTab={supervisorSubTab}
        onChangeSubTab={setSupervisorSubTab}
        detailUid={null}
        onOpenDetail={openDetail}
        onCloseDetail={() => router.push('/hrd')}
      />
    );
  }

  return null;
}
