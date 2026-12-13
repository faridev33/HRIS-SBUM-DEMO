import React from 'react';
import { AlertTriangle, CheckCircle2, Loader2, Sparkles, Trash2, UserPlus, XCircle } from 'lucide-react';
import type { ChatMessageAction } from '../../utils/aiRag';
import { summarizeActionRows } from '../../utils/aiActions';
import type { EmployeeImportRow } from '../../utils/employeeImport';

interface AiEmployeeActionCardProps {
  action: ChatMessageAction;
  /** Draft yang sudah divalidasi ulang (status bisa berubah bila email sudah dipakai). */
  rows: EmployeeImportRow[];
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * Kartu konfirmasi aksi asisten AI: daftar calon karyawan + tombol buat akun.
 *
 * Model AI tidak pernah menulis ke database sendiri — ia hanya mengusulkan, dan
 * HRD menekan tombol di kartu ini. Semua baris memakai validator yang sama dengan
 * Impor Excel (email unik, divisi terdaftar, jabatan wajib).
 */
export function AiEmployeeActionCard({ action, rows, busy, onConfirm, onCancel }: AiEmployeeActionCardProps) {
  const summary = summarizeActionRows(rows);
  const isPending = action.state === 'pending';
  const results = action.results ?? [];

  return (
    <div className="mt-2 rounded-2xl border border-[#C69214]/50 bg-[#FFFBEB] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-[#0B2453]">
          <Sparkles className="w-3.5 h-3.5 text-[#C69214]" />
          Usulan pembuatan akun karyawan
        </p>
        <span
          className={`rounded-full border px-2 py-0.5 text-[10px] font-extrabold ${
            action.state === 'done'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
              : action.state === 'cancelled'
                ? 'border-slate-200 bg-slate-100 text-slate-500'
                : 'border-amber-300 bg-amber-100 text-amber-900'
          }`}
        >
          {action.state === 'done' ? 'Selesai' : action.state === 'cancelled' ? 'Dibatalkan' : 'Menunggu konfirmasi'}
        </span>
      </div>

      {action.state !== 'done' && (
        <div className="mt-2 max-h-52 overflow-y-auto overscroll-contain rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-left text-[11px]">
          <thead className="sticky top-0 bg-slate-100 text-[10px] uppercase tracking-wide text-slate-600">
            <tr>
              <th className="px-2 py-1.5">Nama</th>
              <th className="px-2 py-1.5">Email</th>
              <th className="px-2 py-1.5">Divisi</th>
              <th className="px-2 py-1.5">Jabatan</th>
              <th className="px-2 py-1.5">Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const ok = row.errors.length === 0;
              return (
                <tr key={row.rowNumber} className={ok ? 'bg-white' : 'bg-rose-50/70'}>
                  <td className="px-2 py-1.5 font-semibold text-[#0B2453]">{row.input.name || '-'}</td>
                  <td className="px-2 py-1.5 text-slate-600">{row.input.email || '-'}</td>
                  <td className="px-2 py-1.5 text-slate-600">{row.input.division || '-'}</td>
                  <td className="px-2 py-1.5 text-slate-600">{row.input.position || '-'}</td>
                  <td className="px-2 py-1.5">
                    {ok ? (
                      <span className="font-extrabold text-emerald-700">siap</span>
                    ) : (
                      <span className="font-semibold text-rose-700">{row.errors.join(' ')}</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        </div>
      )}

      {isPending && (
        <>
          <p className="mt-2 text-[11px] text-slate-600">
            {summary.ready} siap dibuat{summary.invalid > 0 ? `, ${summary.invalid} perlu dilengkapi` : ''}.
            Kata sandi awal dibuat otomatis (12 karakter) dan ditampilkan setelah akun dibuat.
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onConfirm}
              disabled={busy || summary.ready === 0}
              className="h-9 px-3 rounded-xl bg-[#C69214] hover:bg-[#b18212] disabled:opacity-50 text-[#0B2453] text-[11px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
            >
              {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UserPlus className="w-3.5 h-3.5" />}
              {busy ? 'Membuat akun…' : `Buat ${summary.ready} Akun`}
            </button>
            <button
              type="button"
              onClick={onCancel}
              disabled={busy}
              className="h-9 px-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 text-[11px] font-bold text-slate-600 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Batal
            </button>
            {summary.invalid > 0 && (
              <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-800">
                <AlertTriangle className="w-3 h-3" />
                Lengkapi baris merah lewat chat, atau pakai Impor Excel
              </span>
            )}
          </div>
        </>
      )}

      {action.state === 'done' && results.length > 0 && (
        <div className="mt-2 space-y-1">
          {results.map((result, index) => (
            <p key={`${result.name}-${index}`} className="flex items-start gap-1.5 text-[11px] text-slate-700">
              {result.ok ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <XCircle className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
              )}
              <span>
                <strong className="text-[#0B2453]">{result.name || '(tanpa nama)'}</strong> — {result.message}
              </span>
            </p>
          ))}
        </div>
      )}

      {action.state === 'cancelled' && (
        <p className="mt-2 text-[11px] text-slate-500">Usulan ini dibatalkan; tidak ada akun yang dibuat.</p>
      )}
    </div>
  );
}
