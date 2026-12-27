import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import type {
  EmateraiCorner,
  EmateraiDocumentType,
  EmateraiLedgerDirection,
  EmateraiOrder,
  EmateraiOrderStatus,
  EmateraiProviderInfo,
  EmateraiProviderMode,
  EmateraiSettings,
  EmateraiStamp,
  EmateraiStampStatus,
  EmateraiStockBatch,
  EmateraiStockLedgerEntry,
} from '../types/hris';

export const DEFAULT_EMATERAI_DOCUMENT_TYPES: EmateraiDocumentType[] = [
  { name: 'Dokumen Transaksi' },
  { name: 'Surat Pernyataan' },
  { name: 'Surat Keterangan' },
  { name: 'Surat Berharga' },
  { name: 'Akta Notaris' },
  { name: 'Akta Pejabat' },
  { name: 'Dokumen Lelang' },
  { name: 'Surat Lainnya' },
];

export const EMATERAI_MAX_PDF_BYTES = 8 * 1024 * 1024; // selaras dengan batas R2 gateway demo

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function asNullableString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function asNumber(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function asNullableNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function mapSettings(row: Record<string, unknown>): EmateraiSettings {
  return {
    id: asString(row.id, 'default'),
    unitPriceRp: asNumber(row.unit_price_rp, 14000),
    serviceFeeRp: asNumber(row.service_fee_rp, 0),
    lowStockThreshold: asNumber(row.low_stock_threshold, 10),
    isSalesEnabled: row.is_sales_enabled !== false,
    providerMode: row.provider_mode === 'resmi_live' ? 'resmi_live' : 'resmi_test',
    stockAvailable: asNumber(row.stock_available, 0),
    stockReserved: asNumber(row.stock_reserved, 0),
    totalSold: asNumber(row.total_sold, 0),
    lastInsufficientBalanceAt: asNullableString(row.last_insufficient_balance_at),
    updatedAt: asString(row.updated_at),
  };
}

function mapBatch(row: Record<string, unknown>): EmateraiStockBatch {
  return {
    id: asString(row.id),
    batchCode: asString(row.batch_code),
    qtyAdded: asNumber(row.qty_added),
    unitCostRp: asNumber(row.unit_cost_rp),
    totalCostRp: asNumber(row.total_cost_rp),
    supplierName: asString(row.supplier_name, 'Resmi.ID'),
    invoiceRef: asNullableString(row.invoice_ref),
    proofR2Key: asNullableString(row.proof_r2_key),
    note: asNullableString(row.note),
    createdBy: asNullableString(row.created_by),
    createdAt: asString(row.created_at),
  };
}

const VALID_DIRECTIONS: Record<string, EmateraiLedgerDirection> = {
  IN: 'IN',
  RESERVE: 'RESERVE',
  RELEASE: 'RELEASE',
  OUT: 'OUT',
  ADJUST: 'ADJUST',
  REFUND: 'REFUND',
};

function mapLedger(row: Record<string, unknown>): EmateraiStockLedgerEntry {
  const rawDir = asString(row.direction);
  return {
    id: asString(row.id),
    direction: VALID_DIRECTIONS[rawDir] ?? 'ADJUST',
    qty: asNumber(row.qty),
    availableAfter: asNumber(row.available_after),
    reservedAfter: asNumber(row.reserved_after),
    refType: asString(row.ref_type),
    refId: asNullableString(row.ref_id),
    actorUid: asNullableString(row.actor_uid),
    note: asNullableString(row.note),
    createdAt: asString(row.created_at),
  };
}

const VALID_ORDER_STATUS: Record<string, EmateraiOrderStatus> = {
  pending: 'pending',
  paid: 'paid',
  failed: 'failed',
  expired: 'expired',
  refunded: 'refunded',
  challenge: 'challenge',
};

function mapOrder(row: Record<string, unknown>): EmateraiOrder {
  const rawStatus = asString(row.status);
  return {
    id: asString(row.id),
    orderCode: asString(row.order_code),
    buyerUid: asString(row.buyer_uid),
    qty: asNumber(row.qty),
    unitPriceRp: asNumber(row.unit_price_rp),
    serviceFeeRp: asNumber(row.service_fee_rp),
    grossAmountRp: asNumber(row.gross_amount_rp),
    status: VALID_ORDER_STATUS[rawStatus] ?? 'pending',
    stockReleased: row.stock_released === true,
    midtransTxId: asNullableString(row.midtrans_tx_id),
    midtransStatus: asNullableString(row.midtrans_status),
    paymentType: asString(row.payment_type, 'qris'),
    qrisUrl: asNullableString(row.qris_url),
    qrisString: asNullableString(row.qris_string),
    expiresAt: asNullableString(row.expires_at),
    paidAt: asNullableString(row.paid_at),
    createdAt: asString(row.created_at),
    updatedAt: asString(row.updated_at),
  };
}

const VALID_STAMP_STATUS: Record<string, EmateraiStampStatus> = {
  queued: 'queued',
  processing: 'processing',
  stamped: 'stamped',
  failed: 'failed',
};

const VALID_CORNERS: Record<string, EmateraiCorner> = {
  bottom_right: 'bottom_right',
  bottom_left: 'bottom_left',
  top_right: 'top_right',
  top_left: 'top_left',
};

function mapStamp(row: Record<string, unknown>): EmateraiStamp {
  const rawStatus = asString(row.status);
  const rawCorner = asString(row.corner);
  return {
    id: asString(row.id),
    ownerUid: asString(row.owner_uid),
    idempotencyKey: asString(row.idempotency_key),
    resmiJobId: asNullableString(row.resmi_job_id),
    mode: row.mode === 'live' ? 'live' : 'test',
    documentType: asString(row.document_type),
    documentNumber: asNullableString(row.document_number),
    docTitle: asString(row.doc_title),
    pageNumber: asNumber(row.page_number, 1),
    corner: VALID_CORNERS[rawCorner] ?? null,
    posX: asNullableNumber(row.pos_x),
    posY: asNullableNumber(row.pos_y),
    sourceR2Key: asString(row.source_r2_key),
    stampedR2Key: asNullableString(row.stamped_r2_key),
    serialNumber: asNullableString(row.serial_number),
    providerPriceIdr: asNullableNumber(row.provider_price_idr),
    status: VALID_STAMP_STATUS[rawStatus] ?? 'queued',
    chargedWallet: row.charged_wallet !== false,
    walletRefunded: row.wallet_refunded === true,
    providerRefunded: row.provider_refunded === true,
    errorCode: asNullableString(row.error_code),
    errorMessage: asNullableString(row.error_message),
    createdAt: asString(row.created_at),
    completedAt: asNullableString(row.completed_at),
    updatedAt: asString(row.updated_at),
  };
}

function requireClient() {
  const client = getSupabaseBrowserClient();
  if (!client) throw new Error('Supabase belum dikonfigurasi.');
  return client;
}

async function invokeFunction(
  name: string,
  body: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const client = requireClient();
  const { data: { session } } = await client.auth.getSession();
  if (!session?.access_token) {
    throw new Error('Sesi login tidak ditemukan. Silakan login ulang.');
  }
  const baseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? '').trim().replace(/\/+$/, '');
  const anonKey = (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '').trim();
  const res = await fetch(`${baseUrl}/functions/v1/${name}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: anonKey,
      Authorization: `Bearer ${session.access_token}`,
    },
    body: JSON.stringify(body),
  });
  const payload = await res.json().catch(() => ({}));
  const record = isPlainRecord(payload) ? payload : {};
  if (!res.ok) {
    const errMsg =
      typeof record.error === 'string' && record.error.trim()
        ? record.error
        : `Permintaan gagal (HTTP ${res.status}).`;
    throw new Error(errMsg);
  }
  return record;
}

// ---------------------------------------------------------------------------
// READ QUERIES (RLS)
// ---------------------------------------------------------------------------
export async function fetchEmateraiSettings(): Promise<EmateraiSettings> {
  const client = requireClient();
  const { data, error } = await client
    .from('ematerai_settings')
    .select('*')
    .eq('id', 'default')
    .single();
  if (error) throw new Error(error.message);
  return mapSettings(isPlainRecord(data) ? data : {});
}

export async function fetchMyEmateraiBalance(uid: string): Promise<number> {
  const client = requireClient();
  const { data, error } = await client
    .from('ematerai_wallets')
    .select('balance')
    .eq('uid', uid)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return isPlainRecord(data) ? asNumber(data.balance, 0) : 0;
}

export async function fetchMyEmateraiOrders(uid: string): Promise<EmateraiOrder[]> {
  const client = requireClient();
  const { data, error } = await client
    .from('ematerai_orders')
    .select('*')
    .eq('buyer_uid', uid)
    .order('created_at', { ascending: false })
    .limit(50);
  if (error) throw new Error(error.message);
  return Array.isArray(data) ? data.filter(isPlainRecord).map(mapOrder) : [];
}

export async function fetchMyEmateraiStamps(uid: string): Promise<EmateraiStamp[]> {
  const client = requireClient();
  const { data, error } = await client
    .from('ematerai_stamps')
    .select('*')
    .eq('owner_uid', uid)
    .order('created_at', { ascending: false })
    .limit(50);
  if (error) throw new Error(error.message);
  return Array.isArray(data) ? data.filter(isPlainRecord).map(mapStamp) : [];
}

export async function fetchHrdEmateraiOverview(): Promise<{
  settings: EmateraiSettings;
  batches: EmateraiStockBatch[];
  ledger: EmateraiStockLedgerEntry[];
  orders: EmateraiOrder[];
  stamps: EmateraiStamp[];
}> {
  const client = requireClient();
  const [settingsRes, batchesRes, ledgerRes, ordersRes, stampsRes] = await Promise.all([
    client.from('ematerai_settings').select('*').eq('id', 'default').single(),
    client.from('ematerai_stock_batches').select('*').order('created_at', { ascending: false }).limit(50),
    client.from('ematerai_stock_ledger').select('*').order('created_at', { ascending: false }).limit(100),
    client.from('ematerai_orders').select('*').order('created_at', { ascending: false }).limit(100),
    client.from('ematerai_stamps').select('*').order('created_at', { ascending: false }).limit(100),
  ]);
  if (settingsRes.error) throw new Error(settingsRes.error.message);
  if (batchesRes.error) throw new Error(batchesRes.error.message);
  if (ledgerRes.error) throw new Error(ledgerRes.error.message);
  if (ordersRes.error) throw new Error(ordersRes.error.message);
  if (stampsRes.error) throw new Error(stampsRes.error.message);

  return {
    settings: mapSettings(isPlainRecord(settingsRes.data) ? settingsRes.data : {}),
    batches: Array.isArray(batchesRes.data) ? batchesRes.data.filter(isPlainRecord).map(mapBatch) : [],
    ledger: Array.isArray(ledgerRes.data) ? ledgerRes.data.filter(isPlainRecord).map(mapLedger) : [],
    orders: Array.isArray(ordersRes.data) ? ordersRes.data.filter(isPlainRecord).map(mapOrder) : [],
    stamps: Array.isArray(stampsRes.data) ? stampsRes.data.filter(isPlainRecord).map(mapStamp) : [],
  };
}

// ---------------------------------------------------------------------------
// EDGE FUNCTIONS
// ---------------------------------------------------------------------------
export async function createEmateraiQrisOrder(qty: number): Promise<EmateraiOrder> {
  const res = await invokeFunction('ematerai-create-qris', { qty });
  if (!isPlainRecord(res.order)) {
    throw new Error('Respons order QRIS tidak valid.');
  }
  return mapOrder(res.order);
}

export async function checkEmateraiOrderStatus(orderCode: string): Promise<EmateraiOrder> {
  const res = await invokeFunction('ematerai-check-status', { orderCode });
  if (!isPlainRecord(res.order)) {
    throw new Error('Respons status pembayaran tidak valid.');
  }
  return mapOrder(res.order);
}

export async function fetchEmateraiDocumentTypes(): Promise<EmateraiDocumentType[]> {
  try {
    const res = await invokeFunction('ematerai-stamp-status', { action: 'document-types' });
    if (Array.isArray(res.documentTypes) && res.documentTypes.length > 0) {
      const parsed: EmateraiDocumentType[] = [];
      for (const item of res.documentTypes) {
        if (isPlainRecord(item) && typeof item.name === 'string' && item.name.trim()) {
          parsed.push({
            name: item.name.trim(),
            code: typeof item.code === 'string' ? item.code : undefined,
          });
        }
      }
      if (parsed.length > 0) return parsed;
    }
  } catch {
    // Gunakan fallback daftar resmi Peruri bila Edge Function belum di-deploy / offline.
  }
  return DEFAULT_EMATERAI_DOCUMENT_TYPES;
}

export async function fetchResmiProviderInfo(): Promise<{
  info: EmateraiProviderInfo;
  keyMode: 'test' | 'live';
}> {
  const res = await invokeFunction('ematerai-stamp-status', { action: 'info' });
  return {
    info: isPlainRecord(res.info) ? res.info : {},
    keyMode: res.keyMode === 'live' ? 'live' : 'test',
  };
}

export async function submitEmateraiStamp(input: {
  sourceR2Key: string;
  docTitle: string;
  documentType: string;
  documentNumber?: string;
  pageNumber: number;
  corner?: EmateraiCorner;
  posX?: number;
  posY?: number;
  idempotencyKey: string;
}): Promise<EmateraiStamp> {
  const res = await invokeFunction('ematerai-stamp', input);
  if (!isPlainRecord(res.stamp)) {
    throw new Error('Respons job pembubuhan tidak valid.');
  }
  return mapStamp(res.stamp);
}

export async function checkEmateraiStampStatus(stampId: string): Promise<EmateraiStamp> {
  const res = await invokeFunction('ematerai-stamp-status', { action: 'status', stampId });
  if (!isPlainRecord(res.stamp)) {
    throw new Error('Respons status pembubuhan tidak valid.');
  }
  return mapStamp(res.stamp);
}

// ---------------------------------------------------------------------------
// HRD RPC MUTATIONS
// ---------------------------------------------------------------------------
export async function hrdAddEmateraiStock(input: {
  qty: number;
  unitCostRp: number;
  supplierName: string;
  invoiceRef?: string;
  proofR2Key?: string;
  note?: string;
}): Promise<EmateraiStockBatch> {
  const client = requireClient();
  const { data, error } = await client.rpc('ematerai_hrd_add_stock', {
    p_qty: input.qty,
    p_unit_cost_rp: input.unitCostRp,
    p_supplier_name: input.supplierName,
    p_invoice_ref: input.invoiceRef ?? null,
    p_proof_r2_key: input.proofR2Key ?? null,
    p_note: input.note ?? null,
  });
  if (error) throw new Error(error.message);
  return mapBatch(isPlainRecord(data) ? data : {});
}

export async function hrdAdjustEmateraiStock(delta: number, note: string): Promise<EmateraiSettings> {
  const client = requireClient();
  const { data, error } = await client.rpc('ematerai_hrd_adjust_stock', {
    p_delta: delta,
    p_note: note,
  });
  if (error) throw new Error(error.message);
  return mapSettings(isPlainRecord(data) ? data : {});
}

export async function hrdUpdateEmateraiSettings(input: {
  unitPriceRp: number;
  serviceFeeRp: number;
  lowStockThreshold: number;
  isSalesEnabled: boolean;
  providerMode: EmateraiProviderMode;
}): Promise<EmateraiSettings> {
  const client = requireClient();
  const { data, error } = await client.rpc('ematerai_hrd_update_settings', {
    p_unit_price_rp: input.unitPriceRp,
    p_service_fee_rp: input.serviceFeeRp,
    p_low_stock_threshold: input.lowStockThreshold,
    p_is_sales_enabled: input.isSalesEnabled,
    p_provider_mode: input.providerMode,
  });
  if (error) throw new Error(error.message);
  return mapSettings(isPlainRecord(data) ? data : {});
}
