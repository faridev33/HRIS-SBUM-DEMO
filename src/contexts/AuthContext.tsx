'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  type AppAuthUser,
  adoptImplicitSessionFromUrl,
  classifySupabaseAuthError,
  consumeOAuthCallbackErrorFromUrl,
  getAuthRedirectUrl,
  getAuthResetPasswordUrl,
  getSupabaseBrowserClient,
  mapSupabaseAuthError,
  toAppAuthUser,
} from '@/lib/supabase/client';
import {
  UNREGISTERED_ACCOUNT_NOTICE,
  evaluateEmployeeLoginAccess,
  isValidEmailAddress,
} from '@/utils/hrisLogic';
import { BOOTSTRAP_ADMIN_EMAIL } from '@/utils/mediaCompression';
import { reportLoginFailure, trackTelemetry } from '@/utils/telemetry';

export type AuthActionResult<T = void> = Promise<
  (T extends void ? { ok: true } : { ok: true } & T) | { ok: false; error: string }
>;

export interface AuthContextValue {
  authReady: boolean;
  authUser: AppAuthUser | null;
  isSessionSynced: boolean;
  needsEmailVerification: boolean;
  isPasswordRecovery: boolean;
  isBootstrapAdmin: boolean;
  accountDisabledNotice: string | null;
  setAccountDisabledNotice: (msg: string | null) => void;
  loginWithEmail: (email: string, password: string) => AuthActionResult;
  loginWithGoogle: () => AuthActionResult;
  sendResetPassword: (email: string) => AuthActionResult;
  resendVerificationEmail: (email?: string) => AuthActionResult;
  refreshAuthUser: () => AuthActionResult<{ verified: boolean }>;
  changePassword: (newPassword: string) => AuthActionResult;
  completePasswordRecovery: () => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [authUser, setAuthUser] = useState<AppAuthUser | null>(null);
  const [isPasswordRecovery, setIsPasswordRecovery] = useState(false);
  const [accountDisabledNotice, setAccountDisabledNotice] = useState<string | null>(null);

  const verifyingInteractiveLoginRef = useRef(false);

  useEffect(() => {
    const oauthErr = consumeOAuthCallbackErrorFromUrl();
    if (oauthErr) {
      setAccountDisabledNotice(oauthErr);
    }

    const client = getSupabaseBrowserClient();
    if (!client) {
      setAuthReady(true);
      return;
    }

    let mounted = true;
    void adoptImplicitSessionFromUrl()
      .then((callback) => {
        if (!mounted) return null;
        if (callback.error) setAccountDisabledNotice(callback.error);
        if (callback.recovery) setIsPasswordRecovery(true);
        return client.auth.getSession();
      })
      .then((result) => {
        if (!mounted || !result) return;
        if (verifyingInteractiveLoginRef.current) return;
        const { data, error } = result;
        if (error) {
          setAccountDisabledNotice(mapSupabaseAuthError(error));
        }
        setAuthUser(toAppAuthUser(data.session?.user));
        setAuthReady(true);
      })
      .catch((err) => {
        if (!mounted) return;
        console.error('Gagal memulihkan sesi autentikasi:', err);
        setAccountDisabledNotice(mapSupabaseAuthError(err));
        setAuthReady(true);
      });

    const {
      data: { subscription },
    } = client.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') {
        setIsPasswordRecovery(true);
      }
      if (verifyingInteractiveLoginRef.current) return;
      setAuthUser(toAppAuthUser(session?.user));
      setAuthReady(true);
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  const isSessionSynced = Boolean(authUser && authUser.emailVerified);
  const needsEmailVerification = Boolean(authUser && !authUser.emailVerified);
  const isBootstrapAdmin = Boolean(
    isSessionSynced && authUser?.email?.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase()
  );

  const verifyInteractiveSignIn = useCallback(
    async (user: AppAuthUser): Promise<{ ok: true } | { ok: false; error: string }> => {
      if (!user.emailVerified) {
        return { ok: true };
      }
      const isBootstrap = Boolean(
        user.email && user.email.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase()
      );
      if (isBootstrap) {
        return { ok: true };
      }

      const client = getSupabaseBrowserClient();
      if (!client) {
        return { ok: false, error: 'Supabase belum dikonfigurasi.' };
      }

      try {
        const { data, error } = await client
          .from('employees')
          .select('uid, is_active, name')
          .eq('uid', user.uid)
          .maybeSingle();

        if (error) {
          await client.auth.signOut().catch(() => undefined);
          return {
            ok: false,
            error:
              error.code === '42501'
                ? UNREGISTERED_ACCOUNT_NOTICE
                : 'Gagal memverifikasi keanggotaan akun di server HRD. Periksa koneksi internet Anda lalu coba lagi.',
          };
        }

        const empData = data
          ? {
              active: Boolean(data.is_active),
              name: typeof data.name === 'string' ? data.name : '',
            }
          : null;

        const decision = evaluateEmployeeLoginAccess({
          emailVerified: user.emailVerified,
          isBootstrapAdmin: false,
          employeeRecord: empData,
        });

        if (!decision.allowed) {
          await client.auth.signOut().catch(() => undefined);
          return { ok: false, error: decision.message };
        }
        return { ok: true };
      } catch {
        await client.auth.signOut().catch(() => undefined);
        return {
          ok: false,
          error:
            'Gagal memverifikasi keanggotaan akun di server HRD. Periksa koneksi internet Anda lalu coba lagi.',
        };
      }
    },
    []
  );

  const loginWithEmail: AuthContextValue['loginWithEmail'] = useCallback(
    async (email, password) => {
      const cleanEmail = email.trim().toLowerCase();
      if (!cleanEmail) {
        return { ok: false, error: 'Masukkan email atau username Anda.' };
      }
      if (!password) {
        return { ok: false, error: 'Kata sandi wajib diisi.' };
      }
      const client = getSupabaseBrowserClient();
      if (!client) {
        return { ok: false, error: 'Supabase belum dikonfigurasi.' };
      }

      verifyingInteractiveLoginRef.current = true;
      try {
        setAccountDisabledNotice(null);
        const { data, error } = await client.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });
        if (error || !data.user) {
          const failure = classifySupabaseAuthError(error);
          void reportLoginFailure(failure.code, cleanEmail);
          return { ok: false, error: failure.message };
        }
        const appUser = toAppAuthUser(data.user);
        if (!appUser) {
          return { ok: false, error: 'Gagal membaca sesi pengguna.' };
        }
        const verified = await verifyInteractiveSignIn(appUser);
        if (verified.ok) {
          trackTelemetry('auth_login_ok', { payload: { method: 'password' } });
        }
        return verified;
      } catch (err) {
        const failure = classifySupabaseAuthError(err);
        void reportLoginFailure(failure.code, cleanEmail);
        return { ok: false, error: failure.message };
      } finally {
        verifyingInteractiveLoginRef.current = false;
        const { data } = await client.auth.getSession();
        setAuthUser(toAppAuthUser(data.session?.user));
        setAuthReady(true);
      }
    },
    [verifyInteractiveSignIn]
  );

  const loginWithGoogle: AuthContextValue['loginWithGoogle'] = useCallback(async () => {
    const client = getSupabaseBrowserClient();
    if (!client) {
      return { ok: false, error: 'Supabase belum dikonfigurasi.' };
    }
    try {
      setAccountDisabledNotice(null);
      const { error } = await client.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: getAuthRedirectUrl(),
          queryParams: { prompt: 'select_account' },
        },
      });
      if (error) {
        return { ok: false, error: mapSupabaseAuthError(error) };
      }
      return { ok: true };
    } catch (err) {
      return { ok: false, error: mapSupabaseAuthError(err) };
    }
  }, []);

  const sendResetPassword: AuthContextValue['sendResetPassword'] = useCallback(async (email) => {
    const cleanEmail = email.trim();
    if (!isValidEmailAddress(cleanEmail)) {
      return { ok: false, error: 'Masukkan alamat email yang terdaftar untuk reset kata sandi.' };
    }
    const client = getSupabaseBrowserClient();
    if (!client) {
      return { ok: false, error: 'Supabase belum dikonfigurasi.' };
    }
    try {
      const { error } = await client.auth.resetPasswordForEmail(cleanEmail, {
        redirectTo: getAuthResetPasswordUrl(),
      });
      if (error) return { ok: false, error: mapSupabaseAuthError(error) };
      return { ok: true };
    } catch (err) {
      return { ok: false, error: mapSupabaseAuthError(err) };
    }
  }, []);

  const resendVerificationEmail: AuthContextValue['resendVerificationEmail'] = useCallback(
    async (emailOverride) => {
      const client = getSupabaseBrowserClient();
      const targetEmail = (emailOverride ?? authUser?.email ?? '').trim().toLowerCase();
      if (!client || !targetEmail) {
        return { ok: false, error: 'Sesi atau email akun tidak ditemukan.' };
      }
      try {
        const { error } = await client.auth.resend({
          type: 'signup',
          email: targetEmail,
          options: { emailRedirectTo: getAuthRedirectUrl() },
        });
        if (error) return { ok: false, error: mapSupabaseAuthError(error) };
        return { ok: true };
      } catch (err) {
        return { ok: false, error: mapSupabaseAuthError(err) };
      }
    },
    [authUser?.email]
  );

  const refreshAuthUser: AuthContextValue['refreshAuthUser'] = useCallback(async () => {
    const client = getSupabaseBrowserClient();
    if (!client) return { ok: false, error: 'Sesi akun tidak ditemukan.' };
    try {
      const { data, error } = await client.auth.getUser();
      if (error || !data.user) return { ok: false, error: mapSupabaseAuthError(error) };
      const updated = toAppAuthUser(data.user);
      setAuthUser(updated);
      return { ok: true, verified: Boolean(updated?.emailVerified) };
    } catch (err) {
      return { ok: false, error: mapSupabaseAuthError(err) };
    }
  }, []);

  const changePassword: AuthContextValue['changePassword'] = useCallback(
    async (newPassword) => {
      const client = getSupabaseBrowserClient();
      if (!client || !authUser) return { ok: false, error: 'Sesi login tidak aktif.' };
      if (newPassword.length < 8) {
        return { ok: false, error: 'Kata sandi baru minimal 8 karakter.' };
      }
      try {
        const { error } = await client.auth.updateUser({ password: newPassword });
        if (error) return { ok: false, error: mapSupabaseAuthError(error) };
        return { ok: true };
      } catch (err) {
        return { ok: false, error: mapSupabaseAuthError(err) };
      }
    },
    [authUser]
  );

  const completePasswordRecovery = useCallback(() => {
    setIsPasswordRecovery(false);
    if (typeof window !== 'undefined' && window.location.pathname.startsWith('/reset-password')) {
      try {
        window.history.replaceState({}, document.title, '/');
      } catch {
        // ignore
      }
    }
  }, []);

  const logout = useCallback(async () => {
    setIsPasswordRecovery(false);
    const client = getSupabaseBrowserClient();
    if (client) {
      try {
        await client.auth.signOut();
      } catch (err) {
        console.warn('Supabase signOut gagal; sesi lokal tetap diakhiri:', err);
        setAuthUser(null);
        setAuthReady(true);
      }
    } else {
      setAuthUser(null);
      setAuthReady(true);
    }
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      authReady,
      authUser,
      isSessionSynced,
      needsEmailVerification,
      isPasswordRecovery,
      isBootstrapAdmin,
      accountDisabledNotice,
      setAccountDisabledNotice,
      loginWithEmail,
      loginWithGoogle,
      sendResetPassword,
      resendVerificationEmail,
      refreshAuthUser,
      changePassword,
      completePasswordRecovery,
      logout,
    }),
    [
      authReady,
      authUser,
      isSessionSynced,
      needsEmailVerification,
      isPasswordRecovery,
      isBootstrapAdmin,
      accountDisabledNotice,
      loginWithEmail,
      loginWithGoogle,
      sendResetPassword,
      resendVerificationEmail,
      refreshAuthUser,
      changePassword,
      completePasswordRecovery,
      logout,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth harus digunakan di dalam AuthProvider');
  return ctx;
}
