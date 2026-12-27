import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Loader2,
  PackagePlus,
  RefreshCw,
  Save,
  Settings2,
  SlidersHorizontal,
  Stamp,
  Upload,
} from 'lucide-react';
import { useHris } from '../../context/HrisContext';
import type {
  EmateraiOrder,
  EmateraiProviderInfo,
  EmateraiProviderMode,
  EmateraiSettings,
  EmateraiStamp,
  EmateraiStockBatch,
  EmateraiStockLedgerEntry,
} from '../../types/hris';
import {
  fetchHrdEmateraiOverview,
  fetchResmiProviderInfo,
  hrdAddEmateraiStock,
  hrdAdjustEmateraiStock,
  hrdUpdateEmateraiSettings,
} from '../../utils/emateraiApi';
import { formatRupiah } from '../../utils/hrisLogic';
import { buildR2ObjectKey, fetchR2ObjectBlobUrl, uploadToR2 } from '../../utils/r2Storage';

interface AdminEmateraiPanelProps {
  onShowToast?: (message: string) => void;
}

type HistoryTab = 'batches' | 'ledger' | 'orders' | 'stamps';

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

export function AdminEmateraiPanel({ onShowToast }: AdminEmateraiPanelProps) {
  const { currentUser, employees } = useHris();

  const [settings, setSettings] = useState<EmateraiSettings | null>(null);
  const [batches, setBatches] = useState<EmateraiStockBatch[]>([]);
  const [ledger, setLedger] = useState<EmateraiStockLedgerEntry[]>([]);
  const [orders, setOrders] = useState<EmateraiOrder[]>([]);
  const [stamps, setStamps] = useState<EmateraiStamp[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [historyTab, setHistoryTab] = useState<HistoryTab>('batches');
  const [providerInfo, setProviderInfo] = useState<{
    info: EmateraiProviderInfo;
    keyMode: 'test' | 'live';
  } | null>(null);
  const [checkingProvider, setCheckingProvider] = useState(false);

  // Form Tambah Stok
  const [addQty, setAddQty] = useState('10');
  const [unitCostRp, setUnitCostRp] = useState('10500');
  const [supplierName, setSupplierName] = useState('Resmi.ID');
  const [invoiceRef, setInvoiceRef] = useState('');
  const [batchNote, setBatchNote] = useState('');
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [addingStock, setAddingStock] = useState(false);

  // Form Adjust Stok
  const [adjustDelta, setAdjustDelta] = useState('');
  const [adjustNote, setAdjustNote] = useState('');
  const [adjusting, setAdjusting] = useState(false);

  // Form Settings
  const [unitPriceRp, setUnitPriceRp] = useState('14000');
  const [serviceFeeRp, setServiceFeeRp] = useState('0');
  const [lowThreshold, setLowThreshold] = useState('10');
  const [salesEnabled, setSalesEnabled] = useState(true);
  const [providerMode, setProviderMode] = useState<EmateraiProviderMode>('resmi_test');
  const [savingSettings, setSavingSettings] = useState(false);

  const employeeNameByUid = useMemo(() => {
    const map = new Map<string, string>();
    for (const emp of employees) map.set(emp.uid, emp.name);
    return map;
  }, [employees]);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await fetchHrdEmateraiOverview();
      setSettings(data.settings);
      setBatches(data.batches);
      setLedger(data.ledger);
      setOrders(data.orders);
      setStamps(data.stamps);

      setUnitPriceRp(String(data.settings.unitPriceRp));
      setServiceFeeRp(String(data.settings.serviceFeeRp));
      setLowThreshold(String(data.settings.lowStockThreshold));
      setSalesEnabled(data.settings.isSalesEnabled);
      setProviderMode(data.settings.providerMode);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Gagal memuat data e-Meterai HRD. Pastikan migrasi supabase/25-ematerai.sql sudah dijalankan.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const paidRevenueRp = useMemo(
    () =>
      orders
        .filter((o) => o.status === 'paid')
        .reduce((sum, o) => sum + o.grossAmountRp, 0),
    [orders]
  );

  const handleCheckProvider = async () => {
    setCheckingProvider(true);
    setError('');
    try {
      const res = await fetchResmiProviderInfo();
      setProviderInfo(res);
      onShowToast?.(`Koneksi Resmi.ID OK (mode ${res.keyMode}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memeriksa koneksi Resmi.ID.');
    } finally {
      setCheckingProvider(false);
    }
  };

  const handleAddStock = async (e: React.FormEvent) => {
    e.preventDefault();
    const qty = Math.floor(Number(addQty));
    const cost = Math.floor(Number(unitCostRp));
    if (!Number.isFinite(qty) || qty <= 0) {
      setError('Jumlah stok harus lebih dari 0.');
      return;
    }
    if (!Number.isFinite(cost) || cost < 0) {
      setError('Harga modal per lembar tidak valid.');
      return;
    }

    setAddingStock(true);
    setError('');
    try {
      let proofR2Key: string | undefined;
      if (proofFile && currentUser) {
        const safeName = proofFile.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
        proofR2Key = buildR2ObjectKey('ematerai', currentUser.uid, `proof_${Date.now()}_${safeName}`);
        await uploadToR2(proofFile, proofR2Key);
      }
      const batch = await hrdAddEmateraiStock({
        qty,
        unitCostRp: cost,
        supplierName: supplierName.trim() || 'Resmi.ID',
        invoiceRef: invoiceRef.trim() || undefined,
        proofR2Key,
        note: batchNote.trim() || undefined,
      });
      onShowToast?.(`Stok bertambah +${batch.qtyAdded} lembar (${batch.batchCode}).`);
      setInvoiceRef('');
      setBatchNote('');
      setProofFile(null);
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menambah stok e-Meterai.');
    } finally {
      setAddingStock(false);
    }
  };

  const handleAdjustStock = async (e: React.FormEvent) => {
    e.preventDefault();
    const delta = Math.floor(Number(adjustDelta));
    if (!Number.isFinite(delta) || delta === 0) {
      setError('Nilai penyesuaian tidak boleh 0.');
      return;
    }
    if (!adjustNote.trim()) {
      setError('Alasan penyesuaian wajib diisi.');
      return;
    }
    setAdjusting(true);
    setError('');
    try {
      await hrdAdjustEmateraiStock(delta, adjustNote.trim());
      onShowToast?.(`Penyesuaian stok ${delta > 0 ? `+${delta}` : delta} lembar berhasil.`);
      setAdjustDelta('');
      setAdjustNote('');
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyesuaikan stok.');
    } finally {
      setAdjusting(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const price = Math.floor(Number(unitPriceRp));
    const fee = Math.floor(Number(serviceFeeRp));
    const threshold = Math.floor(Number(lowThreshold));
    if (!Number.isFinite(price) || price < 10000) {
      setError('Harga jual minimal Rp 10.000 (sesuai bea meterai).');
      return;
    }
    setSavingSettings(true);
    setError('');
    try {
      await hrdUpdateEmateraiSettings({
        unitPriceRp: price,
        serviceFeeRp: Math.max(0, Number.isFinite(fee) ? fee : 0),
        lowStockThreshold: Math.max(0, Number.isFinite(threshold) ? threshold : 0),
        isSalesEnabled: salesEnabled,
        providerMode,
      });
      onShowToast?.('Pengaturan e-Meterai berhasil disimpan.');
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan e-Meterai.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleOpenR2File = async (key: string, fallbackName: string) => {
    try {
      const url = await fetchR2ObjectBlobUrl(key);
      const a = document.createElement('a');
      a.href = url;
      a.download = fallbackName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } catch {
      setError('Gagal membuka berkas dari R2.');
    }
  };

  if (loading) {
    return (
      <div className="rounded-3xl bg-white p-10 border border-slate-200/70 flex items-center justify-center gap-2 text-sm font-semibold text-slate-600">
        <Loader2 className="w-4 h-4 animate-spin text-[#0B2453]" />
        <span>Memuat panel e-Meterai HRD...</span>
      </div>
    );
  }

  if (!settings) {
    return (
      <div className="rounded-3xl bg-white p-6 border border-rose-200 space-y-3">
        <div className="flex items-center gap-2 text-sm font-extrabold text-rose-700">
          <AlertTriangle className="w-4 h-4" />
          <span>Panel e-Meterai belum siap</span>
        </div>
        <p className="text-xs text-slate-600">{error}</p>
        <button
          type="button"
          onClick={() => void loadOverview()}
          className="h-9 px-4 rounded-xl bg-[#0B2453] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Muat Ulang</span>
        </button>
      </div>
    );
  }

  const isLowStock = settings.stockAvailable <= settings.lowStockThreshold;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-xl bg-[#0B2453] text-white flex items-center justify-center">
            <Stamp className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base sm:text-lg font-extrabold text-[#0B2453]">
              Kelola Stok &amp; Penjualan e-Meterai
            </h2>
            <p className="text-xs text-slate-500">
              QRIS Midtrans + Pembubuhan Resmi.ID API &bull; Mode saat ini:{' '}
              <strong>{settings.providerMode === 'resmi_live' ? 'LIVE' : 'TEST (Simulasi)'}</strong>
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={checkingProvider}
            onClick={() => void handleCheckProvider()}
            className="h-9 px-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-[#0B2453] inline-flex items-center gap-1.5 cursor-pointer"
          >
            {checkingProvider ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
            <span>Cek API Resmi.ID</span>
          </button>
          <button
            type="button"
            onClick={() => void loadOverview()}
            className="h-9 px-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-[#0B2453] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Segarkan</span>
          </button>
        </div>
      </div>

      {settings.lastInsufficientBalanceAt && (
        <div className="rounded-2xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
          <span>
            Peringatan: API Resmi.ID membalas <strong>402 insufficient_balance</strong> pada{' '}
            {formatDateTimeId(settings.lastInsufficientBalanceAt)}. Segera isi saldo bisnis di dashboard Resmi.ID lalu catat top-up di bawah.
          </span>
        </div>
      )}

      {isLowStock && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-900 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
          <span>
            Stok e-Meterai saat ini <strong>{settings.stockAvailable} lembar</strong> (batas minimum {settings.lowStockThreshold}).
            {settings.stockAvailable === 0 ? ' Pembelian user diblokir sampai stok ditambah.' : ' Segera lakukan top-up.'}
          </span>
        </div>
      )}

      {error && (
        <div className="rounded-2xl border border-rose-300 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-800">
          {error}
        </div>
      )}

      {providerInfo && (
        <div className="rounded-2xl border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-900">
          API Resmi.ID terhubung &bull; Kunci: <strong>{providerInfo.keyMode.toUpperCase()}</strong>
          {typeof providerInfo.info.available === 'boolean' && (
            <> &bull; Tersedia: <strong>{providerInfo.info.available ? 'Ya' : 'Tidak'}</strong></>
          )}
          {typeof providerInfo.info.price_idr === 'number' && (
            <> &bull; Harga provider: <strong>{formatRupiah(providerInfo.info.price_idr)}</strong></>
          )}
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className={`rounded-2xl p-4 border ${isLowStock ? 'bg-amber-50 border-amber-300' : 'bg-[#0B2453] text-white border-[#0B2453]'}`}>
          <div className={`text-[11px] font-semibold ${isLowStock ? 'text-amber-800' : 'text-blue-200'}`}>
            Stok Tersedia Saat Ini
          </div>
          <div className={`text-2xl font-extrabold font-mono tabular-nums mt-0.5 ${isLowStock ? 'text-amber-950' : 'text-white'}`}>
            {settings.stockAvailable}
          </div>
          <div className={`text-[11px] mt-0.5 ${isLowStock ? 'text-amber-800' : 'text-blue-100'}`}>
            lembar siap dijual
          </div>
        </div>
        <div className="rounded-2xl bg-white border border-slate-200/80 p-4">
          <div className="text-[11px] font-semibold text-slate-500">Direservasi (Pending QRIS)</div>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-[#0B2453] mt-0.5">
            {settings.stockReserved}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">menunggu bayar user</div>
        </div>
        <div className="rounded-2xl bg-white border border-slate-200/80 p-4">
          <div className="text-[11px] font-semibold text-slate-500">Total Terjual</div>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-[#0B2453] mt-0.5">
            {settings.totalSold}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">lembar lunas</div>
        </div>
        <div className="rounded-2xl bg-white border border-slate-200/80 p-4">
          <div className="text-[11px] font-semibold text-slate-500">Omzet QRIS Lunas</div>
          <div className="text-xl font-extrabold font-mono tabular-nums text-emerald-700 mt-0.5">
            {formatRupiah(paidRevenueRp)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">dari {orders.filter((o) => o.status === 'paid').length} transaksi</div>
        </div>
      </div>

      {/* Form Tambah Stok + Pengaturan */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <form
          onSubmit={(e) => void handleAddStock(e)}
          className="rounded-3xl bg-white p-5 border border-slate-200/70 space-y-3"
        >
          <div className="flex items-center gap-2 text-sm font-extrabold text-[#0B2453]">
            <PackagePlus className="w-4 h-4" />
            <span>Catat Pembelian / Top-up Stok HRD</span>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Jumlah Lembar</label>
              <input
                type="number"
                min={1}
                value={addQty}
                onChange={(e) => setAddQty(e.target.value)}
                className="w-full h-10 rounded-xl border border-slate-300 px-3 text-xs font-bold font-mono text-[#0B2453]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Modal / Lembar (Rp)</label>
              <input
                type="number"
                min={0}
                value={unitCostRp}
                onChange={(e) => setUnitCostRp(e.target.value)}
                className="w-full h-10 rounded-xl border border-slate-300 px-3 text-xs font-bold font-mono text-[#0B2453]"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Supplier / Provider</label>
              <input
                type="text"
                value={supplierName}
                onChange={(e) => setSupplierName(e.target.value)}
                className="w-full h-10 rounded-xl border border-slate-300 px-3 text-xs font-semibold text-[#0B2453]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">No. Faktur / Ref Transfer</label>
              <input
                type="text"
                value={invoiceRef}
                onChange={(e) => setInvoiceRef(e.target.value)}
                placeholder="Mis. INV-RESMI-001"
                className="w-full h-10 rounded-xl border border-slate-300 px-3 text-xs font-semibold text-[#0B2453]"
              />
            </div>
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">Catatan</label>
            <input
              type="text"
              value={batchNote}
              onChange={(e) => setBatchNote(e.target.value)}
              placeholder="Mis. Top-up saldo bisnis Resmi.ID bulan Des"
              className="w-full h-10 rounded-xl border border-slate-300 px-3 text-xs font-semibold text-[#0B2453]"
            />
          </div>
          <label className="flex items-center gap-2 h-10 px-3 rounded-xl border border-dashed border-slate-300 hover:border-[#0B2453] text-xs font-semibold text-slate-600 cursor-pointer">
            <Upload className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{proofFile ? proofFile.name : 'Unggah bukti bayar / faktur (opsional)'}</span>
            <input
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,.webp"
              className="hidden"
              onChange={(e) => setProofFile(e.target.files?.[0] ?? null)}
            />
          </label>
          <button
            type="submit"
            disabled={addingStock}
            className="w-full h-10 rounded-xl bg-[#0B2453] hover:bg-[#133370] disabled:opacity-50 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            {addingStock ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <PackagePlus className="w-3.5 h-3.5" />}
            <span>Tambah Stok</span>
          </button>
        </form>

        <div className="space-y-5">
          {/* Pengaturan */}
          <form
            onSubmit={(e) => void handleSaveSettings(e)}
            className="rounded-3xl bg-white p-5 border border-slate-200/70 space-y-3"
          >
            <div className="flex items-center gap-2 text-sm font-extrabold text-[#0B2453]">
              <Settings2 className="w-4 h-4" />
              <span>Pengaturan Harga &amp; Penjualan</span>
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Harga Jual (Rp)</label>
                <input
                  type="number"
                  min={10000}
                  value={unitPriceRp}
                  onChange={(e) => setUnitPriceRp(e.target.value)}
                  className="w-full h-9 rounded-xl border border-slate-300 px-2.5 text-xs font-bold font-mono text-[#0B2453]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Fee Layanan (Rp)</label>
                <input
                  type="number"
                  min={0}
                  value={serviceFeeRp}
                  onChange={(e) => setServiceFeeRp(e.target.value)}
                  className="w-full h-9 rounded-xl border border-slate-300 px-2.5 text-xs font-bold font-mono text-[#0B2453]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Batas Menipis</label>
                <input
                  type="number"
                  min={0}
                  value={lowThreshold}
                  onChange={(e) => setLowThreshold(e.target.value)}
                  className="w-full h-9 rounded-xl border border-slate-300 px-2.5 text-xs font-bold font-mono text-[#0B2453]"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <label className="inline-flex items-center gap-2 text-xs font-bold text-[#0B2453] cursor-pointer">
                <input
                  type="checkbox"
                  checked={salesEnabled}
                  onChange={(e) => setSalesEnabled(e.target.checked)}
                  className="w-4 h-4 accent-[#0B2453]"
                />
                <span>Buka Penjualan QRIS</span>
              </label>
              <select
                value={providerMode}
                onChange={(e) =>
                  setProviderMode(e.target.value === 'resmi_live' ? 'resmi_live' : 'resmi_test')
                }
                className="h-9 rounded-xl border border-slate-300 px-2.5 text-xs font-bold text-[#0B2453] bg-white"
              >
                <option value="resmi_test">Mode Uji (dk_test_)</option>
                <option value="resmi_live">Mode Live (dk_live_)</option>
              </select>
            </div>
            <button
              type="submit"
              disabled={savingSettings}
              className="w-full h-9 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              {savingSettings ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              <span>Simpan Pengaturan</span>
            </button>
          </form>

          {/* Adjust Stok */}
          <form
            onSubmit={(e) => void handleAdjustStock(e)}
            className="rounded-3xl bg-white p-5 border border-slate-200/70 space-y-2.5"
          >
            <div className="flex items-center gap-2 text-sm font-extrabold text-[#0B2453]">
              <SlidersHorizontal className="w-4 h-4" />
              <span>Penyesuaian Stok Manual</span>
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              <input
                type="number"
                value={adjustDelta}
                onChange={(e) => setAdjustDelta(e.target.value)}
                placeholder="+5 atau -2"
                className="h-9 rounded-xl border border-slate-300 px-2.5 text-xs font-bold font-mono text-[#0B2453]"
              />
              <input
                type="text"
                value={adjustNote}
                onChange={(e) => setAdjustNote(e.target.value)}
                placeholder="Alasan penyesuaian (wajib)"
                className="col-span-2 h-9 rounded-xl border border-slate-300 px-2.5 text-xs font-semibold text-[#0B2453]"
              />
            </div>
            <button
              type="submit"
              disabled={adjusting}
              className="h-9 px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-[#0B2453] inline-flex items-center gap-1.5 cursor-pointer"
            >
              {adjusting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Terapkan Penyesuaian</span>
            </button>
          </form>
        </div>
      </div>

      {/* Tab Riwayat */}
      <section className="rounded-3xl bg-white p-5 border border-slate-200/70 space-y-3">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: 'batches', label: `Batch Stok (${batches.length})` },
              { id: 'ledger', label: `Mutasi Ledger (${ledger.length})` },
              { id: 'orders', label: `Transaksi QRIS (${orders.length})` },
              { id: 'stamps', label: `Pembubuhan (${stamps.length})` },
            ] as Array<{ id: HistoryTab; label: string }>
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setHistoryTab(t.id)}
              className={`h-9 px-3 rounded-xl text-xs font-bold cursor-pointer ${
                historyTab === t.id
                  ? 'bg-[#0B2453] text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="overflow-x-auto">
          {historyTab === 'batches' && (
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-3 font-bold">Kode Batch</th>
                  <th className="py-2 pr-3 font-bold">Tanggal</th>
                  <th className="py-2 pr-3 font-bold">Qty</th>
                  <th className="py-2 pr-3 font-bold">Modal Total</th>
                  <th className="py-2 pr-3 font-bold">Supplier / Ref</th>
                  <th className="py-2 font-bold text-right">Bukti</th>
                </tr>
              </thead>
              <tbody>
                {batches.map((b) => (
                  <tr key={b.id} className="border-b border-slate-100 last:border-0">
                    <td className="py-2 pr-3 font-mono font-bold text-[#0B2453] whitespace-nowrap">{b.batchCode}</td>
                    <td className="py-2 pr-3 text-slate-600 whitespace-nowrap">{formatDateTimeId(b.createdAt)}</td>
                    <td className="py-2 pr-3 font-mono font-bold text-emerald-700">+{b.qtyAdded}</td>
                    <td className="py-2 pr-3 font-mono font-bold tabular-nums whitespace-nowrap">{formatRupiah(b.totalCostRp)}</td>
                    <td className="py-2 pr-3 text-slate-700">
                      {b.supplierName}
                      {b.invoiceRef ? ` • ${b.invoiceRef}` : ''}
                    </td>
                    <td className="py-2 text-right">
                      {b.proofR2Key && (
                        <button
                          type="button"
                          onClick={() => void handleOpenR2File(b.proofR2Key ?? '', `${b.batchCode}.pdf`)}
                          className="h-7 px-2 rounded-lg border border-slate-300 text-[11px] font-bold text-[#0B2453] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Download className="w-3 h-3" />
                          <span>Bukti</span>
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {batches.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-6 text-center text-slate-500">Belum ada batch top-up stok.</td>
                  </tr>
                )}
              </tbody>
            </table>
          )}

          {historyTab === 'ledger' && (
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-3 font-bold">Waktu</th>
                  <th className="py-2 pr-3 font-bold">Arah</th>
                  <th className="py-2 pr-3 font-bold">Qty</th>
                  <th className="py-2 pr-3 font-bold">Tersedia</th>
                  <th className="py-2 pr-3 font-bold">Reservasi</th>
                  <th className="py-2 font-bold">Catatan</th>
                </tr>
              </thead>
              <tbody>
                {ledger.map((l) => (
                  <tr key={l.id} className="border-b border-slate-100 last:border-0">
                    <td className="py-2 pr-3 text-slate-600 whitespace-nowrap">{formatDateTimeId(l.createdAt)}</td>
                    <td className="py-2 pr-3 font-mono font-bold text-[#0B2453]">{l.direction}</td>
                    <td className={`py-2 pr-3 font-mono font-bold ${l.qty > 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                      {l.qty > 0 ? `+${l.qty}` : l.qty}
                    </td>
                    <td className="py-2 pr-3 font-mono">{l.availableAfter}</td>
                    <td className="py-2 pr-3 font-mono">{l.reservedAfter}</td>
                    <td className="py-2 text-slate-700">{l.note || '-'}</td>
                  </tr>
                ))}
                {ledger.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-6 text-center text-slate-500">Belum ada mutasi stok.</td>
                  </tr>
                )}
              </tbody>
            </table>
          )}

          {historyTab === 'orders' && (
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-3 font-bold">Order</th>
                  <th className="py-2 pr-3 font-bold">Pembeli</th>
                  <th className="py-2 pr-3 font-bold">Qty</th>
                  <th className="py-2 pr-3 font-bold">Total</th>
                  <th className="py-2 pr-3 font-bold">Status</th>
                  <th className="py-2 font-bold">Waktu</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((o) => (
                  <tr key={o.id} className="border-b border-slate-100 last:border-0">
                    <td className="py-2 pr-3 font-mono font-bold text-[#0B2453] whitespace-nowrap">{o.orderCode}</td>
                    <td className="py-2 pr-3 text-slate-700">{employeeNameByUid.get(o.buyerUid) ?? o.buyerUid}</td>
                    <td className="py-2 pr-3 font-mono font-bold">{o.qty}</td>
                    <td className="py-2 pr-3 font-mono font-bold tabular-nums whitespace-nowrap">{formatRupiah(o.grossAmountRp)}</td>
                    <td className="py-2 pr-3 font-bold uppercase text-[11px]">{o.status}</td>
                    <td className="py-2 text-slate-600 whitespace-nowrap">{formatDateTimeId(o.createdAt)}</td>
                  </tr>
                ))}
                {orders.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-6 text-center text-slate-500">Belum ada transaksi QRIS.</td>
                  </tr>
                )}
              </tbody>
            </table>
          )}

          {historyTab === 'stamps' && (
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-3 font-bold">Dokumen</th>
                  <th className="py-2 pr-3 font-bold">User</th>
                  <th className="py-2 pr-3 font-bold">Mode</th>
                  <th className="py-2 pr-3 font-bold">Serial</th>
                  <th className="py-2 pr-3 font-bold">Status</th>
                  <th className="py-2 font-bold text-right">PDF</th>
                </tr>
              </thead>
              <tbody>
                {stamps.map((s) => (
                  <tr key={s.id} className="border-b border-slate-100 last:border-0">
                    <td className="py-2 pr-3 font-bold text-[#0B2453]">{s.docTitle}</td>
                    <td className="py-2 pr-3 text-slate-700">{employeeNameByUid.get(s.ownerUid) ?? s.ownerUid}</td>
                    <td className="py-2 pr-3 font-bold uppercase text-[11px]">{s.mode === 'live' ? 'LIVE' : 'SIMULASI'}</td>
                    <td className="py-2 pr-3 font-mono text-[11px]">{s.serialNumber || '-'}</td>
                    <td className="py-2 pr-3 font-bold uppercase text-[11px]">{s.status}</td>
                    <td className="py-2 text-right">
                      {s.stampedR2Key && (
                        <button
                          type="button"
                          onClick={() => void handleOpenR2File(s.stampedR2Key ?? '', `${s.docTitle}_emeterai.pdf`)}
                          className="h-7 px-2 rounded-lg border border-slate-300 text-[11px] font-bold text-[#0B2453] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Download className="w-3 h-3" />
                          <span>Unduh</span>
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {stamps.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-6 text-center text-slate-500">Belum ada riwayat pembubuhan.</td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  );
}
