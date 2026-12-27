'use client';

export const PWA_SERVICE_WORKER_PATH = '/sw.js';

export function registerServiceWorker(): void {
  if (process.env.NODE_ENV !== 'production') return;
  if (typeof window === 'undefined') return;
  if (!('serviceWorker' in navigator)) return;

  const register = () => {
    void navigator.serviceWorker.register(PWA_SERVICE_WORKER_PATH, { scope: '/' }).catch((error) => {
      console.warn('[pwa] Service worker gagal didaftarkan:', error);
    });
  };

  if (document.readyState === 'complete') {
    register();
  } else {
    window.addEventListener('load', register, { once: true });
  }
}
