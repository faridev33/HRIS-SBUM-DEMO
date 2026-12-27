'use client';

import React, { useEffect } from 'react';
import { initTelemetry } from '@/utils/telemetry';
import { registerServiceWorker } from '@/utils/pwa';
import { AuthProvider } from '@/contexts/AuthContext';
import { ThemeProvider } from '@/contexts/ThemeContext';
import { ErrorBoundary } from '@/components/shared/ErrorBoundary';

export function AppProviders({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    initTelemetry();
    registerServiceWorker();
  }, []);

  return (
    <ErrorBoundary>
      <ThemeProvider>
        <AuthProvider>{children}</AuthProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
