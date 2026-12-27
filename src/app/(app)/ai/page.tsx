'use client';

import { useHris } from '@/context/HrisContext';
import { useHrisShell } from '@/components/layout/HrisShellContext';
import { AiAssistantView } from '@/components/roles/admin/AiAssistantView';

export default function AiPage() {
  const { currentUser } = useHris();
  const { navigateTab } = useHrisShell();

  if (currentUser?.role !== 'hrd') return null;

  return <AiAssistantView onOpenSettings={() => navigateTab('pengaturan')} />;
}
