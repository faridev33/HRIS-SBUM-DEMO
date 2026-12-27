'use client';

import dynamic from 'next/dynamic';
import type { AttendanceLocationMapProps } from './AttendanceLocationMapClient';

export type { GoogleMapLayerType, AttendanceLocationMapProps } from './AttendanceLocationMapClient';

const DynamicMap = dynamic<AttendanceLocationMapProps>(
  () => import('./AttendanceLocationMapClient').then((mod) => mod.AttendanceLocationMap),
  {
    ssr: false,
    loading: () => (
      <div className="h-[220px] w-full rounded-2xl border border-slate-200 bg-slate-100/70 animate-pulse flex items-center justify-center text-xs text-slate-500">
        Memuat peta lokasi...
      </div>
    ),
  }
);

export function AttendanceLocationMap(props: AttendanceLocationMapProps) {
  return <DynamicMap {...props} />;
}
