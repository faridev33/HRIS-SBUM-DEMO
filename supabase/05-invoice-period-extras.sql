-- =============================================================================
-- MIGRASI: NOTA TAMBAHAN PER PERIODE PADA INVOICE KLIEN (mis. PEMINJAMAN SERAGAM)
-- Proyek: Sistem Presensi, HRIS, Payroll & Invoice — PT Sinar Bunga Emas
--
-- Jalankan file ini di Supabase SQL Editor SETELAH supabase/01-schema.sql.
-- Skema segar yang dibuat dari 01-schema.sql sudah memuat kolom ini, sehingga
-- file ini cukup dijalankan pada instalasi lama (idempoten, aman dijalankan ulang).
--
-- Latar belakang: invoice klien hanya menagih biaya tenaga kerja + management fee,
-- sehingga tagihan non-payroll seperti peminjaman seragam oleh perusahaan klien
-- tidak punya tempat. Tanpa kolom ini, upsert `invoice_settings` dari menu Invoice
-- Klien gagal dengan "column period_extras does not exist" dan pengaturan invoice
-- (termasuk nota tambahan) tidak tersimpan.
--
-- Bentuk data: {"2026-11": {"charges": [{"id","description","qty","unit","unitPrice"}], "note": ""}}
-- =============================================================================

ALTER TABLE invoice_settings
    ADD COLUMN IF NOT EXISTS period_extras JSONB NOT NULL DEFAULT '{}'::jsonb;

COMMENT ON COLUMN invoice_settings.period_extras IS
    'Nota tambahan per periode invoice (key YYYY-MM): baris tagihan non-payroll + catatan bebas.';
