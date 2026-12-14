-- =============================================================================
-- 17-employee-inventory.sql — INVENTARIS BARANG YANG DIPEGANG KARYAWAN
-- =============================================================================
-- Fitur:
--   * Master jenis barang (seragam, ID card, perangkat, kunci, dll) yang bisa
--     ditambah/diubah HRD tanpa mengubah kode.
--   * Penugasan barang ke karyawan: jumlah, tanggal serah, kondisi, status.
--   * Snapshot barang pada pengajuan Exit Clearance (`asset_checklist`) supaya
--     HRD tahu apa yang harus dikembalikan saat proses keluar.
--
-- Aman dijalankan berulang (IF NOT EXISTS / DROP POLICY IF EXISTS).
-- Jalankan di SQL Editor proyek DEMO, atau:
--   npx supabase db push
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. Master jenis barang inventaris
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.inventory_items (
    id              VARCHAR(64) PRIMARY KEY,
    name            VARCHAR(120) NOT NULL,
    category        VARCHAR(40) NOT NULL DEFAULT 'Lainnya',
    unit            VARCHAR(20) NOT NULL DEFAULT 'pcs',
    requires_return BOOLEAN NOT NULL DEFAULT TRUE,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    notes           VARCHAR(300) NOT NULL DEFAULT '',
    created_by      VARCHAR(120) NOT NULL DEFAULT '',
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- -----------------------------------------------------------------------------
-- 2. Barang yang dipegang karyawan
--    item_name/category/unit/requires_return disalin dari master saat serah
--    terima agar riwayat tetap utuh bila master diubah atau dihapus.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.employee_inventory (
    id              VARCHAR(64) PRIMARY KEY,
    employee_uid    VARCHAR(128) NOT NULL REFERENCES public.employees(uid) ON DELETE CASCADE,
    item_id         VARCHAR(64) REFERENCES public.inventory_items(id) ON DELETE SET NULL,
    item_name       VARCHAR(120) NOT NULL,
    category        VARCHAR(40) NOT NULL DEFAULT 'Lainnya',
    unit            VARCHAR(20) NOT NULL DEFAULT 'pcs',
    requires_return BOOLEAN NOT NULL DEFAULT TRUE,
    quantity        INTEGER NOT NULL DEFAULT 1 CHECK (quantity BETWEEN 1 AND 999),
    issued_date     DATE NOT NULL DEFAULT CURRENT_DATE,
    condition       VARCHAR(20) NOT NULL DEFAULT 'Baik'
                    CHECK (condition IN ('Baik', 'Rusak Ringan', 'Rusak Berat')),
    status          VARCHAR(20) NOT NULL DEFAULT 'Dipegang'
                    CHECK (status IN ('Dipegang', 'Dikembalikan', 'Hilang', 'Rusak')),
    returned_at     TIMESTAMPTZ,
    notes           VARCHAR(300) NOT NULL DEFAULT '',
    recorded_by     VARCHAR(120) NOT NULL DEFAULT '',
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_employee_inventory_employee
    ON public.employee_inventory (employee_uid, status);
CREATE INDEX IF NOT EXISTS idx_employee_inventory_item
    ON public.employee_inventory (item_id);

-- -----------------------------------------------------------------------------
-- 3. Snapshot barang pada pengajuan Exit Clearance
--    Contoh isi: [{"inventoryId":"inv_...","itemName":"Seragam","quantity":2,
--    "requiresReturn":true,"status":"Dipegang",...}]
-- -----------------------------------------------------------------------------
ALTER TABLE public.exit_clearance_requests
    ADD COLUMN IF NOT EXISTS asset_checklist JSONB NOT NULL DEFAULT '[]'::jsonb;

-- -----------------------------------------------------------------------------
-- 4. Hak akses (RLS)
-- -----------------------------------------------------------------------------
ALTER TABLE public.inventory_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employee_inventory ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.inventory_items TO anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.employee_inventory TO anon, authenticated, service_role;

DROP POLICY IF EXISTS "inventory_items_select" ON public.inventory_items;
CREATE POLICY "inventory_items_select" ON public.inventory_items FOR SELECT USING (
    public.is_admin() OR public.is_active_employee()
);

DROP POLICY IF EXISTS "inventory_items_insert" ON public.inventory_items;
CREATE POLICY "inventory_items_insert" ON public.inventory_items FOR INSERT WITH CHECK (
    public.is_admin()
);

DROP POLICY IF EXISTS "inventory_items_update" ON public.inventory_items;
CREATE POLICY "inventory_items_update" ON public.inventory_items FOR UPDATE USING (
    public.is_admin()
) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "inventory_items_delete" ON public.inventory_items;
CREATE POLICY "inventory_items_delete" ON public.inventory_items FOR DELETE USING (
    public.is_admin()
);

DROP POLICY IF EXISTS "employee_inventory_select" ON public.employee_inventory;
CREATE POLICY "employee_inventory_select" ON public.employee_inventory FOR SELECT USING (
    public.is_admin()
    OR (public.is_active_employee() AND employee_uid = auth.uid()::text)
    OR public.is_supervisor_of(employee_uid)
);

DROP POLICY IF EXISTS "employee_inventory_insert" ON public.employee_inventory;
CREATE POLICY "employee_inventory_insert" ON public.employee_inventory FOR INSERT WITH CHECK (
    public.is_admin()
);

DROP POLICY IF EXISTS "employee_inventory_update" ON public.employee_inventory;
CREATE POLICY "employee_inventory_update" ON public.employee_inventory FOR UPDATE USING (
    public.is_admin()
) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "employee_inventory_delete" ON public.employee_inventory;
CREATE POLICY "employee_inventory_delete" ON public.employee_inventory FOR DELETE USING (
    public.is_admin()
);

-- -----------------------------------------------------------------------------
-- 5. Trigger updated_at
-- -----------------------------------------------------------------------------
DROP TRIGGER IF EXISTS trg_inventory_items_updated_at ON public.inventory_items;
CREATE TRIGGER trg_inventory_items_updated_at
    BEFORE UPDATE ON public.inventory_items
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_employee_inventory_updated_at ON public.employee_inventory;
CREATE TRIGGER trg_employee_inventory_updated_at
    BEFORE UPDATE ON public.employee_inventory
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 6. Realtime (perubahan barang langsung terlihat di sesi lain)
-- -----------------------------------------------------------------------------
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = 'inventory_items'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.inventory_items;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = 'employee_inventory'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.employee_inventory;
    END IF;
END $$;

-- Verifikasi cepat.
SELECT
    to_regclass('public.inventory_items')    AS tabel_master,
    to_regclass('public.employee_inventory') AS tabel_penugasan,
    (SELECT count(*) FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'exit_clearance_requests'
        AND column_name = 'asset_checklist')  AS kolom_asset_checklist;

COMMIT;
