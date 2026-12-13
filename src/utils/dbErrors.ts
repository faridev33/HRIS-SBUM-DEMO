/**
 * Penerjemah kegagalan database menjadi pesan yang bisa ditindaklanjuti.
 *
 * Dipisahkan dari `supabaseDb.ts` supaya bisa diuji tanpa klien Supabase, dan
 * dipakai baik oleh `handleFirestoreError` (jalur throw) maupun panel yang
 * menyimpan status error di React state (mis. panel bukti transfer gaji).
 */

/** Pesan mentah supabase-js/PostgREST: error bisa berupa objek biasa, bukan `Error`. */
export function dbErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'object' && error !== null && 'message' in error) {
    return String(error.message);
  }
  return String(error);
}

/**
 * Pesan siap tampil: tabel/kolom yang belum ada dilaporkan PostgREST sebagai
 * PGRST204/PGRST205 ("schema cache") dan PostgreSQL sebagai 42703/42P01, jadi
 * pengguna diarahkan menjalankan migrasi SQL alih-alih menebak penyebabnya.
 */
export function describeDbFailure(error: unknown): string {
  const msg = dbErrorMessage(error);
  if (/PGRST204|PGRST205|42703|42P01|schema cache|does not exist/i.test(msg)) {
    return `Tabel/kolom database belum tersedia — ${msg}. Jalankan migrasi SQL terkait di Supabase SQL Editor, lalu muat ulang skema (NOTIFY pgrst, 'reload schema';).`;
  }
  return 'Operasi database gagal. Periksa izin akun dan koneksi Anda.';
}
