import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  FileCheck2,
  Loader2,
  MousePointerClick,
  RefreshCw,
  ShoppingCart,
  Stamp,
  Upload,
  X,
} from 'lucide-react';
import type {
  EmateraiCorner,
  EmateraiDocumentType,
  EmateraiSettings,
  EmateraiStamp,
  EmateraiStampStatus,
} from '../types/hris';
import {
  DEFAULT_EMATERAI_DOCUMENT_TYPES,
  EMATERAI_MAX_PDF_BYTES,
  checkEmateraiStampStatus,
  fetchEmateraiDocumentTypes,
  fetchEmateraiSettings,
  fetchMyEmateraiBalance,
  fetchMyEmateraiStamps,
  submitEmateraiStamp,
} from '../utils/emateraiApi';
import { buildR2ObjectKey, fetchR2ObjectBlobUrl, uploadToR2 } from '../utils/r2Storage';

interface EmateraiStampViewProps {
  uid: string;
  onGoToBuy: () => void;
  onBalanceChange?: (balance: number) => void;
}

const STAMP_WIDTH_RATIO = 0.22; // Sesuai spesifikasi Resmi.ID: 22% lebar halaman
const STAMP_HEIGHT_RATIO = 0.08; // Sesuai spesifikasi Resmi.ID: 8% tinggi halaman

const CORNER_OPTIONS: Array<{ id: EmateraiCorner; label: string }> = [
  { id: 'bottom_right', label: 'Kanan Bawah' },
  { id: 'bottom_left', label: 'Kiri Bawah' },
  { id: 'top_right', label: 'Kanan Atas' },
  { id: 'top_left', label: 'Kiri Atas' },
];

const STAMP_STATUS_META: Record<EmateraiStampStatus, { label: string; cls: string }> = {
  queued: { label: 'Antrean', cls: 'bg-amber-50 text-amber-800 border-amber-300' },
  processing: { label: 'Memproses', cls: 'bg-sky-50 text-sky-800 border-sky-300' },
  stamped: { label: 'Selesai', cls: 'bg-emerald-50 text-emerald-800 border-emerald-300' },
  failed: { label: 'Gagal', cls: 'bg-rose-50 text-rose-700 border-rose-300' },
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

type PdfDocHandle = {
  numPages: number;
  getPage(pageNumber: number): Promise<{
    getViewport(params: { scale: number }): { width: number; height: number };
    render(params: { canvasContext: CanvasRenderingContext2D; viewport: { width: number; height: number } }): {
      promise: Promise<void>;
    };
  }>;
  destroy?: () => Promise<void>;
};

export function EmateraiStampView({ uid, onGoToBuy, onBalanceChange }: EmateraiStampViewProps) {
  const [settings, setSettings] = useState<EmateraiSettings | null>(null);
  const [balance, setBalance] = useState<number>(0);
  const [docTypes, setDocTypes] = useState<EmateraiDocumentType[]>(DEFAULT_EMATERAI_DOCUMENT_TYPES);
  const [stamps, setStamps] = useState<EmateraiStamp[]>([]);
  const [loading, setLoading] = useState(true);

  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [pdfDoc, setPdfDoc] = useState<PdfDocHandle | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [pageNumber, setPageNumber] = useState(1);
  const [pageSizePt, setPageSizePt] = useState<{ width: number; height: number }>({ width: 595, height: 842 });
  const [renderingPage, setRenderingPage] = useState(false);

  const [positionMode, setPositionMode] = useState<'corner' | 'custom'>('corner');
  const [corner, setCorner] = useState<EmateraiCorner>('bottom_right');
  // Posisi kiri-atas kotak meterai dalam rasio halaman (0..1)
  const [boxRatio, setBoxRatio] = useState<{ x: number; y: number }>({
    x: 1 - STAMP_WIDTH_RATIO - 0.05,
    y: 1 - STAMP_HEIGHT_RATIO - 0.05,
  });

  const [docTitle, setDocTitle] = useState('');
  const [documentType, setDocumentType] = useState(DEFAULT_EMATERAI_DOCUMENT_TYPES[0].name);
  const [documentNumber, setDocumentNumber] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const idempotencyRef = useRef<string>(`STAMP-${crypto.randomUUID()}`);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [s, b, list, types] = await Promise.all([
        fetchEmateraiSettings(),
        fetchMyEmateraiBalance(uid),
        fetchMyEmateraiStamps(uid),
        fetchEmateraiDocumentTypes(),
      ]);
      setSettings(s);
      setBalance(b);
      onBalanceChange?.(b);
      setStamps(list);
      setDocTypes(types);
      if (types.length > 0) {
        setDocumentType((prev) => (types.some((t) => t.name === prev) ? prev : types[0].name));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat data pembubuhan e-Meterai.');
    } finally {
      setLoading(false);
    }
  }, [uid, onBalanceChange]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Auto-poll job pembubuhan yang masih antrean/memproses tiap 5 detik.
  useEffect(() => {
    const activeJobs = stamps.filter((s) => s.status === 'queued' || s.status === 'processing');
    if (activeJobs.length === 0) return;

    const timer = window.setInterval(() => {
      void (async () => {
        let changed = false;
        let needBalanceRefresh = false;
        const updates = new Map<string, EmateraiStamp>();
        for (const job of activeJobs) {
          try {
            const next = await checkEmateraiStampStatus(job.id);
            if (next.status !== job.status || next.stampedR2Key !== job.stampedR2Key) {
              updates.set(next.id, next);
              changed = true;
              if (next.status === 'failed' && next.walletRefunded) needBalanceRefresh = true;
            }
          } catch {
            // Biarkan polling berikutnya mencoba lagi.
          }
        }
        if (changed) {
          setStamps((prev) => prev.map((item) => updates.get(item.id) ?? item));
        }
        if (needBalanceRefresh) {
          const b = await fetchMyEmateraiBalance(uid);
          setBalance(b);
          onBalanceChange?.(b);
        }
      })();
    }, 5000);

    return () => window.clearInterval(timer);
  }, [stamps, uid, onBalanceChange]);

  // Render halaman PDF yang dipilih menggunakan pdfjs-dist.
  useEffect(() => {
    if (!pdfDoc || !canvasRef.current) return;
    let cancelled = false;

    void (async () => {
      setRenderingPage(true);
      try {
        const page = await pdfDoc.getPage(pageNumber);
        const natural = page.getViewport({ scale: 1 });
        setPageSizePt({ width: natural.width, height: natural.height });

        const maxDisplayWidth = 560;
        const scale = Math.min(1.5, maxDisplayWidth / natural.width);
        const viewport = page.getViewport({ scale });
        const canvas = canvasRef.current;
        if (!canvas || cancelled) return;

        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        await page.render({ canvasContext: ctx, viewport }).promise;
      } catch {
        if (!cancelled) setError('Gagal merender pratinjau halaman PDF.');
      } finally {
        if (!cancelled) setRenderingPage(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [pdfDoc, pageNumber]);

  const handleFileChange = async (file: File | null) => {
    setError('');
    setNotice('');
    if (!file) return;
    if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') {
      setError('Hanya berkas PDF yang dapat dibubuhkan e-Meterai.');
      return;
    }
    if (file.size === 0 || file.size > EMATERAI_MAX_PDF_BYTES) {
      setError('Ukuran PDF maksimal 8 MB.');
      return;
    }

    try {
      // Dimuat dinamis (sama seperti documentToMarkdown.ts) agar bundle awal tetap ringan.
      const pdfjs = await import('pdfjs-dist');
      const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
      pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
      const bytes = new Uint8Array(await file.arrayBuffer());
      const doc = (await pdfjs.getDocument({ data: bytes }).promise) as unknown as PdfDocHandle;
      setPdfDoc((prev) => {
        if (prev?.destroy) void prev.destroy();
        return doc;
      });
      setPdfFile(file);
      setPageCount(doc.numPages);
      setPageNumber(doc.numPages); // default halaman terakhir (umum untuk tanda tangan/meterai)
      setDocTitle((prev) => prev || file.name.replace(/\.pdf$/i, '').slice(0, 120));
      idempotencyRef.current = `STAMP-${crypto.randomUUID()}`;
    } catch {
      setError('PDF tidak dapat dibaca. Pastikan berkas tidak rusak atau terenkripsi password.');
    }
  };

  const handleCanvasClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (positionMode !== 'custom') return;
    const rect = e.currentTarget.getBoundingClientRect();
    const clickX = (e.clientX - rect.left) / rect.width;
    const clickY = (e.clientY - rect.top) / rect.height;
    const clampedX = Math.max(0, Math.min(1 - STAMP_WIDTH_RATIO, clickX - STAMP_WIDTH_RATIO / 2));
    const clampedY = Math.max(0, Math.min(1 - STAMP_HEIGHT_RATIO, clickY - STAMP_HEIGHT_RATIO / 2));
    setBoxRatio({ x: clampedX, y: clampedY });
  };

  // Hitung kotak preview overlay dalam rasio halaman sesuai mode.
  const previewBox = (() => {
    if (positionMode === 'custom') return boxRatio;
    const margin = 0.04;
    if (corner === 'top_left') return { x: margin, y: margin };
    if (corner === 'top_right') return { x: 1 - STAMP_WIDTH_RATIO - margin, y: margin };
    if (corner === 'bottom_left') return { x: margin, y: 1 - STAMP_HEIGHT_RATIO - margin };
    return { x: 1 - STAMP_WIDTH_RATIO - margin, y: 1 - STAMP_HEIGHT_RATIO - margin };
  })();

  const handleSubmitStamp = async () => {
    setError('');
    setNotice('');
    if (!pdfFile) {
      setError('Pilih dokumen PDF terlebih dahulu.');
      return;
    }
    if (balance < 1) {
      setError('Saldo e-Meterai Anda 0. Silakan beli terlebih dahulu.');
      return;
    }
    if (!documentType) {
      setError('Pilih jenis dokumen Peruri.');
      return;
    }

    setSubmitting(true);
    try {
      const safeName = pdfFile.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 100);
      const sourceR2Key = buildR2ObjectKey('ematerai', uid, `src_${Date.now()}_${safeName}`);
      await uploadToR2(pdfFile, sourceR2Key);

      const stamp = await submitEmateraiStamp({
        sourceR2Key,
        docTitle: docTitle.trim() || pdfFile.name.replace(/\.pdf$/i, ''),
        documentType,
        documentNumber: documentNumber.trim() || undefined,
        pageNumber,
        corner: positionMode === 'corner' ? corner : undefined,
        posX: positionMode === 'custom' ? Math.round(boxRatio.x * pageSizePt.width * 100) / 100 : undefined,
        posY: positionMode === 'custom' ? Math.round(boxRatio.y * pageSizePt.height * 100) / 100 : undefined,
        idempotencyKey: idempotencyRef.current,
      });

      setStamps((prev) => [stamp, ...prev.filter((item) => item.id !== stamp.id)]);
      const nextBalance = await fetchMyEmateraiBalance(uid);
      setBalance(nextBalance);
      onBalanceChange?.(nextBalance);
      setNotice('Dokumen berhasil dikirim untuk pembubuhan e-Meterai. Proses biasanya selesai < 1 menit.');
      // Siapkan key baru untuk dokumen berikutnya.
      idempotencyRef.current = `STAMP-${crypto.randomUUID()}`;
      setPdfFile(null);
      setPdfDoc(null);
      setPageCount(0);
      setDocumentNumber('');
      setDocTitle('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengirim dokumen pembubuhan.');
      const nextBalance = await fetchMyEmateraiBalance(uid).catch(() => balance);
      setBalance(nextBalance);
      onBalanceChange?.(nextBalance);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownloadStamped = async (stamp: EmateraiStamp) => {
    if (!stamp.stampedR2Key) return;
    setDownloadingId(stamp.id);
    setError('');
    try {
      const blobUrl = await fetchR2ObjectBlobUrl(stamp.stampedR2Key);
      const a = document.createElement('a');
      a.href = blobUrl;
      const safeTitle = stamp.docTitle.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 60) || 'dokumen';
      a.download = `${safeTitle}_emeterai.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } catch {
      setError('Gagal mengunduh PDF bermeterai.');
    } finally {
      setDownloadingId(null);
    }
  };

  if (loading) {
    return (
      <div className="rounded-3xl bg-white p-10 border border-slate-200/70 flex items-center justify-center gap-2 text-sm font-semibold text-slate-600">
        <Loader2 className="w-4 h-4 animate-spin text-[#0B2453]" />
        <span>Memuat halaman pembubuhan...</span>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header Saldo */}
      <div className="rounded-2xl bg-[#F8FAFD] border border-slate-200/80 p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-[11px] font-semibold text-slate-500">Saldo Siap Bubuh</div>
          <div className="text-xl font-extrabold text-[#0B2453] font-mono tabular-nums">
            {balance} e-Meterai
          </div>
          <div className="text-[11px] text-slate-500">
            1 pembubuhan memotong 1 saldo &bull; gagal sebelum serial terbit otomatis dikembalikan
          </div>
        </div>
        {balance === 0 && (
          <button
            type="button"
            onClick={onGoToBuy}
            className="h-10 px-4 rounded-xl bg-[#0B2453] hover:bg-[#133370] text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <ShoppingCart className="w-3.5 h-3.5" />
            <span>Beli e-Meterai Sekarang</span>
          </button>
        )}
      </div>

      {settings?.providerMode === 'resmi_test' && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs font-semibold text-amber-900 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
          <span>
            Mode Uji Aktif: pembubuhan memakai kunci test Resmi.ID dan menghasilkan meterai <strong>SIMULASI · TIDAK SAH</strong>.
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

      {error && (
        <div className="rounded-2xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
            <span>{error}</span>
          </div>
          <button type="button" onClick={() => setError('')} className="p-0.5 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Form Upload + Preview Posisi */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
        <section className="lg:col-span-2 rounded-3xl bg-white p-5 shadow-[0_6px_24px_rgba(11,36,83,0.06)] border border-slate-200/70 space-y-4">
          <div className="flex items-center gap-2">
            <Stamp className="w-5 h-5 text-[#0B2453]" />
            <h2 className="text-base font-extrabold text-[#0B2453]">Bubuhkan e-Meterai</h2>
          </div>

          <label className="block rounded-2xl border-2 border-dashed border-slate-300 hover:border-[#0B2453] bg-[#F8FAFD] p-4 text-center cursor-pointer transition-colors">
            <input
              type="file"
              accept="application/pdf,.pdf"
              className="hidden"
              onChange={(e) => void handleFileChange(e.target.files?.[0] ?? null)}
            />
            <Upload className="w-6 h-6 text-[#0B2453] mx-auto mb-1.5" />
            <div className="text-xs font-bold text-[#0B2453]">
              {pdfFile ? pdfFile.name : 'Pilih Dokumen PDF Final (maks. 8 MB)'}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              {pdfFile
                ? `${(pdfFile.size / (1024 * 1024)).toFixed(2)} MB • ${pageCount} halaman`
                : 'Jangan ubah isi PDF setelah e-Meterai dibubuhkan'}
            </div>
          </label>

          <div className="space-y-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Judul Dokumen</label>
              <input
                type="text"
                value={docTitle}
                onChange={(e) => setDocTitle(e.target.value)}
                placeholder="Mis. PKWT Budi Santoso 2026"
                className="w-full h-10 rounded-xl border border-slate-300 px-3 text-xs font-semibold text-[#0B2453]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Jenis Dokumen (Peruri)</label>
              <select
                value={documentType}
                onChange={(e) => setDocumentType(e.target.value)}
                className="w-full h-10 rounded-xl border border-slate-300 px-3 text-xs font-semibold text-[#0B2453] bg-white"
              >
                {docTypes.map((dt) => (
                  <option key={dt.name} value={dt.name}>
                    {dt.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Nomor Dokumen <span className="text-slate-400 font-normal">(opsional)</span>
              </label>
              <input
                type="text"
                value={documentNumber}
                onChange={(e) => setDocumentNumber(e.target.value)}
                placeholder="Mis. PKWT/042/XII/2026"
                className="w-full h-10 rounded-xl border border-slate-300 px-3 text-xs font-semibold text-[#0B2453]"
              />
            </div>

            <div className="space-y-2">
              <div className="text-xs font-bold text-slate-700">Posisi e-Meterai</div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setPositionMode('corner')}
                  className={`h-9 rounded-xl text-xs font-bold border cursor-pointer ${
                    positionMode === 'corner'
                      ? 'bg-[#0B2453] text-white border-[#0B2453]'
                      : 'bg-white text-slate-700 border-slate-300'
                  }`}
                >
                  Pojok Cepat
                </button>
                <button
                  type="button"
                  onClick={() => setPositionMode('custom')}
                  className={`h-9 rounded-xl text-xs font-bold border inline-flex items-center justify-center gap-1 cursor-pointer ${
                    positionMode === 'custom'
                      ? 'bg-[#0B2453] text-white border-[#0B2453]'
                      : 'bg-white text-slate-700 border-slate-300'
                  }`}
                >
                  <MousePointerClick className="w-3.5 h-3.5" />
                  <span>Klik di PDF</span>
                </button>
              </div>

              {positionMode === 'corner' ? (
                <div className="grid grid-cols-2 gap-1.5">
                  {CORNER_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setCorner(opt.id)}
                      className={`h-8 rounded-lg text-[11px] font-bold border cursor-pointer ${
                        corner === opt.id
                          ? 'bg-emerald-50 text-emerald-900 border-emerald-400'
                          : 'bg-white text-slate-600 border-slate-200'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              ) : (
                <div className="text-[11px] text-slate-600 bg-sky-50 border border-sky-200 rounded-xl px-3 py-2">
                  Klik langsung pada preview halaman PDF di samping untuk memindahkan kotak e-Meterai.
                  <div className="font-mono font-bold text-[#0B2453] mt-0.5">
                    Hal {pageNumber} &bull; x={Math.round(boxRatio.x * pageSizePt.width)} pt, y=
                    {Math.round(boxRatio.y * pageSizePt.height)} pt
                  </div>
                </div>
              )}
            </div>
          </div>

          <button
            type="button"
            disabled={!pdfFile || balance < 1 || submitting}
            onClick={() => void handleSubmitStamp()}
            className="w-full h-11 rounded-xl bg-[#0B2453] hover:bg-[#133370] disabled:opacity-50 text-white text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Stamp className="w-4 h-4" />}
            <span>{submitting ? 'Mengirim ke Resmi.ID...' : 'Bubuhkan e-Meterai (1 Saldo)'}</span>
          </button>
        </section>

        {/* Preview Halaman PDF */}
        <section className="lg:col-span-3 rounded-3xl bg-white p-5 shadow-[0_6px_24px_rgba(11,36,83,0.06)] border border-slate-200/70 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="text-sm font-extrabold text-[#0B2453]">Pratinjau &amp; Posisi</div>
            {pageCount > 0 && (
              <div className="inline-flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={pageNumber <= 1}
                  onClick={() => setPageNumber((p) => Math.max(1, p - 1))}
                  className="h-8 w-8 rounded-lg border border-slate-300 inline-flex items-center justify-center disabled:opacity-40 cursor-pointer"
                  aria-label="Halaman sebelumnya"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="text-xs font-mono font-bold text-[#0B2453] px-1">
                  {pageNumber} / {pageCount}
                </span>
                <button
                  type="button"
                  disabled={pageNumber >= pageCount}
                  onClick={() => setPageNumber((p) => Math.min(pageCount, p + 1))}
                  className="h-8 w-8 rounded-lg border border-slate-300 inline-flex items-center justify-center disabled:opacity-40 cursor-pointer"
                  aria-label="Halaman berikutnya"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>

          {!pdfDoc ? (
            <div className="min-h-[340px] rounded-2xl bg-[#F8FAFD] border border-dashed border-slate-300 flex flex-col items-center justify-center text-center gap-2 text-slate-500 p-6">
              <FileCheck2 className="w-10 h-10 text-slate-300" />
              <div className="text-xs font-bold text-slate-700">Pratinjau PDF akan tampil di sini</div>
              <p className="text-[11px] max-w-xs">
                Unggah dokumen PDF final di panel kiri untuk memilih halaman dan posisi kotak e-Meterai (22% × 8% halaman).
              </p>
            </div>
          ) : (
            <div className="relative flex justify-center overflow-auto rounded-2xl bg-slate-100 p-3">
              {renderingPage && (
                <div className="absolute inset-0 bg-white/70 flex items-center justify-center z-10">
                  <Loader2 className="w-5 h-5 animate-spin text-[#0B2453]" />
                </div>
              )}
              <div
                onClick={handleCanvasClick}
                className={`relative inline-block shadow-md bg-white ${positionMode === 'custom' ? 'cursor-crosshair' : ''}`}
              >
                <canvas ref={canvasRef} className="block max-w-full h-auto" />
                <div
                  className="absolute border-2 border-rose-600 bg-rose-500/20 rounded-sm flex items-center justify-center pointer-events-none select-none"
                  style={{
                    left: `${previewBox.x * 100}%`,
                    top: `${previewBox.y * 100}%`,
                    width: `${STAMP_WIDTH_RATIO * 100}%`,
                    height: `${STAMP_HEIGHT_RATIO * 100}%`,
                  }}
                >
                  <span className="text-[9px] sm:text-[10px] font-extrabold text-rose-900 bg-white/80 px-1 rounded">
                    e-Meterai
                  </span>
                </div>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Riwayat Pembubuhan */}
      <section className="rounded-3xl bg-white p-5 sm:p-6 shadow-[0_6px_24px_rgba(11,36,83,0.06)] border border-slate-200/70 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-extrabold text-[#0B2453]">Riwayat Pembubuhan</h3>
          <button
            type="button"
            onClick={() => void loadData()}
            className="h-8 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-[11px] font-bold text-[#0B2453] inline-flex items-center gap-1 cursor-pointer"
          >
            <RefreshCw className="w-3 h-3" />
            <span>Segarkan</span>
          </button>
        </div>

        {stamps.length === 0 ? (
          <div className="text-xs text-slate-500 py-6 text-center">Belum ada dokumen yang dibubuhkan e-Meterai.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-3 font-bold">Dokumen</th>
                  <th className="py-2 pr-3 font-bold">Tanggal</th>
                  <th className="py-2 pr-3 font-bold">Serial</th>
                  <th className="py-2 pr-3 font-bold">Status</th>
                  <th className="py-2 font-bold text-right">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {stamps.map((s) => {
                  const meta = STAMP_STATUS_META[s.status];
                  return (
                    <tr key={s.id} className="border-b border-slate-100 last:border-0">
                      <td className="py-2.5 pr-3">
                        <div className="font-bold text-[#0B2453]">{s.docTitle}</div>
                        <div className="text-[11px] text-slate-500">
                          {s.documentType}
                          {s.documentNumber ? ` • ${s.documentNumber}` : ''}
                          {' • '}
                          <span className={s.mode === 'live' ? 'text-emerald-700 font-bold' : 'text-amber-700 font-bold'}>
                            {s.mode === 'live' ? 'LIVE' : 'SIMULASI'}
                          </span>
                        </div>
                        {s.errorMessage && (
                          <div className="text-[11px] text-rose-700 mt-0.5">
                            {s.errorMessage}
                            {s.walletRefunded ? ' (Saldo dikembalikan)' : ''}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 pr-3 text-slate-600 whitespace-nowrap">
                        {formatDateTimeId(s.createdAt)}
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-[11px] font-bold text-[#0B2453] whitespace-nowrap">
                        {s.serialNumber || '-'}
                      </td>
                      <td className="py-2.5 pr-3">
                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold border whitespace-nowrap ${meta.cls}`}>
                          {(s.status === 'queued' || s.status === 'processing') && (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          )}
                          {meta.label}
                        </span>
                      </td>
                      <td className="py-2.5 text-right whitespace-nowrap">
                        {s.status === 'stamped' && s.stampedR2Key && (
                          <button
                            type="button"
                            disabled={downloadingId === s.id}
                            onClick={() => void handleDownloadStamped(s)}
                            className="h-7 px-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            {downloadingId === s.id ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Download className="w-3 h-3" />
                            )}
                            <span>Unduh</span>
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
