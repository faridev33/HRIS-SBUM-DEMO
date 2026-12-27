-- =============================================================================
-- MIGRASI 25 — MODUL E-METERAI (QRIS MIDTRANS + RESMI.ID API)
-- Proyek: Sistem Presensi, HRIS, Payroll & Invoice — PT Sinar Bunga Emas (DEMO)
--
-- Mencakup:
-- 1. Pengaturan global & stok terkelola (`ematerai_settings`)
-- 2. Batch pembelian / top-up saldo HRD (`ematerai_stock_batches`)
-- 3. Audit mutasi stok immutable (`ematerai_stock_ledger`)
-- 4. Transaksi pembelian user via QRIS (`ematerai_orders`)
-- 5. Saldo e-Meterai siap pakai per user (`ematerai_wallets`)
-- 6. Job & riwayat pembubuhan dokumen (`ematerai_stamps`)
-- 7. RPC atomik (`FOR UPDATE` + idempoten) untuk mencegah oversell / double credit
-- 8. RLS ketat: user hanya baca milik sendiri; mutasi saldo/status hanya server/HRD
--
-- Aman dijalankan berulang (idempoten). Jalankan di Supabase SQL Editor.
-- =============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. PENGATURAN & RINGKASAN STOK GLOBAL
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ematerai_settings (
  id                           VARCHAR(32) PRIMARY KEY DEFAULT 'default' CHECK (id = 'default'),
  unit_price_rp                INTEGER NOT NULL DEFAULT 14000 CHECK (unit_price_rp >= 10000),
  service_fee_rp               INTEGER NOT NULL DEFAULT 0 CHECK (service_fee_rp >= 0),
  low_stock_threshold          INTEGER NOT NULL DEFAULT 10 CHECK (low_stock_threshold >= 0),
  is_sales_enabled             BOOLEAN NOT NULL DEFAULT TRUE,
  provider_mode                VARCHAR(24) NOT NULL DEFAULT 'resmi_test'
                                 CHECK (provider_mode IN ('resmi_test', 'resmi_live')),
  stock_available              INTEGER NOT NULL DEFAULT 0 CHECK (stock_available >= 0),
  stock_reserved               INTEGER NOT NULL DEFAULT 0 CHECK (stock_reserved >= 0),
  total_sold                   INTEGER NOT NULL DEFAULT 0 CHECK (total_sold >= 0),
  last_insufficient_balance_at TIMESTAMPTZ,
  updated_by                   VARCHAR(128),
  updated_at                   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.ematerai_settings (id)
VALUES ('default')
ON CONFLICT (id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 2. BATCH PEMBELIAN / TOP-UP SALDO OLEH HRD
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ematerai_stock_batches (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_code    VARCHAR(64) NOT NULL UNIQUE,
  qty_added     INTEGER NOT NULL CHECK (qty_added > 0),
  unit_cost_rp  INTEGER NOT NULL DEFAULT 10500 CHECK (unit_cost_rp >= 0),
  total_cost_rp INTEGER NOT NULL CHECK (total_cost_rp >= 0),
  supplier_name VARCHAR(120) NOT NULL DEFAULT 'Resmi.ID',
  invoice_ref   VARCHAR(120),
  proof_r2_key  VARCHAR(320),
  note          TEXT,
  created_by    VARCHAR(128),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ematerai_stock_batches_created_at
  ON public.ematerai_stock_batches (created_at DESC);

-- ---------------------------------------------------------------------------
-- 3. LEDGER MUTASI STOK (IMMUTABLE AUDIT TRAIL)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ematerai_stock_ledger (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  direction       VARCHAR(16) NOT NULL
                    CHECK (direction IN ('IN', 'RESERVE', 'RELEASE', 'OUT', 'ADJUST', 'REFUND')),
  qty             INTEGER NOT NULL CHECK (qty <> 0),
  available_after INTEGER NOT NULL CHECK (available_after >= 0),
  reserved_after  INTEGER NOT NULL CHECK (reserved_after >= 0),
  ref_type        VARCHAR(32) NOT NULL,
  ref_id          VARCHAR(128),
  actor_uid       VARCHAR(128),
  note            TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ematerai_stock_ledger_created_at
  ON public.ematerai_stock_ledger (created_at DESC);

-- ---------------------------------------------------------------------------
-- 4. ORDER PEMBELIAN USER VIA MIDTRANS QRIS
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ematerai_orders (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_code       VARCHAR(64) NOT NULL UNIQUE,
  buyer_uid        VARCHAR(128) NOT NULL REFERENCES public.employees(uid) ON DELETE RESTRICT,
  qty              INTEGER NOT NULL CHECK (qty > 0 AND qty <= 100),
  unit_price_rp    INTEGER NOT NULL CHECK (unit_price_rp >= 0),
  service_fee_rp   INTEGER NOT NULL DEFAULT 0 CHECK (service_fee_rp >= 0),
  gross_amount_rp  INTEGER NOT NULL CHECK (gross_amount_rp > 0),
  status           VARCHAR(24) NOT NULL DEFAULT 'pending'
                     CHECK (status IN ('pending', 'paid', 'failed', 'expired', 'refunded', 'challenge')),
  stock_released   BOOLEAN NOT NULL DEFAULT FALSE,
  midtrans_tx_id   VARCHAR(128),
  midtrans_status  VARCHAR(64),
  payment_type     VARCHAR(32) NOT NULL DEFAULT 'qris',
  qris_url         TEXT,
  qris_string      TEXT,
  expires_at       TIMESTAMPTZ,
  paid_at          TIMESTAMPTZ,
  raw_notification JSONB,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ematerai_orders_buyer_created
  ON public.ematerai_orders (buyer_uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ematerai_orders_status_expires
  ON public.ematerai_orders (status, expires_at);

-- ---------------------------------------------------------------------------
-- 5. SALDO E-METERAI SIAP PAKAI PER USER
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ematerai_wallets (
  uid        VARCHAR(128) PRIMARY KEY REFERENCES public.employees(uid) ON DELETE CASCADE,
  balance    INTEGER NOT NULL DEFAULT 0 CHECK (balance >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ---------------------------------------------------------------------------
-- 6. RIWAYAT & JOB PEMBUBUHAN DOKUMEN (RESMI.ID API)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ematerai_stamps (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_uid          VARCHAR(128) NOT NULL REFERENCES public.employees(uid) ON DELETE RESTRICT,
  idempotency_key    VARCHAR(128) NOT NULL UNIQUE,
  resmi_job_id       VARCHAR(128) UNIQUE,
  mode               VARCHAR(16) NOT NULL DEFAULT 'test' CHECK (mode IN ('test', 'live')),
  document_type      VARCHAR(120) NOT NULL,
  document_number    VARCHAR(120),
  doc_title          VARCHAR(200) NOT NULL,
  page_number        INTEGER NOT NULL DEFAULT 1 CHECK (page_number >= 1),
  corner             VARCHAR(24)
                       CHECK (corner IS NULL OR corner IN ('bottom_right', 'bottom_left', 'top_right', 'top_left')),
  pos_x              NUMERIC(10, 2),
  pos_y              NUMERIC(10, 2),
  source_r2_key      VARCHAR(320) NOT NULL,
  stamped_r2_key     VARCHAR(320),
  serial_number      VARCHAR(128),
  provider_price_idr INTEGER,
  status             VARCHAR(24) NOT NULL DEFAULT 'queued'
                       CHECK (status IN ('queued', 'processing', 'stamped', 'failed')),
  charged_wallet     BOOLEAN NOT NULL DEFAULT TRUE,
  wallet_refunded    BOOLEAN NOT NULL DEFAULT FALSE,
  provider_refunded  BOOLEAN NOT NULL DEFAULT FALSE,
  error_code         VARCHAR(64),
  error_message      TEXT,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at       TIMESTAMPTZ,
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ematerai_stamps_owner_created
  ON public.ematerai_stamps (owner_uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ematerai_stamps_status
  ON public.ematerai_stamps (status, created_at DESC);

-- ---------------------------------------------------------------------------
-- 7. TRIGGER AUTO-UPDATE updated_at
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'ematerai_settings',
    'ematerai_orders',
    'ematerai_wallets',
    'ematerai_stamps'
  ] LOOP
    EXECUTE format(
      'DROP TRIGGER IF EXISTS trg_%I_updated_at ON public.%I; '
      'CREATE TRIGGER trg_%I_updated_at BEFORE UPDATE ON public.%I '
      'FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();',
      t, t, t, t
    );
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 8. ROW LEVEL SECURITY (RLS)
-- ---------------------------------------------------------------------------
ALTER TABLE public.ematerai_settings      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ematerai_stock_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ematerai_stock_ledger  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ematerai_orders        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ematerai_wallets       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ematerai_stamps        ENABLE ROW LEVEL SECURITY;

-- ematerai_settings: user terverifikasi & HRD boleh baca harga & status stok.
DROP POLICY IF EXISTS ematerai_settings_select ON public.ematerai_settings;
CREATE POLICY ematerai_settings_select ON public.ematerai_settings
  FOR SELECT TO authenticated
  USING (public.is_admin() OR public.is_verified_user());

-- ematerai_stock_batches: hanya HRD.
DROP POLICY IF EXISTS ematerai_stock_batches_select ON public.ematerai_stock_batches;
CREATE POLICY ematerai_stock_batches_select ON public.ematerai_stock_batches
  FOR SELECT TO authenticated
  USING (public.is_admin());

-- ematerai_stock_ledger: hanya HRD.
DROP POLICY IF EXISTS ematerai_stock_ledger_select ON public.ematerai_stock_ledger;
CREATE POLICY ematerai_stock_ledger_select ON public.ematerai_stock_ledger
  FOR SELECT TO authenticated
  USING (public.is_admin());

-- ematerai_orders: pembeli lihat milik sendiri; HRD lihat semua.
DROP POLICY IF EXISTS ematerai_orders_select ON public.ematerai_orders;
CREATE POLICY ematerai_orders_select ON public.ematerai_orders
  FOR SELECT TO authenticated
  USING (
    public.is_admin()
    OR (public.is_verified_user() AND buyer_uid = auth.uid()::text)
  );

-- ematerai_wallets: user lihat saldo sendiri; HRD lihat semua.
DROP POLICY IF EXISTS ematerai_wallets_select ON public.ematerai_wallets;
CREATE POLICY ematerai_wallets_select ON public.ematerai_wallets
  FOR SELECT TO authenticated
  USING (
    public.is_admin()
    OR (public.is_verified_user() AND uid = auth.uid()::text)
  );

-- ematerai_stamps: pemilik lihat riwayat sendiri; HRD lihat semua.
DROP POLICY IF EXISTS ematerai_stamps_select ON public.ematerai_stamps;
CREATE POLICY ematerai_stamps_select ON public.ematerai_stamps
  FOR SELECT TO authenticated
  USING (
    public.is_admin()
    OR (public.is_verified_user() AND owner_uid = auth.uid()::text)
  );

-- ---------------------------------------------------------------------------
-- 9. RPC HRD (DIPANGGIL OLEH HRD / SERVICE ROLE)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ematerai_hrd_add_stock(
  p_qty           INTEGER,
  p_unit_cost_rp  INTEGER DEFAULT 10500,
  p_supplier_name TEXT DEFAULT 'Resmi.ID',
  p_invoice_ref   TEXT DEFAULT NULL,
  p_proof_r2_key  TEXT DEFAULT NULL,
  p_note          TEXT DEFAULT NULL
)
RETURNS public.ematerai_stock_batches
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor      VARCHAR(128);
  v_settings   public.ematerai_settings%ROWTYPE;
  v_batch      public.ematerai_stock_batches%ROWTYPE;
  v_batch_code VARCHAR(64);
  v_supplier   VARCHAR(120);
  v_proof      VARCHAR(320);
BEGIN
  IF NOT (COALESCE(auth.jwt() ->> 'role', '') = 'service_role' OR public.is_admin()) THEN
    RAISE EXCEPTION 'Hanya Admin HRD yang boleh menambah stok e-Meterai.'
      USING ERRCODE = '42501';
  END IF;

  IF p_qty IS NULL OR p_qty <= 0 THEN
    RAISE EXCEPTION 'Jumlah stok yang ditambahkan harus lebih dari 0.'
      USING ERRCODE = '22023';
  END IF;
  IF p_unit_cost_rp IS NULL OR p_unit_cost_rp < 0 THEN
    RAISE EXCEPTION 'Harga modal per unit tidak valid.'
      USING ERRCODE = '22023';
  END IF;

  v_proof := NULLIF(BTRIM(COALESCE(p_proof_r2_key, '')), '');
  IF v_proof IS NOT NULL AND v_proof !~ '^ematerai/[a-zA-Z0-9_-]{1,128}/[a-zA-Z0-9._-]{1,160}$' THEN
    RAISE EXCEPTION 'Format key bukti pembelian tidak valid.'
      USING ERRCODE = '22023';
  END IF;

  v_actor := NULLIF(auth.uid()::text, '');
  v_supplier := COALESCE(NULLIF(BTRIM(p_supplier_name), ''), 'Resmi.ID');
  v_batch_code := 'BATCH-' || TO_CHAR(NOW() AT TIME ZONE 'UTC', 'YYYYMMDDHH24MISS')
                  || '-' || UPPER(SUBSTRING(REPLACE(gen_random_uuid()::text, '-', ''), 1, 6));

  SELECT * INTO v_settings
    FROM public.ematerai_settings
   WHERE id = 'default'
     FOR UPDATE;

  IF NOT FOUND THEN
    INSERT INTO public.ematerai_settings (id) VALUES ('default')
    RETURNING * INTO v_settings;
  END IF;

  UPDATE public.ematerai_settings
     SET stock_available = v_settings.stock_available + p_qty,
         last_insufficient_balance_at = NULL,
         updated_by = v_actor
   WHERE id = 'default'
   RETURNING * INTO v_settings;

  INSERT INTO public.ematerai_stock_batches (
    batch_code, qty_added, unit_cost_rp, total_cost_rp,
    supplier_name, invoice_ref, proof_r2_key, note, created_by
  )
  VALUES (
    v_batch_code, p_qty, p_unit_cost_rp, p_qty * p_unit_cost_rp,
    v_supplier, NULLIF(BTRIM(COALESCE(p_invoice_ref, '')), ''),
    v_proof, NULLIF(BTRIM(COALESCE(p_note, '')), ''), v_actor
  )
  RETURNING * INTO v_batch;

  INSERT INTO public.ematerai_stock_ledger (
    direction, qty, available_after, reserved_after,
    ref_type, ref_id, actor_uid, note
  )
  VALUES (
    'IN', p_qty, v_settings.stock_available, v_settings.stock_reserved,
    'batch', v_batch.id::text, v_actor,
    COALESCE(NULLIF(BTRIM(COALESCE(p_note, '')), ''), 'Tambah stok ' || v_batch.batch_code)
  );

  RETURN v_batch;
END;
$$;

CREATE OR REPLACE FUNCTION public.ematerai_hrd_adjust_stock(
  p_delta INTEGER,
  p_note  TEXT
)
RETURNS public.ematerai_settings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor    VARCHAR(128);
  v_settings public.ematerai_settings%ROWTYPE;
  v_next     INTEGER;
BEGIN
  IF NOT (COALESCE(auth.jwt() ->> 'role', '') = 'service_role' OR public.is_admin()) THEN
    RAISE EXCEPTION 'Hanya Admin HRD yang boleh menyesuaikan stok e-Meterai.'
      USING ERRCODE = '42501';
  END IF;

  IF p_delta IS NULL OR p_delta = 0 THEN
    RAISE EXCEPTION 'Nilai penyesuaian stok tidak boleh 0.'
      USING ERRCODE = '22023';
  END IF;
  IF NULLIF(BTRIM(COALESCE(p_note, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Catatan alasan penyesuaian stok wajib diisi.'
      USING ERRCODE = '22023';
  END IF;

  v_actor := NULLIF(auth.uid()::text, '');

  SELECT * INTO v_settings
    FROM public.ematerai_settings
   WHERE id = 'default'
     FOR UPDATE;

  v_next := v_settings.stock_available + p_delta;
  IF v_next < 0 THEN
    RAISE EXCEPTION 'Penyesuaian gagal: stok tersedia tidak boleh kurang dari 0 (saat ini %).', v_settings.stock_available
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.ematerai_settings
     SET stock_available = v_next,
         updated_by = v_actor
   WHERE id = 'default'
   RETURNING * INTO v_settings;

  INSERT INTO public.ematerai_stock_ledger (
    direction, qty, available_after, reserved_after,
    ref_type, ref_id, actor_uid, note
  )
  VALUES (
    'ADJUST', p_delta, v_settings.stock_available, v_settings.stock_reserved,
    'adjustment', NULL, v_actor, BTRIM(p_note)
  );

  RETURN v_settings;
END;
$$;

CREATE OR REPLACE FUNCTION public.ematerai_hrd_update_settings(
  p_unit_price_rp       INTEGER,
  p_service_fee_rp      INTEGER,
  p_low_stock_threshold INTEGER,
  p_is_sales_enabled    BOOLEAN,
  p_provider_mode       TEXT DEFAULT NULL
)
RETURNS public.ematerai_settings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_settings public.ematerai_settings%ROWTYPE;
BEGIN
  IF NOT (COALESCE(auth.jwt() ->> 'role', '') = 'service_role' OR public.is_admin()) THEN
    RAISE EXCEPTION 'Hanya Admin HRD yang boleh mengubah pengaturan e-Meterai.'
      USING ERRCODE = '42501';
  END IF;

  IF p_unit_price_rp IS NULL OR p_unit_price_rp < 10000 THEN
    RAISE EXCEPTION 'Harga jual per unit minimal Rp 10.000.'
      USING ERRCODE = '22023';
  END IF;
  IF p_service_fee_rp IS NULL OR p_service_fee_rp < 0 THEN
    RAISE EXCEPTION 'Biaya layanan tidak boleh negatif.'
      USING ERRCODE = '22023';
  END IF;
  IF p_low_stock_threshold IS NULL OR p_low_stock_threshold < 0 THEN
    RAISE EXCEPTION 'Batas minimum stok tidak boleh negatif.'
      USING ERRCODE = '22023';
  END IF;
  IF p_provider_mode IS NOT NULL AND p_provider_mode NOT IN ('resmi_test', 'resmi_live') THEN
    RAISE EXCEPTION 'Mode provider tidak valid.'
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.ematerai_settings
     SET unit_price_rp       = p_unit_price_rp,
         service_fee_rp      = p_service_fee_rp,
         low_stock_threshold = p_low_stock_threshold,
         is_sales_enabled    = COALESCE(p_is_sales_enabled, TRUE),
         provider_mode       = COALESCE(p_provider_mode, provider_mode),
         updated_by          = NULLIF(auth.uid()::text, '')
   WHERE id = 'default'
   RETURNING * INTO v_settings;

  RETURN v_settings;
END;
$$;

-- ---------------------------------------------------------------------------
-- 10. RPC SERVICE-ROLE ONLY (EDGE FUNCTIONS MIDTRANS & RESMI.ID)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ematerai_reserve_order(
  p_buyer_uid  TEXT,
  p_order_code TEXT,
  p_qty        INTEGER
)
RETURNS public.ematerai_orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_settings public.ematerai_settings%ROWTYPE;
  v_order    public.ematerai_orders%ROWTYPE;
  v_gross    INTEGER;
BEGIN
  IF p_qty IS NULL OR p_qty <= 0 OR p_qty > 100 THEN
    RAISE EXCEPTION 'Jumlah pembelian harus antara 1 sampai 100 lembar.'
      USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_settings
    FROM public.ematerai_settings
   WHERE id = 'default'
     FOR UPDATE;

  IF NOT FOUND OR v_settings.is_sales_enabled IS NOT TRUE THEN
    RAISE EXCEPTION 'Penjualan e-Meterai sedang ditutup sementara oleh HRD.'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_settings.stock_available < p_qty THEN
    RAISE EXCEPTION 'Stok e-Meterai tidak mencukupi (tersedia %).', v_settings.stock_available
      USING ERRCODE = 'P0001';
  END IF;

  v_gross := (p_qty * v_settings.unit_price_rp) + v_settings.service_fee_rp;

  UPDATE public.ematerai_settings
     SET stock_available = stock_available - p_qty,
         stock_reserved  = stock_reserved + p_qty
   WHERE id = 'default'
   RETURNING * INTO v_settings;

  INSERT INTO public.ematerai_orders (
    order_code, buyer_uid, qty, unit_price_rp, service_fee_rp,
    gross_amount_rp, status, stock_released, payment_type
  )
  VALUES (
    p_order_code, p_buyer_uid, p_qty, v_settings.unit_price_rp, v_settings.service_fee_rp,
    v_gross, 'pending', FALSE, 'qris'
  )
  RETURNING * INTO v_order;

  INSERT INTO public.ematerai_stock_ledger (
    direction, qty, available_after, reserved_after,
    ref_type, ref_id, actor_uid, note
  )
  VALUES (
    'RESERVE', -p_qty, v_settings.stock_available, v_settings.stock_reserved,
    'order', v_order.id::text, p_buyer_uid, 'Reservasi QRIS ' || p_order_code
  );

  RETURN v_order;
END;
$$;

CREATE OR REPLACE FUNCTION public.ematerai_settle_order(
  p_order_code       TEXT,
  p_midtrans_tx_id   TEXT DEFAULT NULL,
  p_midtrans_status  TEXT DEFAULT 'settlement',
  p_payment_type     TEXT DEFAULT 'qris',
  p_raw_notification JSONB DEFAULT NULL
)
RETURNS public.ematerai_orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order    public.ematerai_orders%ROWTYPE;
  v_settings public.ematerai_settings%ROWTYPE;
BEGIN
  SELECT * INTO v_order
    FROM public.ematerai_orders
   WHERE order_code = p_order_code
     FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order % tidak ditemukan.', p_order_code
      USING ERRCODE = 'P0002';
  END IF;

  -- Idempoten: bila sudah lunas, kembalikan langsung tanpa mengkredit saldo dua kali.
  IF v_order.status = 'paid' THEN
    RETURN v_order;
  END IF;

  SELECT * INTO v_settings
    FROM public.ematerai_settings
   WHERE id = 'default'
     FOR UPDATE;

  IF v_order.stock_released THEN
    -- Settlement datang terlambat setelah stok sempat dilepas (expired/cancel).
    IF v_settings.stock_available < v_order.qty THEN
      RAISE EXCEPTION 'Order % lunas terlambat, tetapi stok tersedia tidak mencukupi (%). Perlu tindak lanjut HRD.',
        p_order_code, v_settings.stock_available
        USING ERRCODE = 'P0001';
    END IF;
    UPDATE public.ematerai_settings
       SET stock_available = stock_available - v_order.qty,
           total_sold      = total_sold + v_order.qty
     WHERE id = 'default'
     RETURNING * INTO v_settings;
  ELSE
    UPDATE public.ematerai_settings
       SET stock_reserved = GREATEST(stock_reserved - v_order.qty, 0),
           total_sold     = total_sold + v_order.qty
     WHERE id = 'default'
     RETURNING * INTO v_settings;
  END IF;

  UPDATE public.ematerai_orders
     SET status           = 'paid',
         stock_released   = FALSE,
         midtrans_tx_id   = COALESCE(p_midtrans_tx_id, midtrans_tx_id),
         midtrans_status  = COALESCE(p_midtrans_status, midtrans_status),
         payment_type     = COALESCE(NULLIF(BTRIM(p_payment_type), ''), payment_type),
         paid_at          = COALESCE(paid_at, NOW()),
         raw_notification = COALESCE(p_raw_notification, raw_notification)
   WHERE id = v_order.id
   RETURNING * INTO v_order;

  INSERT INTO public.ematerai_wallets (uid, balance)
  VALUES (v_order.buyer_uid, v_order.qty)
  ON CONFLICT (uid) DO UPDATE
    SET balance = public.ematerai_wallets.balance + EXCLUDED.balance;

  INSERT INTO public.ematerai_stock_ledger (
    direction, qty, available_after, reserved_after,
    ref_type, ref_id, actor_uid, note
  )
  VALUES (
    'OUT', -v_order.qty, v_settings.stock_available, v_settings.stock_reserved,
    'order', v_order.id::text, v_order.buyer_uid, 'Pembayaran QRIS lunas ' || v_order.order_code
  );

  RETURN v_order;
END;
$$;

CREATE OR REPLACE FUNCTION public.ematerai_release_expired_order(
  p_order_code       TEXT,
  p_new_status       TEXT DEFAULT 'expired',
  p_midtrans_tx_id   TEXT DEFAULT NULL,
  p_midtrans_status  TEXT DEFAULT NULL,
  p_raw_notification JSONB DEFAULT NULL
)
RETURNS public.ematerai_orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order    public.ematerai_orders%ROWTYPE;
  v_settings public.ematerai_settings%ROWTYPE;
BEGIN
  IF p_new_status NOT IN ('failed', 'expired', 'refunded', 'challenge') THEN
    RAISE EXCEPTION 'Status akhir order tidak valid: %', p_new_status
      USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_order
    FROM public.ematerai_orders
   WHERE order_code = p_order_code
     FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order % tidak ditemukan.', p_order_code
      USING ERRCODE = 'P0002';
  END IF;

  -- Jangan pernah menurunkan order yang sudah lunas kecuali explicit refund.
  IF v_order.status = 'paid' AND p_new_status <> 'refunded' THEN
    RETURN v_order;
  END IF;
  IF v_order.status = 'refunded' THEN
    RETURN v_order;
  END IF;

  IF NOT v_order.stock_released AND p_new_status IN ('failed', 'expired') THEN
    SELECT * INTO v_settings
      FROM public.ematerai_settings
     WHERE id = 'default'
       FOR UPDATE;

    UPDATE public.ematerai_settings
       SET stock_available = stock_available + v_order.qty,
           stock_reserved  = GREATEST(stock_reserved - v_order.qty, 0)
     WHERE id = 'default'
     RETURNING * INTO v_settings;

    INSERT INTO public.ematerai_stock_ledger (
      direction, qty, available_after, reserved_after,
      ref_type, ref_id, actor_uid, note
    )
    VALUES (
      'RELEASE', v_order.qty, v_settings.stock_available, v_settings.stock_reserved,
      'order', v_order.id::text, v_order.buyer_uid,
      'Stok dikembalikan (' || p_new_status || ') ' || v_order.order_code
    );

    v_order.stock_released := TRUE;
  END IF;

  UPDATE public.ematerai_orders
     SET status           = p_new_status,
         stock_released   = v_order.stock_released,
         midtrans_tx_id   = COALESCE(p_midtrans_tx_id, midtrans_tx_id),
         midtrans_status  = COALESCE(p_midtrans_status, midtrans_status),
         raw_notification = COALESCE(p_raw_notification, raw_notification)
   WHERE id = v_order.id
   RETURNING * INTO v_order;

  RETURN v_order;
END;
$$;

CREATE OR REPLACE FUNCTION public.ematerai_consume_for_stamp(
  p_owner_uid       TEXT,
  p_idempotency_key TEXT,
  p_doc_title       TEXT,
  p_document_type   TEXT,
  p_document_number TEXT DEFAULT NULL,
  p_page_number     INTEGER DEFAULT 1,
  p_corner          TEXT DEFAULT 'bottom_right',
  p_pos_x           NUMERIC DEFAULT NULL,
  p_pos_y           NUMERIC DEFAULT NULL,
  p_source_r2_key   TEXT DEFAULT NULL,
  p_mode            TEXT DEFAULT 'test'
)
RETURNS public.ematerai_stamps
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing public.ematerai_stamps%ROWTYPE;
  v_wallet   public.ematerai_wallets%ROWTYPE;
  v_stamp    public.ematerai_stamps%ROWTYPE;
BEGIN
  -- Idempoten: retry dengan Idempotency-Key yang sama tidak memotong saldo dua kali.
  SELECT * INTO v_existing
    FROM public.ematerai_stamps
   WHERE idempotency_key = p_idempotency_key;
  IF FOUND THEN
    RETURN v_existing;
  END IF;

  INSERT INTO public.ematerai_wallets (uid, balance)
  VALUES (p_owner_uid, 0)
  ON CONFLICT (uid) DO NOTHING;

  SELECT * INTO v_wallet
    FROM public.ematerai_wallets
   WHERE uid = p_owner_uid
     FOR UPDATE;

  IF v_wallet.balance < 1 THEN
    RAISE EXCEPTION 'Saldo e-Meterai Anda tidak mencukupi. Silakan beli terlebih dahulu.'
      USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.ematerai_wallets
     SET balance = balance - 1
   WHERE uid = p_owner_uid;

  INSERT INTO public.ematerai_stamps (
    owner_uid, idempotency_key, mode, document_type, document_number,
    doc_title, page_number, corner, pos_x, pos_y,
    source_r2_key, status, charged_wallet, wallet_refunded
  )
  VALUES (
    p_owner_uid,
    p_idempotency_key,
    CASE WHEN p_mode = 'live' THEN 'live' ELSE 'test' END,
    p_document_type,
    NULLIF(BTRIM(COALESCE(p_document_number, '')), ''),
    COALESCE(NULLIF(BTRIM(p_doc_title), ''), 'Dokumen e-Meterai'),
    GREATEST(COALESCE(p_page_number, 1), 1),
    CASE WHEN p_pos_x IS NOT NULL AND p_pos_y IS NOT NULL THEN NULL ELSE COALESCE(p_corner, 'bottom_right') END,
    p_pos_x,
    p_pos_y,
    p_source_r2_key,
    'queued',
    TRUE,
    FALSE
  )
  RETURNING * INTO v_stamp;

  RETURN v_stamp;
END;
$$;

CREATE OR REPLACE FUNCTION public.ematerai_refund_stamp(
  p_stamp_id          UUID,
  p_error_code        TEXT DEFAULT NULL,
  p_error_message     TEXT DEFAULT NULL,
  p_provider_refunded BOOLEAN DEFAULT TRUE
)
RETURNS public.ematerai_stamps
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_stamp public.ematerai_stamps%ROWTYPE;
BEGIN
  SELECT * INTO v_stamp
    FROM public.ematerai_stamps
   WHERE id = p_stamp_id
     FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Job pembubuhan % tidak ditemukan.', p_stamp_id
      USING ERRCODE = 'P0002';
  END IF;

  IF v_stamp.charged_wallet AND NOT v_stamp.wallet_refunded THEN
    INSERT INTO public.ematerai_wallets (uid, balance)
    VALUES (v_stamp.owner_uid, 1)
    ON CONFLICT (uid) DO UPDATE
      SET balance = public.ematerai_wallets.balance + 1;
  END IF;

  UPDATE public.ematerai_stamps
     SET status            = 'failed',
         wallet_refunded   = CASE WHEN v_stamp.charged_wallet THEN TRUE ELSE v_stamp.wallet_refunded END,
         provider_refunded = COALESCE(p_provider_refunded, provider_refunded),
         error_code        = COALESCE(p_error_code, error_code),
         error_message     = COALESCE(p_error_message, error_message),
         completed_at      = COALESCE(completed_at, NOW())
   WHERE id = v_stamp.id
   RETURNING * INTO v_stamp;

  RETURN v_stamp;
END;
$$;

CREATE OR REPLACE FUNCTION public.ematerai_mark_insufficient_balance()
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE public.ematerai_settings
     SET last_insufficient_balance_at = NOW()
   WHERE id = 'default';
$$;

-- ---------------------------------------------------------------------------
-- 11. HAK AKSES RPC (LEAST PRIVILEGE)
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.ematerai_hrd_add_stock(INTEGER, INTEGER, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.ematerai_hrd_adjust_stock(INTEGER, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.ematerai_hrd_update_settings(INTEGER, INTEGER, INTEGER, BOOLEAN, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ematerai_hrd_add_stock(INTEGER, INTEGER, TEXT, TEXT, TEXT, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.ematerai_hrd_adjust_stock(INTEGER, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.ematerai_hrd_update_settings(INTEGER, INTEGER, INTEGER, BOOLEAN, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.ematerai_reserve_order(TEXT, TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ematerai_settle_order(TEXT, TEXT, TEXT, TEXT, JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ematerai_release_expired_order(TEXT, TEXT, TEXT, TEXT, JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ematerai_consume_for_stamp(TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, TEXT, NUMERIC, NUMERIC, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ematerai_refund_stamp(UUID, TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ematerai_mark_insufficient_balance() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ematerai_reserve_order(TEXT, TEXT, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.ematerai_settle_order(TEXT, TEXT, TEXT, TEXT, JSONB) TO service_role;
GRANT EXECUTE ON FUNCTION public.ematerai_release_expired_order(TEXT, TEXT, TEXT, TEXT, JSONB) TO service_role;
GRANT EXECUTE ON FUNCTION public.ematerai_consume_for_stamp(TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, TEXT, NUMERIC, NUMERIC, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.ematerai_refund_stamp(UUID, TEXT, TEXT, BOOLEAN) TO service_role;
GRANT EXECUTE ON FUNCTION public.ematerai_mark_insufficient_balance() TO service_role;

COMMIT;

NOTIFY pgrst, 'reload schema';
