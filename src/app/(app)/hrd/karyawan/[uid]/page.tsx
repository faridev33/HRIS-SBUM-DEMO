'use client';

import { use } from 'react';
import { useRouter } from 'next/navigation';
import { useHris } from '@/context/HrisContext';
import { useHrisShell } from '@/components/layout/HrisShellContext';
import { HrdView } from '@/components/roles/admin/HrdView';
import { SupervisorPanelView } from '@/components/roles/supervisor/SupervisorPanelView';

export default function EmployeeDetailRoutePage({
  params,
}: {
  params: Promise<{ uid: string }>;
}) {
  const { uid } = use(params);
  const decodedUid = decodeURIComponent(uid);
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

  const openDetail = (nextUid: string) => {
    router.push(`/hrd/karyawan/${encodeURIComponent(nextUid)}`);
  };

  const closeDetail = () => {
    if (currentUser.role === 'supervisor') setSupervisorSubTab('karyawan');
    else setHrdSubTab('karyawan');
    router.push('/hrd');
  };

  if (currentUser.role === 'hrd') {
    return (
      <HrdView
        activeSubTab={hrdSubTab}
        onChangeSubTab={setHrdSubTab}
        employeeSearchSeed={employeeSearchSeed}
        detailUid={decodedUid}
        onOpenDetail={openDetail}
        onCloseDetail={closeDetail}
      />
    );
  }

  if (currentUser.role === 'supervisor') {
    return (
      <SupervisorPanelView
        onShowToast={showToast}
        activeSubTab={supervisorSubTab}
        onChangeSubTab={setSupervisorSubTab}
        detailUid={decodedUid}
        onOpenDetail={openDetail}
        onCloseDetail={closeDetail}
      />
    );
  }

  return null;
}
