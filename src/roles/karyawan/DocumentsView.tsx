import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  Clock3,
  FileBadge2,
  Image as ImageIcon,
  Pencil,
  PenTool,
  Printer,
} from 'lucide-react';
import { useHris } from '../../context/HrisContext';
import type { DocumentSubTab, EmployeePeriodIncome } from '../../types/hris';
import {
  PAYOUT_STATUS_LABELS,
  buildDefaultContractDocument,
  buildRecentPayslipPeriods,
  calculatePayslip,
  contractTypeFullLabel,
  formatIndonesianDateFromIso,
  formatRupiah,
} from '../../utils/hrisLogic';
import { loadPeriodIncomes } from '../../utils/periodIncomeStore';
import {
  formatPayrollPayoutBank,
  payrollPayoutAmountDiffers,
  resolvePayrollPayoutState,
} from '../../utils/payrollPayout';
import { usePayrollPayout } from '../../shared/usePayrollPayout';
import { ImageZoomModal } from '../../shared/ImageZoomModal';
import { SbumBadgeIcon } from '../../shared/SbumLogo';

interface DocumentsViewProps {
  activeSubTab: DocumentSubTab;
  onChangeSubTab: (sub: DocumentSubTab) => void;
  onOpenAdminContractManager?: () => void;
}
export function DocumentsView({
  activeSubTab,
  onChangeSubTab,
  onOpenAdminContractManager,
}: DocumentsViewProps) {
  const {
    currentUser,
    attendance,
    overtimes,
    payslipComponents,
    payrollSettings,
    userPayrollConfigs,
    employeeContracts,
    wibNow,
    signContract,
    shiftTemplateFor,
    leaves,
  } = useHris();

  const payslipPeriods = useMemo(
    () => buildRecentPayslipPeriods(wibNow.year, wibNow.month + 1),
    [wibNow.year, wibNow.month]
  );
  const [selectedPeriodKey, setSelectedPeriodKey] = useState(payslipPeriods[0].key);
  const selectedPeriod =
    payslipPeriods.find((p) => p.key === selectedPeriodKey) ?? {
      key: wibNow.periodKey,
      label: wibNow.periodLabel,
    };
  const [signing, setSigning] = useState(false);
  const [signError, setSignError] = useState<string | null>(null);
  const [periodIncomes, setPeriodIncomes] = useState<EmployeePeriodIncome[]>([]);
  const [proofOpen, setProofOpen] = useState(false);
  const {
    payout,
    state: payoutLoad,
    retry: retryPayout,
  } = usePayrollPayout(currentUser?.uid ?? '', selectedPeriod.key);

  useEffect(() => {
    let active = true;
    loadPeriodIncomes(selectedPeriod.key)
      .then((rows) => {
        if (active) setPeriodIncomes(rows);
      })
      .catch(() => {
        if (active) setPeriodIncomes([]);
      });
    return () => {
      active = false;
    };
  }, [selectedPeriod.key]);

  useEffect(() => {
    setProofOpen(false);
  }, [selectedPeriod.key]);

  const payslip = useMemo(() => {
    if (!currentUser) return null;
    return calculatePayslip(
      currentUser,
      selectedPeriod.key,
      selectedPeriod.label,
      attendance,
      overtimes,
      payslipComponents,
      payrollSettings,
      userPayrollConfigs[currentUser.uid],
      periodIncomes,
      leaves
    );
  }, [
    currentUser,
    selectedPeriod.key,
    selectedPeriod.label,
    attendance,
    overtimes,
    payslipComponents,
    payrollSettings,
    userPayrollConfigs,
    periodIncomes,
  ]);
  if (!currentUser || !payslip) return null;

  const payoutState =
    payoutLoad === 'ready'
      ? resolvePayrollPayoutState({
          netPay: payslip.netPay,
          payoutStatus: payslip.payoutStatus,
          payout,
        })
      : null;
  const payoutDiffers = payout ? payrollPayoutAmountDiffers(payout, payslip.netPay) : false;

  const contractDoc =
    employeeContracts[currentUser.uid] ?? buildDefaultContractDocument(currentUser);

  const handleSignContract = async () => {
    setSigning(true);
    setSignError(null);
    try {
      const res = await signContract(currentUser.uid);
      if (!res.ok) setSignError(res.error ?? 'Gagal menyimpan tanda tangan kontrak.');
    } finally {
      setSigning(false);
    }
  };

  const subTabs: Array<{ id: DocumentSubTab; label: string; icon: React.ReactNode }> = [
    { id: 'slip', label: 'Slip Gaji', icon: <Banknote className="w-4 h-4" /> },
    { id: 'pkwt', label: 'PKO / PKWT', icon: <FileBadge2 className="w-4 h-4" /> },
  ];

  return (
    <div className="space-y-5">
      {/* Segmented Sub-Tab Bar */}
      <div className="no-print rounded-2xl bg-white p-1.5 shadow-sm border border-slate-200/80 grid grid-cols-2 gap-1.5">
        {subTabs.map((tab) => {
          const active = activeSubTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onChangeSubTab(tab.id)}
              className={`h-11 rounded-xl px-3 text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer ${
                active
                  ? 'bg-[#0B2453] text-white shadow-xs'
                  : 'sbm-subnav-tab'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: SLIP GAJI */}
      {activeSubTab === 'slip' && (
        <section className="rounded-3xl bg-white p-5 sm:p-7 shadow-[0_6px_24px_rgba(11,36,83,0.06)] border border-slate-200/70 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
            <div className="flex items-center gap-3">
              <SbumBadgeIcon className="w-11 h-11" />
              <div>
                <h1 className="text-base sm:text-lg font-extrabold text-[#0B2453]">
                  Slip Gaji Karyawan
                </h1>
                <p className="text-xs text-slate-500">
                  PT Sinar Bunga Mas &bull; Periode {payslip.periodLabel}
                  {payslip.periodRangeLabel ? ` (${payslip.periodRangeLabel})` : ''}
                </p>
              </div>
            </div>

            <div className="no-print flex items-center gap-2">
              <select
                aria-label="Pilih periode slip gaji"
                value={selectedPeriod.key}
                onChange={(e) => setSelectedPeriodKey(e.target.value)}
                className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-[#0B2453] focus:border-[#0B2453] focus:outline-none"
              >
                {payslipPeriods.map((p) => (
                  <option key={p.key} value={p.key}>
                    {p.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => window.print()}
                className="h-10 px-4 rounded-xl bg-[#0B2453] hover:bg-[#163A7A] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>Cetak / PDF</span>
              </button>
            </div>
          </div>

          {/* Bukti transfer gaji periode terpilih (tercetak di slip). */}
          {payoutLoad === 'loading' && (
            <div className="no-print rounded-2xl border border-slate-300 bg-slate-50 px-4 py-3 text-xs text-slate-700">
              <div className="flex items-center gap-1.5 text-sm font-extrabold">
                <Clock3 className="w-4 h-4 shrink-0 text-slate-500" />
                <span>Memuat status transfer gaji {selectedPeriod.label}...</span>
              </div>
            </div>
          )}

          {payoutLoad === 'error' && (
            <div className="rounded-2xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs text-rose-950">
              <div className="flex items-center gap-1.5 text-sm font-extrabold">
                <Clock3 className="w-4 h-4 shrink-0 text-rose-600" />
                <span>Status transfer gaji {selectedPeriod.label} tidak dapat dimuat</span>
              </div>
              <p className="mt-1 font-semibold">
                Jangan anggap gaji belum ditransfer. Muat ulang status atau hubungi Admin HRD
                untuk memastikan pencatatan transfernya.
              </p>
              <button
                type="button"
                onClick={retryPayout}
                className="no-print mt-2 h-8 px-3 rounded-lg border border-rose-300 bg-white hover:bg-rose-100 text-rose-800 text-[11px] font-extrabold cursor-pointer"
              >
                Coba Lagi
              </button>
            </div>
          )}

          {payoutState === 'paid' && payout && (
            <div className="rounded-2xl border border-emerald-300 bg-emerald-50 px-4 py-3.5 text-xs text-emerald-950">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-1.5 text-sm font-extrabold">
                    <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
                    <span>Gaji {selectedPeriod.label} sudah ditransfer</span>
                  </div>
                  <div className="font-semibold text-emerald-900">
                    {formatRupiah(payout.amount)} &bull;{' '}
                    {formatIndonesianDateFromIso(payout.paidDate)} &bull;{' '}
                    {formatPayrollPayoutBank(payout)}
                  </div>
                  {payout.bankAccountName && (
                    <div className="text-[11px] text-emerald-800">
                      Rekening a.n. {payout.bankAccountName}
                    </div>
                  )}
                  {payout.transferRef && (
                    <div className="text-[11px] text-emerald-800">
                      Referensi transfer:{' '}
                      <span className="font-mono font-bold">{payout.transferRef}</span>
                    </div>
                  )}
                  {payout.note && (
                    <div className="text-[11px] text-emerald-800">Catatan HRD: {payout.note}</div>
                  )}
                  {payoutDiffers && (
                    <div className="mt-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] font-semibold text-amber-900">
                      Nominal slip saat ini {formatRupiah(payslip.netPay)} berbeda dari nominal
                      yang ditransfer {formatRupiah(payout.amount)}. Bukti transfer tetap memakai
                      nominal saat transfer.
                    </div>
                  )}
                </div>
                {payout.proofUrl && (
                  <button
                    type="button"
                    onClick={() => setProofOpen(true)}
                    className="no-print shrink-0 h-9 px-3 rounded-xl border border-emerald-400 bg-white hover:bg-emerald-100 text-emerald-900 text-[11px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <ImageIcon className="w-3.5 h-3.5" />
                    <span>Lihat Bukti</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {payoutLoad === 'ready' && payoutState === 'unpaid' && (
            <div className="rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950">
              <div className="flex items-center gap-1.5 text-sm font-extrabold">
                <Clock3 className="w-4 h-4 shrink-0 text-amber-600" />
                <span>Belum ada bukti transfer gaji {selectedPeriod.label}</span>
              </div>
              <p className="mt-1 font-semibold">
                HRD belum mencatat transfer untuk periode ini. Bila gaji sudah masuk rekening,
                hubungi Admin HRD agar statusnya diperbarui.
              </p>
            </div>
          )}

          {payoutLoad === 'ready' && payoutState === 'not_applicable' && (
            <div className="rounded-2xl border border-slate-300 bg-slate-50 px-4 py-3 text-xs text-slate-700">
              <div className="font-extrabold">
                Tidak ada transfer gaji pada periode {selectedPeriod.label}
              </div>
              <p className="mt-1">
                Slip periode ini Rp 0
                {payslip.payoutStatus === 'resign_hold' || payslip.payoutStatus === 'batal_join'
                  ? ` (status ${PAYOUT_STATUS_LABELS[payslip.payoutStatus]})`
                  : ''}
                , sehingga tidak ada Take Home Pay yang ditransfer.
              </p>
            </div>
          )}

          {proofOpen && payout?.proofUrl && (
            <ImageZoomModal
              src={payout.proofUrl}
              title={`Bukti Transfer Gaji — ${selectedPeriod.label}`}
              alt={`Bukti transfer gaji ${currentUser.name} ${selectedPeriod.label}`}
              onClose={() => setProofOpen(false)}
            />
          )}

          {/* Employee Summary */}
          {(payslip.payoutStatus === 'resign_hold' || payslip.payoutStatus === 'batal_join') && (
            <div className="rounded-2xl bg-amber-50 border border-amber-300 px-4 py-3 text-xs font-semibold text-amber-900">
              Status Pencairan: <strong>{PAYOUT_STATUS_LABELS[payslip.payoutStatus]}</strong>.
              Silakan hubungi Admin HRD untuk informasi pencairan gaji.
            </div>
          )}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-2xl bg-[#F8FAFD] border border-slate-200/70 p-4 text-xs">
            <div>
              <div className="text-slate-500">Nama</div>
              <div className="font-bold text-[#0B2453] mt-0.5">{currentUser.name}</div>
            </div>
            <div>
              <div className="text-slate-500">NIK / ID</div>
              <div className="font-mono font-bold text-[#0B2453] mt-0.5">{currentUser.nik}</div>
            </div>
            <div>
              <div className="text-slate-500">Jabatan / Divisi</div>
              <div className="font-bold text-[#0B2453] mt-0.5">
                {currentUser.position} ({currentUser.division})
              </div>
            </div>
            <div>
              <div className="text-slate-500">Kehadiran &amp; Tarif</div>
              <div className="font-mono font-bold text-[#0B2453] mt-0.5 tabular-nums">
                {payslip.attendanceDays}/{payslip.workDaysTarget} hari ({formatRupiah(payslip.dailyBaseRate)}/hadir) &bull; Lembur {payslip.overtimeHours}j
              </div>
            </div>
            <div>
              <div className="text-slate-500">Gaji Pokok / Bln</div>
              <div className="font-mono font-bold text-[#0B2453] mt-0.5 tabular-nums">
                {formatRupiah(payslip.baseSalary)}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Total Tunjangan / Bln</div>
              <div className="font-mono font-bold text-emerald-700 mt-0.5 tabular-nums">
                {formatRupiah(payslip.allowanceTotal)}
              </div>
            </div>
          </div>
          {/* Earnings & Deductions */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="rounded-2xl border border-slate-200/80 p-4 space-y-2.5">
              <h2 className="text-xs font-extrabold uppercase tracking-wide text-emerald-700">
                Penerimaan (Earnings)
              </h2>
              <div className="space-y-2 text-xs sm:text-sm">
                {payslip.earnings.map((line, idx) => (
                  <div key={`${line.code}-${idx}`} className="flex justify-between gap-3">
                    <span className="text-slate-600">{line.label}</span>
                    <span className="font-mono font-bold text-slate-900 tabular-nums whitespace-nowrap">
                      {formatRupiah(line.amount)}
                    </span>
                  </div>
                ))}
                <div className="pt-2 border-t border-slate-200 flex justify-between font-extrabold text-[#0B2453]">
                  <span>Total Penerimaan</span>
                  <span className="font-mono tabular-nums">{formatRupiah(payslip.grossPay)}</span>
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200/80 p-4 space-y-2.5">
              <h2 className="text-xs font-extrabold uppercase tracking-wide text-rose-700">
                Potongan (Deductions)
              </h2>
              <div className="space-y-2 text-xs sm:text-sm">
                {payslip.deductions.length === 0 ? (
                  <p className="text-xs text-slate-500">Tidak ada potongan pada periode ini.</p>
                ) : (
                  payslip.deductions.map((line) => (
                    <div key={line.code} className="flex justify-between gap-3">
                      <span className="text-slate-600">{line.label}</span>
                      <span className="font-mono font-bold text-rose-700 tabular-nums whitespace-nowrap">
                        −{formatRupiah(line.amount)}
                      </span>
                    </div>
                  ))
                )}
                <div className="pt-2 border-t border-slate-200 flex justify-between font-extrabold text-rose-700">
                  <span>Total Potongan</span>
                  <span className="font-mono tabular-nums">
                    {formatRupiah(payslip.totalDeductions)}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Take Home Pay Banner */}
          <div className="rounded-2xl bg-gradient-to-r from-[#0B2453] to-[#163A7A] p-5 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b-4 border-[#C69214]">
            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-amber-200">
                Take Home Pay (Gaji Bersih Diterima)
              </div>
              <div className="text-[11px] text-slate-200">
                {payoutLoad === 'loading'
                  ? 'Memuat status transfer...'
                  : payoutLoad === 'error'
                    ? 'Status transfer tidak dapat dimuat'
                    : payoutState === 'paid' && payout
                      ? `Sudah ditransfer ${formatIndonesianDateFromIso(payout.paidDate)} • ${formatPayrollPayoutBank(payout)}`
                      : payoutState === 'unpaid'
                        ? 'Belum ditransfer — menunggu pencatatan HRD'
                        : 'Tidak ada transfer pada periode ini'}
              </div>
            </div>
            <div className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-[#F5D36C]">
              {formatRupiah(payslip.netPay)}
            </div>
          </div>
        </section>
      )}

      {/* TAB 2: PKO / PKWT CONTRACT */}
      {activeSubTab === 'pkwt' && (
        <section className="rounded-3xl bg-white p-5 sm:p-7 shadow-[0_6px_24px_rgba(11,36,83,0.06)] border border-slate-200/70 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
            <div>
              <h1 className="text-base sm:text-lg font-extrabold text-[#0B2453]">
                Dokumen Perjanjian Kerja ({currentUser.contractType})
              </h1>
              <p className="text-xs text-slate-500">{contractDoc.contractNumber}</p>
            </div>
            <div className="no-print flex flex-wrap items-center gap-2">
              {currentUser.role === 'hrd' && onOpenAdminContractManager && (
                <button
                  type="button"
                  onClick={onOpenAdminContractManager}
                  className="h-10 px-4 rounded-xl border border-[#C69214] bg-[#FFFBEB] hover:bg-[#FCEEC5] text-[#0B2453] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Pencil className="w-4 h-4 text-[#C69214]" />
                  <span>Edit PKO/PKWT Karyawan</span>
                </button>
              )}
              {!currentUser.contractSigned && employeeContracts[currentUser.uid] && (
                <button
                  type="button"
                  disabled={signing}
                  onClick={() => {
                    if (
                      !window.confirm(
                        'Tanda tangani perjanjian kerja secara elektronik? Tanda tangan tidak dapat dibatalkan dari aplikasi.'
                      )
                    ) {
                      return;
                    }
                    void handleSignContract();
                  }}
                  className="h-10 px-4 rounded-xl bg-gradient-to-r from-[#C69214] to-[#A6760B] text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <PenTool className="w-4 h-4" />
                  <span>{signing ? 'Menyimpan...' : 'Tanda Tangani Digital'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => window.print()}
                className="h-10 px-4 rounded-xl bg-[#0B2453] hover:bg-[#163A7A] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>Cetak Kontrak</span>
              </button>
            </div>
          </div>

          {signError && (
            <div className="no-print rounded-2xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-800">
              {signError}
            </div>
          )}

          {/* Pengingat cek TTD: hanya tampil selama kontrak belum ditandatangani. */}
          {!currentUser.contractSigned && !employeeContracts[currentUser.uid] && (
            <div className="no-print rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700">
              Tombol tanda tangan digital aktif setelah Admin HRD menetapkan isi perjanjian kerja
              Anda. Hubungi HRD bila kontrak belum bisa ditandatangani.
            </div>
          )}
          {!currentUser.contractSigned && (
            <div className="no-print grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div
                className={`rounded-2xl border px-3.5 py-2.5 text-xs ${
                  employeeContracts[currentUser.uid]
                    ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900'
                    : 'border-slate-200 bg-slate-50 text-slate-700'
                }`}
              >
                <div className="font-extrabold flex items-center gap-1.5">
                  <FileBadge2 className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {employeeContracts[currentUser.uid]
                      ? 'Sudah Diperiksa HRD'
                      : 'Belum Diperiksa HRD'}
                  </span>
                </div>
                <p className="mt-0.5 font-semibold opacity-90">
                  {employeeContracts[currentUser.uid]
                    ? 'Isi perjanjian sudah ditetapkan HRD. Cek apakah isinya sudah sesuai sebelum menandatangani.'
                    : 'Isi perjanjian masih memakai template bawaan dan belum ditetapkan HRD.'}
                </p>
              </div>
              <div className="rounded-2xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-xs text-amber-900">
                <div className="font-extrabold flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-[#C69214]" />
                  <span>Cek: Apakah Sudah Ditandatangani?</span>
                </div>
                <p className="mt-0.5 font-semibold opacity-90">
                  Dokumen ini belum bertanda tangan digital. Tekan &ldquo;Tanda Tangani
                  Digital&rdquo; setelah isinya dipastikan benar.
                </p>
              </div>
            </div>
          )}

          <div className="rounded-2xl border border-slate-200 bg-[#FAFBFD] p-5 space-y-4 text-xs sm:text-sm text-slate-700 leading-relaxed">
            <div className="text-center pb-3 border-b border-slate-200">
              <div className="text-sm sm:text-base font-extrabold text-[#0B2453]">
                {contractTypeFullLabel(currentUser.contractType)}
              </div>
              <div className="text-xs font-semibold text-[#9A6F0B]">
                PT SINAR BUNGA MAS — ONE STOP BUSINESS SERVICES
              </div>
            </div>

            <p>{contractDoc.introText}</p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 bg-white rounded-xl border border-slate-200 p-4 text-xs">
              <div>
                <span className="text-slate-500">Nama Lengkap:</span>{' '}
                <strong className="text-[#0B2453]">{currentUser.name}</strong>
              </div>
              <div>
                <span className="text-slate-500">NIK / ID Karyawan:</span>{' '}
                <strong className="font-mono text-[#0B2453]">{currentUser.nik}</strong>
              </div>
              <div>
                <span className="text-slate-500">Email Akun:</span>{' '}
                <strong className="text-[#0B2453]">{currentUser.email}</strong>
              </div>
              <div>
                <span className="text-slate-500">Jabatan / Divisi:</span>{' '}
                <strong className="text-[#0B2453]">
                  {currentUser.position} — {currentUser.division}
                </strong>
              </div>
              <div>
                <span className="text-slate-500">Shift Penempatan:</span>{' '}
                <strong className="text-[#0B2453]">
                  {shiftTemplateFor(currentUser.shiftCode, currentUser.division).label}
                </strong>
              </div>
              <div>
                <span className="text-slate-500">Masa Kontrak:</span>{' '}
                <strong className="font-mono text-[#0B2453]">
                  {currentUser.joinDate} s/d {currentUser.contractEnd}
                </strong>
              </div>
            </div>

            <ol className="list-decimal pl-5 space-y-1.5 text-xs sm:text-sm">
              {contractDoc.clauses.map((clause, index) => (
                <li key={index}>{clause}</li>
              ))}
            </ol>

            {contractDoc.notes && (
              <div className="rounded-xl border border-slate-200 bg-white p-3.5 text-xs text-slate-600">
                <strong className="text-[#0B2453]">Ketentuan Tambahan:</strong> {contractDoc.notes}
              </div>
            )}

            <div className="pt-4 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="text-xs font-bold text-[#0B2453]">Status Tanda Tangan Digital</div>
                {currentUser.contractSigned ? (
                  <div className="mt-1 inline-flex items-center gap-1.5 text-xs font-extrabold text-emerald-700">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>
                      Telah Ditandatangani secara elektronik ({currentUser.contractSignedAt || 'Tercatat'})
                    </span>
                  </div>
                ) : (
                  <div className="mt-1 text-xs font-bold text-amber-700">
                    Menunggu tanda tangan elektronik karyawan.
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>
      )}

    </div>
  );
}
