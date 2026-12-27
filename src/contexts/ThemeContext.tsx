'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ThemeMode } from '@/types/hris';

const LOCAL_THEME_KEY = 'sbum_theme_v1';
const LOCAL_CHRISTMAS_KEY = 'sbum_christmas_theme_v1';
const LOCAL_STAR_DENSITY_KEY = 'sbum_star_density_v1';
const LOCAL_CARD_OPACITY_KEY = 'sbum_card_opacity_v1';
const LOCAL_BG_STRENGTH_KEY = 'sbum_bg_strength_v1';
const LOCAL_GLASS_BLUR_KEY = 'sbum_glass_blur_v2';

const STAR_DENSITY_DEFAULT = 50;
const CARD_OPACITY_DEFAULT = 100;
const BG_STRENGTH_DEFAULT = 100;
const GLASS_BLUR_DEFAULT = 0;
const GLASS_BLUR_MAX = 40;

function clampPercent(value: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(100, Math.max(1, Math.round(value)));
}

function clampGlassBlur(value: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(GLASS_BLUR_MAX, Math.max(0, Math.round(value)));
}

function loadStoredTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'dark';
  try {
    const raw = window.localStorage.getItem(LOCAL_THEME_KEY);
    if (raw === 'light') return 'light';
    if (raw === 'dark' || raw === 'starlight') return 'dark';
  } catch {
    // ignore
  }
  return 'dark';
}

function loadStoredChristmasTheme(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(LOCAL_CHRISTMAS_KEY);
    if (raw === '0' || raw === 'false') return false;
    if (raw === '1' || raw === 'true') return true;
  } catch {
    // ignore
  }
  return true;
}

function loadStoredPercent(key: string, fallback: number): number {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null) return fallback;
    return clampPercent(Number(raw), fallback);
  } catch {
    return fallback;
  }
}

function loadStoredGlassBlur(): number {
  if (typeof window === 'undefined') return GLASS_BLUR_DEFAULT;
  try {
    const raw = window.localStorage.getItem(LOCAL_GLASS_BLUR_KEY);
    if (raw === null) return GLASS_BLUR_DEFAULT;
    return clampGlassBlur(Number(raw), GLASS_BLUR_DEFAULT);
  } catch {
    return GLASS_BLUR_DEFAULT;
  }
}

export interface ThemeContextValue {
  theme: ThemeMode;
  setTheme: (mode: ThemeMode) => void;
  toggleTheme: () => void;
  christmasTheme: boolean;
  setChristmasTheme: (enabled: boolean) => void;
  toggleChristmasTheme: () => void;
  starDensity: number;
  setStarDensity: (value: number) => void;
  cardOpacity: number;
  setCardOpacity: (value: number) => void;
  glassBlur: number;
  setGlassBlur: (value: number) => void;
  bgStrength: number;
  setBgStrength: (value: number) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<ThemeMode>(() => loadStoredTheme());
  const [christmasTheme, setChristmasThemeState] = useState<boolean>(() => loadStoredChristmasTheme());
  const [starDensity, setStarDensityState] = useState<number>(() =>
    loadStoredPercent(LOCAL_STAR_DENSITY_KEY, STAR_DENSITY_DEFAULT)
  );
  const [cardOpacity, setCardOpacityState] = useState<number>(() =>
    loadStoredPercent(LOCAL_CARD_OPACITY_KEY, CARD_OPACITY_DEFAULT)
  );
  const [glassBlur, setGlassBlurState] = useState<number>(() => loadStoredGlassBlur());
  const [bgStrength, setBgStrengthState] = useState<number>(() =>
    loadStoredPercent(LOCAL_BG_STRENGTH_KEY, BG_STRENGTH_DEFAULT)
  );

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', theme === 'dark');
    root.classList.remove('starlight');
    root.style.colorScheme = theme === 'light' ? 'light' : 'dark';
    try {
      window.localStorage.setItem(LOCAL_THEME_KEY, theme);
    } catch {
      // ignore
    }
  }, [theme]);

  useEffect(() => {
    document.documentElement.classList.toggle('christmas', christmasTheme);
    try {
      window.localStorage.setItem(LOCAL_CHRISTMAS_KEY, christmasTheme ? '1' : '0');
    } catch {
      // ignore
    }
  }, [christmasTheme]);

  useEffect(() => {
    try {
      window.localStorage.setItem(LOCAL_STAR_DENSITY_KEY, String(starDensity));
      window.localStorage.setItem(LOCAL_CARD_OPACITY_KEY, String(cardOpacity));
      window.localStorage.setItem(LOCAL_BG_STRENGTH_KEY, String(bgStrength));
      window.localStorage.setItem(LOCAL_GLASS_BLUR_KEY, String(glassBlur));
    } catch {
      // ignore
    }
  }, [starDensity, cardOpacity, bgStrength, glassBlur]);

  useEffect(() => {
    document.documentElement.style.setProperty('--sbm-card-opacity', String(cardOpacity / 100));
  }, [cardOpacity]);

  useEffect(() => {
    document.documentElement.style.setProperty('--sbm-glass-blur', `${glassBlur}px`);
    document.documentElement.style.setProperty('--sbm-frost-level', String(glassBlur / GLASS_BLUR_MAX));
  }, [glassBlur]);

  useEffect(() => {
    document.documentElement.style.setProperty('--sbm-bg-strength', String(bgStrength / 100));
  }, [bgStrength]);

  const setTheme = useCallback((mode: ThemeMode) => setThemeState(mode), []);
  const toggleTheme = useCallback(
    () => setThemeState((prev) => (prev === 'light' ? 'dark' : 'light')),
    []
  );
  const setChristmasTheme = useCallback((enabled: boolean) => setChristmasThemeState(enabled), []);
  const toggleChristmasTheme = useCallback(() => setChristmasThemeState((prev) => !prev), []);
  const setStarDensity = useCallback((value: number) => {
    setStarDensityState((prev) => clampPercent(value, prev));
  }, []);
  const setCardOpacity = useCallback((value: number) => {
    setCardOpacityState((prev) => clampPercent(value, prev));
  }, []);
  const setGlassBlur = useCallback((value: number) => {
    setGlassBlurState((prev) => clampGlassBlur(value, prev));
  }, []);
  const setBgStrength = useCallback((value: number) => {
    setBgStrengthState((prev) => clampPercent(value, prev));
  }, []);

  const value = useMemo<ThemeContextValue>(
    () => ({
      theme,
      setTheme,
      toggleTheme,
      christmasTheme,
      setChristmasTheme,
      toggleChristmasTheme,
      starDensity,
      setStarDensity,
      cardOpacity,
      setCardOpacity,
      glassBlur,
      setGlassBlur,
      bgStrength,
      setBgStrength,
    }),
    [
      theme,
      setTheme,
      toggleTheme,
      christmasTheme,
      setChristmasTheme,
      toggleChristmasTheme,
      starDensity,
      setStarDensity,
      cardOpacity,
      setCardOpacity,
      glassBlur,
      setGlassBlur,
      bgStrength,
      setBgStrength,
    ]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme harus digunakan di dalam ThemeProvider');
  return ctx;
}
