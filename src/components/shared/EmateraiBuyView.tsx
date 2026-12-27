'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock3,
  Copy,
  Loader2,
  QrCode,
  RefreshCw,
  ShoppingCart,
  X,
} from 'lucide-react';
import type { EmateraiOrder, EmateraiOrderStatus, EmateraiSettings } from '@/types/hris';
import {
  checkEmateraiOrderStatus,
  createEmateraiQrisOrder,
  fetchEmateraiSettings,
  fetchMyEmateraiBalance,
  fetchMyEmateraiOrders,
} from '@/utils/emateraiApi';
import { formatRupiah } from '@/utils/hrisLogic';

interface EmateraiBuyViewProps {
  uid: string;
  onGoToStamp: () => void;
  onBalanceChange?: (balance: number) => void;
}

const QTY_PRESETS = [1, 2, 5, 10] as const;

const ORDER_STATUS_META: Record<EmateraiOrderStatus, { label: string; cls: string }> = {
  pending: { label: 'Menunggu QRIS', cls: 'bg-amber-50 text-amber-800 border-amber-300' },
  paid: { label: 'Lunas', cls: 'bg-emerald-50 text-emerald-800 border-emerald-300' },
  expired: { label: 'Kedaluwarsa', cls: 'bg-slate-100 text-slate-600 border-slate-300' },
  failed: { label: 'Gagal', cls: 'bg-rose-50 text-rose-700 border-rose-300' },
  refunded: { label: 'Refund', cls: 'bg-sky-50 text-sky-800 border-sky-300' },
  challenge: { label: 'Verifikasi', cls: 'bg-amber-50 text-amber-900 border-amber-400' },
};

function formatDateTimeId(iso: string | null): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatCountdown(expiresAt: string | null, nowMs: number): string {
  if (!expiresAt) return '-';
  const diff = Math.max(0, Math.floor((new Date(expiresAt).getTime() - nowMs) / 1000));
  if (diff <= 0) return 'Kedaluwarsa';
  const mins = Math.floor(diff / 60);
  const secs = diff % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function EmateraiBuyView({ uid, onGoToStamp, onBalanceChange }: EmateraiBuyViewProps) {
  const [settings, setSettings] = useState<EmateraiSettings | null>(null);
  const [balance, setBalance] = useState<number>(0);
  const [orders, setOrders] = useState<EmateraiOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [qty, setQty] = useState<number>(1);
  const [creating, setCreating] = useState(false);
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');

  const [activeOrder, setActiveOrder] = useState<EmateraiOrder | null>(null);
  const [checkingCode, setCheckingCode] = useState<string | null>(null);
  const [copiedQr, setCopiedQr] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const loadData = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const [s, b, o] = await Promise.all([
        fetchEmateraiSettings(),
        fetchMyEmateraiBalance(uid),
        fetchMyEmateraiOrders(uid),
      ]);
      setSettings(s);
      setBalance(b);
      onBalanceChange?.(b);
      setOrders(o);
      setActiveOrder((prev) => {
        if (!prev) return null;
        return o.find((item) => item.orderCode === prev.orderCode) ?? prev;
      });
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Gagal memuat data e-Meterai. Pastikan migrasi SQL sudah diterapkan.'
      );
    } finally {
      setLoading(false);
    }
  }, [uid, onBalanceChange]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Ticker countdown QRIS tiap 1 detik selama ada order pending terbuka.
  useEffect(() => {
    if (!activeOrder || activeOrder.status !== 'pending') return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [activeOrder]);

  const handleCheckStatus = useCallback(
    async (orderCode: string, silent = false) => {
      if (!silent) {
        setCheckingCode(orderCode);
        setActionError('');
      }
      try {
        const updated = await checkEmateraiOrderStatus(orderCode);
        setOrders((prev) => prev.map((item) => (item.orderCode === updated.orderCode ? updated : item)));
        setActiveOrder((prev) => (prev?.orderCode === updated.orderCode ? updated : prev));
        if (updated.status === 'paid') {
          setNotice(`Pembayaran ${updated.orderCode} lunas. Saldo e-Meterai Anda bertambah ${updated.qty} lembar.`);
          const [nextBalance, nextSettings] = await Promise.all([
            fetchMyEmateraiBalance(uid),
            fetchEmateraiSettings(),
          ]);
          setBalance(nextBalance);
          onBalanceChange?.(nextBalance);
          setSettings(nextSettings);
        } else if (updated.status === 'expired' || updated.status === 'failed') {
          const nextSettings = await fetchEmateraiSettings();
          setSettings(nextSettings);
        }
      } catch (err) {
        if (!silent) {
          setActionError(err instanceof Error ? err.message : 'Gagal memeriksa status pembayaran.');
        }
      } finally {
        if (!silent) setCheckingCode(null);
      }
    },
    [uid, onBalanceChange]
  );

  // Auto-poll tiap 6 detik saat QRIS aktif masih pending.
  useEffect(() => {
    if (!activeOrder || activeOrder.status !== 'pending') return;
    const timer = window.setInterval(() => {
      void handleCheckStatus(activeOrder.orderCode, true);
    }, 6000);
    return () => window.clearInterval(timer);
  }, [activeOrder, handleCheckStatus]);

  const maxBuyable = useMemo(() => {
    if (!settings) return 1;
    return Math.max(0, Math.min(100, settings.stockAvailable));
  }, [settings]);

  const totalRp = useMemo(() => {
    if (!settings) return 0;
    return qty * settings.unitPriceRp + settings.serviceFeeRp;
  }, [settings, qty]);

  const handleBuy = async () => {
    if (!settings || creating) return;
    setActionError('');
    setNotice('');
    if (!settings.isSalesEnabled) {
      setActionError('Penjualan e-Meterai sedang ditutup sementara oleh HRD.');
      return;
    }
    if (qty < 1 || qty > settings.stockAvailable) {
      setActionError(`Jumlah harus antara 1 dan ${settings.stockAvailable} lembar.`);
      return;
    }
    setCreating(true);
    try {
      const order = await createEmateraiQrisOrder(qty);
      setActiveOrder(order);
      setOrders((prev) => [order, ...prev.filter((item) => item.orderCode !== order.orderCode)]);
      const nextSettings = await fetchEmateraiSettings();
      setSettings(nextSettings);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Gagal membuat pembayaran QRIS.');
    } finally {
      setCreating(false);
    }
  };

  const handleCopyQris = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedQr(true);
      window.setTimeout(() => setCopiedQr(false), 1800);
    } catch {
      setActionError('Gagal menyalin kode QRIS.');
    }
  };

  if (loading) {
    return (
      <div className="rounded-3xl bg-white p-10 border border-slate-200/70 flex items-center justify-center gap-2 text-sm font-semibold text-slate-600">
        <Loader2 className="w-4 h-4 animate-spin text-[#0B2453]" />
        <span>Memuat data e-Meterai...</span>
      </div>
    );
  }

  if (loadError || !settings) {
    return (
      <div className="rounded-3xl bg-white p-6 border border-rose-200 space-y-3">
        <div className="flex items-center gap-2 text-rose-700 font-extrabold text-sm">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>Data e-Meterai belum tersedia</span>
        </div>
        <p className="text-xs text-slate-600">{loadError || 'Pengaturan e-Meterai belum ditemukan.'}</p>
        <button
          type="button"
          onClick={() => void loadData()}
          className="h-9 px-4 rounded-xl bg-[#0B2453] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Coba Lagi</span>
        </button>
      </div>
    );
  }

  const isOutOfStock = settings.stockAvailable <= 0;
  const isLowStock = !isOutOfStock && settings.stockAvailable <= settings.lowStockThreshold;
  const canBuy = settings.isSalesEnabled && !isOutOfStock && !creating;

  return (
    <div className="space-y-5">
      {/* Ringkasan Saldo & Stok */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-2xl bg-[#0B2453] text-white p-4 flex items-center justify-between">
          <div>
            <div className="text-[11px] font-semibold text-blue-200">Saldo e-Meterai Saya</div>
            <div className="text-2xl font-extrabold font-mono tabular-nums mt-0.5">{balance}</div>
            <div className="text-[11px] text-blue-100 mt-0.5">siap dibubuhkan</div>
          </div>
          <button
            type="button"
            onClick={onGoToStamp}
            className="h-9 px-3 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
          >
            <span>Bubuhkan</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="rounded-2xl bg-[#F8FAFD] border border-slate-200/80 p-4">
          <div className="text-[11px] font-semibold text-slate-500">Harga Satuan</div>
          <div className="text-xl font-extrabold font-mono tabular-nums text-[#0B2453] mt-0.5">
            {formatRupiah(settings.unitPriceRp)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {settings.serviceFeeRp > 0
              ? `+ biaya layanan ${formatRupiah(settings.serviceFeeRp)}/order`
              : 'Termasuk bea meterai Rp 10.000'}
          </div>
        </div>

        <div className="rounded-2xl bg-[#F8FAFD] border border-slate-200/80 p-4">
          <div className="text-[11px] font-semibold text-slate-500">Ketersediaan Stok</div>
          <div className="flex items-center gap-2 mt-1">
            <span
              className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold border ${
                !settings.isSalesEnabled
                  ? 'bg-slate-100 text-slate-700 border-slate-300'
                  : isOutOfStock
                    ? 'bg-rose-50 text-rose-700 border-rose-300'
                    : isLowStock
                      ? 'bg-amber-50 text-amber-800 border-amber-300'
                      : 'bg-emerald-50 text-emerald-800 border-emerald-300'
              }`}
            >
              {!settings.isSalesEnabled
                ? 'Ditutup'
                : isOutOfStock
                  ? 'Habis'
                  : isLowStock
                    ? 'Menipis'
                    : 'Tersedia'}
            </span>
            <span className="font-mono font-extrabold text-sm text-[#0B2453] tabular-nums">
              {settings.stockAvailable} lbr
            </span>
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            Pembayaran khusus QRIS &bull; {settings.providerMode === 'resmi_live' ? 'Mode Live' : 'Mode Uji'}
          </div>
        </div>
      </div>

      {settings.providerMode === 'resmi_test' && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs font-semibold text-amber-900 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
          <span>
            Sistem masih berjalan di <strong>Mode Uji (Sandbox)</strong>. Hasil pembubuhan bertanda SIMULASI · TIDAK SAH.
          </span>
        </div>
      )}

      {notice && (
        <div className="rounded-2xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-900 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
            <span>{notice}</span>
          </div>
          <button type="button" onClick={() => setNotice('')} className="p-0.5 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {actionError && (
        <div className="rounded-2xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
            <span>{actionError}</span>
          </div>
          <button type="button" onClick={() => setActionError('')} className="p-0.5 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Form Beli + Panel QRIS Aktif */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className="rounded-3xl bg-white p-5 sm:p-6 shadow-[0_6px_24px_rgba(11,36,83,0.06)] border border-slate-200/70 space-y-4">
          <div className="flex items-center gap-2">
            <ShoppingCart className="w-5 h-5 text-[#0B2453]" />
            <h2 className="text-base font-extrabold text-[#0B2453]">Beli e-Meterai (QRIS)</h2>
          </div>

          <div className="space-y-2">
            <label className="text-xs font-bold text-slate-700">Jumlah Lembar</label>
            <div className="grid grid-cols-4 gap-2">
              {QTY_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setQty(preset)}
                  className={`h-10 rounded-xl text-xs font-extrabold border transition-colors cursor-pointer ${
                    qty === preset
                      ? 'bg-[#0B2453] text-white border-[#0B2453]'
                      : 'bg-white text-[#0B2453] border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  {preset} lbr
                </button>
              ))}
            </div>
            <input
              type="number"
              min={1}
              max={Math.max(1, maxBuyable)}
              value={qty}
              onChange={(e) => {
                const raw = Math.floor(Number(e.target.value));
                setQty(Number.isFinite(raw) ? Math.max(1, Math.min(100, raw)) : 1);
              }}
              className="w-full h-11 rounded-xl border border-slate-300 px-3 text-sm font-bold text-[#0B2453] font-mono tabular-nums"
              aria-label="Jumlah lembar custom"
            />
          </div>

          <div className="rounded-2xl bg-[#F8FAFD] border border-slate-200/80 p-4 space-y-2 text-xs">
            <div className="flex justify-between">
              <span className="text-slate-600">
                {qty} × {formatRupiah(settings.unitPriceRp)}
              </span>
              <span className="font-mono font-bold text-[#0B2453] tabular-nums">
                {formatRupiah(qty * settings.unitPriceRp)}
              </span>
            </div>
            {settings.serviceFeeRp > 0 && (
              <div className="flex justify-between">
                <span className="text-slate-600">Biaya layanan</span>
                <span className="font-mono font-bold text-[#0B2453] tabular-nums">
                  {formatRupiah(settings.serviceFeeRp)}
                </span>
              </div>
            )}
            <div className="pt-2 border-t border-slate-200 flex justify-between text-sm">
              <span className="font-extrabold text-[#0B2453]">Total Bayar (QRIS)</span>
              <span className="font-mono font-extrabold text-[#0B2453] tabular-nums">
                {formatRupiah(totalRp)}
              </span>
            </div>
          </div>

          <button
            type="button"
            disabled={!canBuy || qty > settings.stockAvailable}
            onClick={() => void handleBuy()}
            className="w-full h-12 rounded-xl bg-[#0B2453] hover:bg-[#133370] disabled:opacity-50 text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            {creating ? <Loader2 className="w-4 h-4 animate-spin" /> : <QrCode className="w-4 h-4" />}
            <span>
              {!settings.isSalesEnabled
                ? 'Penjualan Ditutup'
                : isOutOfStock
                  ? 'Stok Habis'
                  : creating
                    ? 'Membuat Kode QRIS...'
                    : `Bayar ${formatRupiah(totalRp)} dengan QRIS`}
            </span>
          </button>
          <p className="text-[11px] text-slate-500">
            Mendukung semua e-wallet &amp; m-banking berlogo QRIS. Saldo e-Meterai otomatis masuk setelah pembayaran terkonfirmasi.
          </p>
        </section>

        {/* Panel QRIS Aktif */}
        <section className="rounded-3xl bg-white p-5 sm:p-6 shadow-[0_6px_24px_rgba(11,36,83,0.06)] border border-slate-200/70 flex flex-col justify-between gap-4">
          {!activeOrder ? (
            <div className="h-full min-h-[260px] flex flex-col items-center justify-center text-center gap-2 text-slate-500">
              <QrCode className="w-12 h-12 text-slate-300" />
              <div className="text-sm font-bold text-slate-700">Belum ada QRIS aktif</div>
              <p className="text-xs max-w-xs">
                Pilih jumlah lembar lalu tekan <strong>Bayar dengan QRIS</strong>, atau buka kembali transaksi berstatus Menunggu QRIS di riwayat bawah.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-[11px] font-mono text-slate-500">{activeOrder.orderCode}</div>
                  <div className="text-base font-extrabold text-[#0B2453]">
                    {activeOrder.qty} e-Meterai &bull; {formatRupiah(activeOrder.grossAmountRp)}
                  </div>
                </div>
                <span
                  className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${ORDER_STATUS_META[activeOrder.status].cls}`}
                >
                  {ORDER_STATUS_META[activeOrder.status].label}
                </span>
              </div>

              {activeOrder.status === 'pending' && (
                <>
                  <div className="flex flex-col items-center gap-3 rounded-2xl bg-[#F8FAFD] border border-slate-200 p-4">
                    {activeOrder.qrisUrl && activeOrder.qrisUrl.includes('/snap/') ? (
                      <div className="w-full flex flex-col items-center gap-3 py-3 text-center">
                        <QrCode className="w-14 h-14 text-[#0B2453]" />
                        <p className="text-xs text-slate-600 max-w-xs">
                          Kode QRIS tersedia di halaman pembayaran resmi Midtrans (khusus QRIS).
                        </p>
                        <a
                          href={activeOrder.qrisUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="h-10 px-5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5"
                        >
                          <QrCode className="w-4 h-4" />
                          <span>Buka Halaman QRIS Midtrans</span>
                        </a>
                        <p className="text-[11px] text-slate-500">
                          Setelah selesai bayar, kembali ke sini lalu tunggu otomatis atau klik <strong>Cek Pembayaran</strong>.
                        </p>
                      </div>
                    ) : activeOrder.qrisUrl ? (
                      <img
                        src={activeOrder.qrisUrl}
                        alt={`Kode QRIS ${activeOrder.orderCode}`}
                        className="w-56 h-56 object-contain rounded-xl bg-white p-2 border border-slate-200"
                      />
                    ) : (
                      <div className="w-56 h-56 rounded-xl bg-white border border-dashed border-slate-300 flex items-center justify-center text-xs text-slate-500 p-4 text-center">
                        Gambar QR tidak tersedia. Gunakan kode QRIS string di bawah.
                      </div>
                    )}
                    <div className="flex items-center gap-1.5 text-xs font-bold text-amber-800">
                      <Clock3 className="w-3.5 h-3.5" />
                      <span>Batas bayar: {formatCountdown(activeOrder.expiresAt, nowMs)}</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={checkingCode === activeOrder.orderCode}
                      onClick={() => void handleCheckStatus(activeOrder.orderCode)}
                      className="flex-1 h-10 rounded-xl bg-[#0B2453] hover:bg-[#133370] disabled:opacity-60 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      {checkingCode === activeOrder.orderCode ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="w-3.5 h-3.5" />
                      )}
                      <span>Cek Pembayaran</span>
                    </button>
                    {activeOrder.qrisString && (
                      <button
                        type="button"
                        onClick={() => void handleCopyQris(activeOrder.qrisString ?? '')}
                        className="h-10 px-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-[#0B2453] inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        <span>{copiedQr ? 'Tersalin' : 'Salin QRIS'}</span>
                      </button>
                    )}
                  </div>
                </>
              )}

              {activeOrder.status === 'paid' && (
                <div className="rounded-2xl bg-emerald-50 border border-emerald-300 p-4 text-center space-y-2">
                  <CheckCircle2 className="w-10 h-10 text-emerald-600 mx-auto" />
                  <div className="text-sm font-extrabold text-emerald-900">Pembayaran Berhasil</div>
                  <p className="text-xs text-emerald-800">
                    {activeOrder.qty} e-Meterai sudah ditambahkan ke saldo Anda ({formatDateTimeId(activeOrder.paidAt)}).
                  </p>
                  <button
                    type="button"
                    onClick={onGoToStamp}
                    className="h-9 px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <span>Lanjut ke Pembubuhan</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {(activeOrder.status === 'expired' || activeOrder.status === 'failed') && (
                <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4 text-xs text-slate-600">
                  Transaksi ini sudah berakhir ({ORDER_STATUS_META[activeOrder.status].label}). Stok telah dikembalikan. Buat order baru bila ingin membeli lagi.
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      {/* Riwayat Pembelian */}
      <section className="rounded-3xl bg-white p-5 sm:p-6 shadow-[0_6px_24px_rgba(11,36,83,0.06)] border border-slate-200/70 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-extrabold text-[#0B2453]">Riwayat Pembelian</h3>
          <button
            type="button"
            onClick={() => void loadData()}
            className="h-8 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-[11px] font-bold text-[#0B2453] inline-flex items-center gap-1 cursor-pointer"
          >
            <RefreshCw className="w-3 h-3" />
            <span>Segarkan</span>
          </button>
        </div>

        {orders.length === 0 ? (
          <div className="text-xs text-slate-500 py-6 text-center">Belum ada transaksi pembelian e-Meterai.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-3 font-bold">Order</th>
                  <th className="py-2 pr-3 font-bold">Tanggal</th>
                  <th className="py-2 pr-3 font-bold">Qty</th>
                  <th className="py-2 pr-3 font-bold">Total</th>
                  <th className="py-2 pr-3 font-bold">Status</th>
                  <th className="py-2 font-bold text-right">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((ord) => {
                  const meta = ORDER_STATUS_META[ord.status];
                  return (
                    <tr key={ord.id} className="border-b border-slate-100 last:border-0">
                      <td className="py-2.5 pr-3 font-mono font-bold text-[#0B2453] whitespace-nowrap">
                        {ord.orderCode}
                      </td>
                      <td className="py-2.5 pr-3 text-slate-600 whitespace-nowrap">
                        {formatDateTimeId(ord.createdAt)}
                      </td>
                      <td className="py-2.5 pr-3 font-mono font-bold tabular-nums">{ord.qty}</td>
                      <td className="py-2.5 pr-3 font-mono font-bold tabular-nums whitespace-nowrap">
                        {formatRupiah(ord.grossAmountRp)}
                      </td>
                      <td className="py-2.5 pr-3">
                        <span className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-bold border whitespace-nowrap ${meta.cls}`}>
                          {meta.label}
                        </span>
                      </td>
                      <td className="py-2.5 text-right whitespace-nowrap">
                        {ord.status === 'pending' && (
                          <button
                            type="button"
                            onClick={() => setActiveOrder(ord)}
                            className="h-7 px-2.5 rounded-lg bg-[#0B2453] text-white text-[11px] font-bold cursor-pointer"
                          >
                            Buka QR
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
