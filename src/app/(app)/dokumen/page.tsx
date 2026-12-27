'use client';

import { useHris } from '@/context/HrisContext';
import { useHrisShell } from '@/components/layout/HrisShellContext';
import { DocumentsView } from '@/components/roles/karyawan/DocumentsView';

export default function DokumenPage() {
  const { currentUser } = useHris();
  const { documentSubTab, setDocumentSubTab, openHrdSubTab } = useHrisShell();

  return (
    <DocumentsView
      activeSubTab={documentSubTab}
      onChangeSubTab={setDocumentSubTab}
      onOpenAdminContractManager={
        currentUser?.role === 'hrd' ? () => openHrdSubTab('kontrak') : undefined
      }
    />
  );
}
