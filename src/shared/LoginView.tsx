import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  KeyRound,
  LogOut,
  Mail,
  Moon,
  RefreshCw,
  Search,
  ShieldCheck,
  Snowflake,
  Sun,
  TreePine,
  X,
  Zap,
} from 'lucide-react';
import { useHris } from '../context/HrisContext';
import {
  DEMO_EMAIL_DOMAIN,
  DEMO_PASSWORD,
  DEMO_ROLE_LABELS,
  DEMO_ROLE_ORDER,
  type DemoRole,
} from '../demo/demoAccounts';
import { supabase } from '../supabase';
import { AppVersionBadge } from './AppVersionBadge';
import {
  countCardsWithoutLogin,
  loginBadgeLabel,
  loginCardsFromDirectory,
  loginDirectoryErrorHint,
  resolveLoginCards,
  type LoginCard,
} from './loginDirectory';
import { ChristmasTree } from './ChristmasTree';
import { SbumFullLogo } from './SbumLogo';
import { StarryBackdrop } from './StarryBackdrop';

interface LoginViewProps {
  onLoginSuccess: () => void;
}

type DemoRoleFilter = 'all' | DemoRole;

/**
 * Login aplikasi: kartu akun dibaca dari database, jadi yang tampil adalah akun
 * yang memang bisa masuk. Kata sandi tetap bisa diisi manual di bawah kartu untuk
 * akun yang sandinya bukan kata sandi demo.
 */
export function LoginView({ onLoginSuccess }: LoginViewProps) {
  const {
    firebaseUser,
    needsEmailVerification,
    accountDisabledNotice,
    theme,
    toggleTheme,
    christmasTheme,
    toggleChristmasTheme,
    loginWithEmail,
    resendVerificationEmail,
    refreshAuthUser,
    logout,
  } = useHris();

  const [resending, setResending] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [demoRole, setDemoRole] = useState<DemoRoleFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [cardBusy, setCardBusy] = useState<string | null>(null);
  const [manualBusy, setManualBusy] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  /** null = daftar database belum terbaca → kartu memakai daftar demo bawaan. */
  const [directoryCards, setDirectoryCards] = useState<LoginCard[] | null>(null);
  const [directoryLoading, setDirectoryLoading] = useState(true);
  const [directoryError, setDirectoryError] = useState<string | null>(null);
  /** Daftar akun demo hanya tampil bila pembacaannya gagal DAN diminta pengguna. */
  const [showDemoFallback, setShowDemoFallback] = useState(false);
  const passwordRef = useRef<HTMLInputElement | null>(null);

  /**
   * Baca kartu login dari database. Gagal baca (fungsi belum dipasang, jaringan,
   * atau RLS) hanya menurunkan kartu ke daftar demo bawaan + peringatan; formulir
   * email + kata sandi di bawahnya tetap jalan.
   */
  const loadDirectory = useCallback(async () => {
    setDirectoryLoading(true);
    if (!supabase) {
      setDirectoryCards(null);
      setDirectoryError(
        'Supabase belum dikonfigurasi (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY kosong)',
      );
      setDirectoryLoading(false);
      return;
    }
    const { data, error: rpcError } = await supabase.rpc('login_directory');
    if (rpcError) {
      setDirectoryCards(null);
      setDirectoryError(rpcError.message);
      setDirectoryLoading(false);
      return;
    }
    const rows = loginCardsFromDirectory(data);
    setDirectoryCards(rows);
    setDirectoryError(null);
    setDirectoryLoading(false);
    // Database berisi tepat satu akun: isikan emailnya supaya tinggal ketik sandi.
    if (rows.length === 1) {
      setEmail((rows[0].email ?? '').trim().toLowerCase());
    }
  }, []);

  useEffect(() => {
    void loadDirectory();
  }, [loadDirectory]);

  const { cards, source: cardSource } = resolveLoginCards(directoryCards, showDemoFallback);
  const listFromDatabase = cardSource === 'database';
  const usingDemoFallback = cardSource === 'demo';

  const missingLoginCount = useMemo(() => countCardsWithoutLogin(cards), [cards]);

  const filteredAccounts = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return cards.filter((account) => {
      if (demoRole !== 'all' && account.role !== demoRole) {
        return false;
      }
      if (!query) {
        return true;
      }
      return (
        account.name.toLowerCase().includes(query) ||
        account.nik.toLowerCase().includes(query) ||
        account.position.toLowerCase().includes(query) ||
        account.division.toLowerCase().includes(query) ||
        account.email.toLowerCase().includes(query) ||
        DEMO_ROLE_LABELS[account.role].toLowerCase().includes(query) ||
        (!account.active && ('nonaktif'.includes(query) || 'resign'.includes(query) || 'keluar'.includes(query)))
      );
    });
  }, [cards, demoRole, searchQuery]);

  /**
   * Kartu akun demo: satu klik masuk (kata sandi demo mengisi sendiri). Kartu
   * akun lain (mis. HRD hasil `20-bootstrap-admin.sql`): isikan emailnya ke
   * formulir dan pindahkan fokus ke kata sandi.
   */
  const handleCardLogin = async (account: LoginCard) => {
    setError(null);
    setInfoMsg(null);
    // Baris employees tanpa akun auth.users: percobaan login pasti ditolak
    // "Email atau kata sandi salah", jadi jelaskan keadaan sebenarnya.
    if (!account.hasLogin) {
      setEmail(account.email);
      setPassword('');
      setInfoMsg(`Akun ${account.name} (${account.email}) baru ada sebagai baris kepegawaian; akun loginnya belum dibuat di Authentication → Users, jadi kata sandi apa pun akan ditolak. Buat akun loginnya dulu — untuk data seeder: tempel isi tmp/seed/akun-sc50.sql di Supabase SQL Editor, Run — lalu tekan tombol muat ulang.`);
      return;
    }
    if (!account.demoPassword) {
      setEmail(account.email);
      setPassword('');
      setInfoMsg(`Masukkan kata sandi untuk ${account.email}, lalu tekan Masuk.`);
      passwordRef.current?.focus();
      return;
    }
    if (cardBusy) return;
    setCardBusy(account.email);
    const res = await loginWithEmail(account.email, DEMO_PASSWORD);
    setCardBusy(null);
    if (!res.ok) {
      setEmail(account.email);
      setPassword('');
      setError(`Gagal masuk sebagai ${account.name} (${account.email}): ${res.error} Kata sandi akun ini mungkin sudah diganti — isi di formulir bawah.`);
      return;
    }
    onLoginSuccess();
  };

  const handleManualLogin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (manualBusy) return;
    setError(null);
    setInfoMsg(null);
    setManualBusy(true);
    const res = await loginWithEmail(email, password);
    setManualBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setPassword('');
    onLoginSuccess();
  };

  const handleResendVerification = async () => {
    setError(null);
    setInfoMsg(null);
    setResending(true);
    const res = await resendVerificationEmail();
    setResending(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setInfoMsg('Email verifikasi dikirim ulang. Klik tautannya, lalu tekan "Saya sudah verifikasi".');
  };

  const handleRefreshVerification = async () => {
    setError(null);
    setInfoMsg(null);
    setRefreshing(true);
    const res = await refreshAuthUser();
    setRefreshing(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    if (!res.verified) {
      setError('Email belum diverifikasi. Buka tautan di email Anda terlebih dahulu.');
    }
  };

  /**
   * Jalan keluar bila email salah ketik atau kotak masuk tak bisa diakses:
   * sesi Supabase ditutup, halaman kembali ke formulir masuk.
   */
  const handleSignOut = async () => {
    setError(null);
    setInfoMsg(null);
    setSigningOut(true);
    await logout();
    setSigningOut(false);
  };

  return (
    <div className="relative min-h-screen w-full bg-[#F4F7FB] flex items-center justify-center p-3 sm:p-6 lg:p-8">
      <StarryBackdrop />
      <main className="relative z-10 w-full max-w-5xl mx-auto space-y-3">
        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            onClick={toggleChristmasTheme}
            aria-pressed={christmasTheme}
            aria-label="Aktifkan atau matikan Tema Natal"
            className={`h-9 px-3.5 rounded-full border text-xs font-extrabold shadow-xs inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              christmasTheme
                ? 'bg-emerald-50 border-emerald-300 text-emerald-900 hover:border-emerald-500'
                : 'bg-white/95 border-slate-200 text-[#0B2453] hover:border-[#C69214]'
            }`}
          >
            <TreePine
              className={`w-3.5 h-3.5 ${christmasTheme ? 'text-emerald-700' : 'text-slate-500'}`}
            />
            <span>{christmasTheme ? 'Tema Natal: Aktif' : 'Tema Natal'}</span>
          </button>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Ganti Light Mode atau Night Mode"
            className="h-9 px-3.5 rounded-full bg-white/95 border border-slate-200 text-xs font-extrabold text-[#0B2453] shadow-xs inline-flex items-center gap-1.5 hover:border-[#C69214] transition-colors cursor-pointer"
          >
            {theme === 'dark' ? (
              <Moon className="w-3.5 h-3.5 text-[#C69214]" />
            ) : (
              <Sun className="w-3.5 h-3.5 text-[#C69214]" />
            )}
            <span>{theme === 'dark' ? 'Night Mode' : 'Light Mode'}</span>
          </button>
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-stretch">
          <section className="relative overflow-hidden lg:col-span-7 rounded-3xl bg-gradient-to-br from-[#0B2453] via-[#12305F] to-[#0B2453] text-white p-7 sm:p-9 flex flex-col justify-between gap-8 shadow-xl">
            <div className="relative z-10 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <SbumFullLogo className="items-start" onDark />
                {christmasTheme && (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300/35 bg-emerald-500/20 px-3 py-1 text-[11px] font-extrabold text-[#A7F3D0]">
                    <Snowflake className="w-3.5 h-3.5 text-sky-200 shrink-0" />
                    <span>Selamat Natal</span>
                  </span>
                )}
              </div>
              <div className="space-y-2">
                <h1 className="text-2xl sm:text-3xl font-extrabold leading-tight">
                  Absensi &amp; HRIS Terpadu
                </h1>
                <p className="text-sm text-white/70 max-w-md">
                  Presensi GPS + kamera live ber-watermark, QR pos/area, dan pengelolaan HR
                  dalam satu aplikasi untuk PT Sinar Bunga Mas.
                </p>
              </div>
            </div>

            <ul className={`relative z-10 space-y-3 text-sm ${christmasTheme ? 'pr-24 sm:pr-44' : ''}`}>
              <li className="flex items-start gap-3">
                <ShieldCheck className="w-4 h-4 mt-0.5 text-[#C69214] shrink-0" />
                <span className="text-white/80">Data karyawan &amp; absensi terpusat di Supabase.</span>
              </li>
              <li className="flex items-start gap-3">
                <KeyRound className="w-4 h-4 mt-0.5 text-[#C69214] shrink-0" />
                <span className="text-white/80">Satu akun email untuk Admin HRD, Supervisor, dan Karyawan.</span>
              </li>
              <li className="flex items-start gap-3">
                <Zap className="w-4 h-4 mt-0.5 text-[#C69214] shrink-0" />
                <span className="text-white/80">Pengajuan izin, lembur, dan tukar shift langsung disetujui atasan.</span>
              </li>
            </ul>

            <div className={`relative z-10 space-y-2.5 ${christmasTheme ? 'pr-28 sm:pr-44' : ''}`}>
              <div className="text-[11px] text-white/60">
                PT Sinar Bunga Mas &bull; One Stop Business Services
              </div>
              <AppVersionBadge onDark />
            </div>

            {christmasTheme && (
              <ChristmasTree
                variant="hero"
                className="absolute -bottom-1 right-2 sm:right-5 w-32 sm:w-44 lg:w-48 opacity-95"
              />
            )}
          </section>

          {/* Auth card */}
          <section className="lg:col-span-5 rounded-3xl bg-white p-6 sm:p-8 shadow-xl border border-slate-100 flex flex-col">
            {accountDisabledNotice && accountDisabledNotice !== error && (
              <div className="mb-5">
                <Banner tone="error" text={accountDisabledNotice} />
              </div>
            )}
            {needsEmailVerification && firebaseUser ? (
              <div className="space-y-5">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center">
                    <Mail className="w-5 h-5 text-amber-700" />
                  </div>
                  <div>
                    <h2 className="text-lg font-extrabold text-[#0B2453]">Verifikasi Email</h2>
                    <p className="text-xs text-slate-500 truncate max-w-[220px]">{firebaseUser.email}</p>
                  </div>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Akun Anda terdaftar. Buka tautan verifikasi yang dikirim ke email tersebut,
                  lalu tekan tombol di bawah untuk masuk.
                </p>
                {error && <Banner tone="error" text={error} />}
                {infoMsg && <Banner tone="info" text={infoMsg} />}
                <button
                  type="button"
                  onClick={() => void handleRefreshVerification()}
                  disabled={refreshing}
                  className="w-full h-11 rounded-xl bg-[#0B2453] text-white text-sm font-bold hover:bg-[#143470] disabled:opacity-60 cursor-pointer"
                >
                  {refreshing ? 'Memeriksa...' : 'Saya sudah verifikasi'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleResendVerification()}
                  disabled={resending}
                  className="w-full h-11 rounded-xl border border-slate-200 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 cursor-pointer flex items-center justify-center gap-2"
                >
                  <RefreshCw className={`w-4 h-4 ${resending ? 'animate-spin' : ''}`} />
                  {resending ? 'Mengirim...' : 'Kirim ulang email verifikasi'}
                </button>
                <div className="pt-3 border-t border-slate-100 space-y-2">
                  <p className="text-[11px] text-slate-400">
                    Email salah atau kotak masuk tidak bisa dibuka? Keluar lalu masuk dengan akun
                    lain.
                  </p>
                  <button
                    type="button"
                    onClick={() => void handleSignOut()}
                    disabled={signingOut}
                    className="w-full h-10 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-60 cursor-pointer flex items-center justify-center gap-2"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    {signingOut ? 'Keluar...' : 'Keluar (ganti akun)'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-5">
                <div>
                  <h2 className="text-lg font-extrabold text-[#0B2453]">Masuk Aplikasi</h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Pilih akun Anda di daftar, atau isi email dan kata sandi di bawahnya.
                  </p>
                </div>

                {error && <Banner tone="error" text={error} />}
                {infoMsg && <Banner tone="info" text={infoMsg} />}

                <div className="space-y-3 rounded-2xl border border-[#C69214]/40 bg-amber-50/70 p-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2">
                      <Zap className="w-4 h-4 mt-0.5 text-[#C69214] shrink-0" />
                      <div>
                        <div className="text-xs font-extrabold text-[#0B2453]">
                          {listFromDatabase
                            ? 'Pilih akun Anda'
                            : usingDemoFallback
                              ? 'Daftar akun demo (bukan dari database)'
                              : 'Masuk dengan email & kata sandi'}
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          {listFromDatabase
                            ? `Daftar akun dibaca dari database — ${cards.length} akun yang ada. Akun @${DEMO_EMAIL_DOMAIN} langsung masuk; akun lain mengisi email lalu meminta kata sandi.`
                            : usingDemoFallback
                              ? 'Cadangan dari berkas aplikasi, bukan isi tabel employees. Jangan dipakai untuk menilai siapa yang masih aktif atau sudah keluar.'
                              : 'Daftar akun dari database belum terbaca, jadi tidak ada kartu akun yang ditampilkan. Isi email dan kata sandi di bawah.'}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void loadDirectory()}
                      disabled={directoryLoading}
                      aria-label="Muat ulang daftar akun dari database"
                      title="Muat ulang daftar akun dari database"
                      className="shrink-0 h-8 w-8 rounded-full bg-white border border-slate-200 text-slate-500 hover:border-[#C69214] hover:text-[#0B2453] disabled:opacity-50 cursor-pointer inline-flex items-center justify-center"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${directoryLoading ? 'animate-spin' : ''}`} />
                    </button>
                  </div>

                  {directoryError && !directoryLoading && (
                    <Banner
                      tone="error"
                      text={`Daftar akun tidak bisa dibaca dari database (${directoryError}). ${loginDirectoryErrorHint(directoryError)} Kartu akun sengaja tidak ditampilkan supaya tidak ada nama yang tidak ada di database.`}
                    />
                  )}

                  {!directoryLoading && !listFromDatabase && (
                    <p className="text-[11px] text-slate-500">
                      {usingDemoFallback ? (
                        <button
                          type="button"
                          onClick={() => setShowDemoFallback(false)}
                          className="font-bold text-[#0B2453] underline cursor-pointer"
                        >
                          Sembunyikan daftar akun demo
                        </button>
                      ) : (
                        <>
                          Butuh akun demo untuk mencoba aplikasi?{' '}
                          <button
                            type="button"
                            onClick={() => setShowDemoFallback(true)}
                            className="font-bold text-[#0B2453] underline cursor-pointer"
                          >
                            Tampilkan daftar akun demo (bukan dari database)
                          </button>
                        </>
                      )}
                    </p>
                  )}

                  {directoryLoading ? (
                    <div className="rounded-xl border border-dashed border-slate-200 bg-white/80 px-3 py-6 text-xs text-slate-500 flex items-center justify-center gap-2">
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      Membaca daftar akun dari database...
                    </div>
                  ) : cards.length === 0 ? (
                    listFromDatabase ? (
                      <div className="rounded-xl border border-dashed border-slate-200 bg-white/80 px-3 py-6 text-center text-xs text-slate-500">
                        Belum ada akun di database. Buat akun HRD pertama dengan
                        supabase/20-bootstrap-admin.sql, lalu muat ulang daftar ini.
                      </div>
                    ) : null
                  ) : (
                    <>
                      <div>
                        <label htmlFor="login-user-search" className="sr-only">
                          Cari user
                        </label>
                        <div className="relative">
                          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            id="login-user-search"
                            type="text"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            placeholder="Cari nama, NIK, jabatan, atau divisi..."
                            className="w-full h-10 rounded-xl border border-slate-200 bg-white pl-9 pr-9 text-xs text-[#0B2453] focus:border-[#0B2453] focus:outline-none"
                          />
                          {searchQuery && (
                            <button
                              type="button"
                              onClick={() => setSearchQuery('')}
                              aria-label="Hapus pencarian user"
                              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => setDemoRole('all')}
                          className={`h-8 px-3 rounded-full text-[11px] font-bold border transition-colors cursor-pointer ${
                            demoRole === 'all'
                              ? 'bg-[#0B2453] text-white border-[#0B2453]'
                              : 'bg-white text-[#0B2453] border-slate-200 hover:border-[#C69214]'
                          }`}
                        >
                          Semua ({cards.length})
                        </button>
                        {DEMO_ROLE_ORDER.map((role) => (
                          <button
                            key={role}
                            type="button"
                            onClick={() => setDemoRole(role)}
                            className={`h-8 px-3 rounded-full text-[11px] font-bold border transition-colors cursor-pointer ${
                              demoRole === role
                                ? 'bg-[#0B2453] text-white border-[#0B2453]'
                                : 'bg-white text-[#0B2453] border-slate-200 hover:border-[#C69214]'
                            }`}
                          >
                            {DEMO_ROLE_LABELS[role]} (
                            {cards.filter((account) => account.role === role).length})
                          </button>
                        ))}
                      </div>

                      {missingLoginCount > 0 && (
                        <div className="rounded-xl border border-amber-200 bg-amber-50/80 px-3 py-2 text-[11px] leading-relaxed text-amber-900">
                          <span className="font-extrabold">
                            {missingLoginCount} dari {cards.length} akun belum punya akun login
                          </span>{' '}
                          (badge kuning): barisnya ada di tabel employees, tetapi emailnya belum
                          terdaftar di Authentication → Users, jadi kartu itu tidak bisa dipakai
                          masuk. Buat akun loginnya di Authentication → Users, atau tempel isi
                          tmp/seed/akun-sc50.sql (sandi DemoSbe2026!) di Supabase SQL Editor lalu
                          tekan Run, kemudian tekan tombol muat ulang di sini.
                        </div>
                      )}

                      {filteredAccounts.length === 0 ? (
                        <div className="rounded-xl border border-dashed border-slate-200 bg-white/80 px-3 py-6 text-center text-xs text-slate-500">
                          User tidak ditemukan untuk &ldquo;{searchQuery.trim()}&rdquo;.
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-80 overflow-y-auto pr-1">
                          {filteredAccounts.map((account) => (
                            <button
                              key={account.email}
                              type="button"
                              onClick={() => void handleCardLogin(account)}
                              disabled={Boolean(cardBusy || manualBusy)}
                              title={
                                account.hasLogin
                                  ? account.active
                                    ? account.email
                                    : `${account.email} (nonaktif)`
                                  : `${account.email} — belum punya akun login`
                              }
                              className={`text-left rounded-xl border px-3 py-2 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${
                                !account.hasLogin
                                  ? 'border-amber-200/80 bg-amber-50/60 hover:border-amber-300'
                                  : account.active
                                    ? 'border-slate-200 bg-white hover:border-[#C69214] hover:bg-amber-50/60'
                                    : 'border-rose-200/80 bg-rose-50/40 hover:border-rose-300'
                              }`}
                            >
                              <span className="flex items-center justify-between gap-1.5">
                                <span className="text-[11px] font-bold text-[#0B2453] truncate">
                                  {cardBusy === account.email ? 'Masuk…' : account.name}
                                </span>
                                {loginBadgeLabel(account) && (
                                  <span
                                    className={`shrink-0 text-[9px] font-extrabold px-1.5 py-0.5 rounded-full ${
                                      account.hasLogin
                                        ? 'bg-rose-100 text-rose-700'
                                        : 'bg-amber-100 text-amber-800'
                                    }`}
                                  >
                                    {loginBadgeLabel(account)}
                                  </span>
                                )}
                              </span>
                              <span className="block text-[10px] text-slate-500 truncate">
                                {[account.position, account.division, account.nik]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </div>

                <form onSubmit={(event) => void handleManualLogin(event)} className="space-y-3">
                  <div>
                    <label
                      htmlFor="login-email"
                      className="block text-[11px] font-bold text-[#0B2453] mb-1"
                    >
                      Email
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="login-email"
                        type="email"
                        required
                        autoComplete="username"
                        value={email}
                        onChange={(event) => setEmail(event.target.value)}
                        placeholder="nama@perusahaan.co.id"
                        className="w-full h-10 rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-xs text-[#0B2453] focus:border-[#0B2453] focus:outline-none"
                      />
                    </div>
                  </div>
                  <div>
                    <label
                      htmlFor="login-password"
                      className="block text-[11px] font-bold text-[#0B2453] mb-1"
                    >
                      Kata sandi
                    </label>
                    <div className="relative">
                      <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="login-password"
                        ref={passwordRef}
                        type="password"
                        required
                        autoComplete="current-password"
                        value={password}
                        onChange={(event) => setPassword(event.target.value)}
                        placeholder="Kata sandi akun"
                        className="w-full h-10 rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-xs text-[#0B2453] focus:border-[#0B2453] focus:outline-none"
                      />
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={manualBusy}
                    className="w-full h-11 rounded-xl bg-[#0B2453] text-white text-sm font-bold hover:bg-[#143470] disabled:opacity-60 cursor-pointer"
                  >
                    {manualBusy ? 'Masuk...' : 'Masuk'}
                  </button>
                </form>

                <div className="pt-3 border-t border-slate-100 text-[11px] text-slate-400">
                  Aplikasi demo memakai proyek Supabase dan Cloudflare terpisah dari aplikasi
                  produksi. Kartu akun mengikuti isi tabel <code>employees</code>; NIK dan data
                  pribadi lain tidak dibuka ke halaman login.
                </div>
              </div>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}

function Banner({ tone, text }: { tone: 'error' | 'info'; text: string }) {
  const isError = tone === 'error';
  return (
    <div
      className={`rounded-xl border px-3.5 py-2.5 text-xs font-semibold flex items-start gap-2 ${
        isError
          ? 'bg-red-50 border-red-200 text-red-700'
          : 'bg-emerald-50 border-emerald-200 text-emerald-800'
      }`}
    >
      <CheckCircle2 className={`w-4 h-4 shrink-0 ${isError ? 'hidden' : ''}`} />
      <span>{text}</span>
    </div>
  );
}
