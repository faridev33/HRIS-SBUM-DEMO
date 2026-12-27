'use client';

import { useHrisShell } from '@/components/layout/HrisShellContext';
import { SubmissionsView } from '@/components/roles/karyawan/SubmissionsView';

export default function PengajuanPage() {
  const { submissionSubTab, setSubmissionSubTab } = useHrisShell();

  return <SubmissionsView activeSubTab={submissionSubTab} onChangeSubTab={setSubmissionSubTab} />;
}
