import React, { Suspense } from 'react';
import { HrisProvider } from '@/context/HrisContext';
import { HrisShell } from '@/components/layout/HrisShell';

export default function AppGroupLayout({ children }: { children: React.ReactNode }) {
  return (
    <HrisProvider>
      <Suspense fallback={null}>
        <HrisShell>{children}</HrisShell>
      </Suspense>
    </HrisProvider>
  );
}
