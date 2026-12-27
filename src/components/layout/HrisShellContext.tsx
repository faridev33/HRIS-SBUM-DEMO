'use client';

import React, { createContext, useContext } from 'react';
import type { DocumentSubTab, MainTab, SubmissionSubTab } from '@/types/hris';
import type { HrdSubTab } from '@/components/roles/admin/HrdView';
import type { SupervisorSubTab } from '@/components/roles/supervisor/SupervisorPanelView';

export interface HrisShellContextValue {
  openAttendanceModal: (mode: 'in' | 'out') => void;
  showToast: (message: string) => void;
  navigateTab: (tab: MainTab) => void;
  navigateSubmission: (sub: SubmissionSubTab) => void;
  navigateDocument: (sub: DocumentSubTab) => void;
  openHrdSubTab: (sub: HrdSubTab) => void;
  openSupervisorPanel: (sub?: SupervisorSubTab) => void;
  openEmployeeDirectory: (searchTerm: string) => void;
  employeeSearchSeed: string;
  hrdSubTab: HrdSubTab;
  setHrdSubTab: (sub: HrdSubTab) => void;
  supervisorSubTab: SupervisorSubTab;
  setSupervisorSubTab: (sub: SupervisorSubTab) => void;
  submissionSubTab: SubmissionSubTab;
  setSubmissionSubTab: (sub: SubmissionSubTab) => void;
  documentSubTab: DocumentSubTab;
  setDocumentSubTab: (sub: DocumentSubTab) => void;
  focusScheduleDate: string | null;
}

const HrisShellContext = createContext<HrisShellContextValue | null>(null);

export function HrisShellProvider({
  value,
  children,
}: {
  value: HrisShellContextValue;
  children: React.ReactNode;
}) {
  return <HrisShellContext.Provider value={value}>{children}</HrisShellContext.Provider>;
}

export function useHrisShell(): HrisShellContextValue {
  const ctx = useContext(HrisShellContext);
  if (!ctx) throw new Error('useHrisShell harus digunakan di dalam HrisShellProvider');
  return ctx;
}
