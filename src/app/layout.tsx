import type { Metadata, Viewport } from 'next';
import { JetBrains_Mono, Plus_Jakarta_Sans } from 'next/font/google';
import { headers } from 'next/headers';
import Script from 'next/script';
import { AppProviders } from '@/components/layout/AppProviders';
import './globals.css';

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '800'],
  variable: '--font-sans',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['500', '600', '700'],
  variable: '--font-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'DEMO — Aplikasi Absensi & HRIS PT Sinar Bunga Mas',
  description:
    'Aplikasi DEMO Absensi GPS Kamera Live ber-watermark, QR Pos/Area, dan Sistem HRIS Terpadu PT Sinar Bunga Mas (One Stop Business Services).',
  manifest: '/manifest.webmanifest',
  icons: {
    icon: '/favicon.ico',
    apple: '/icons/apple-touch-icon.png',
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'Presensi SBM',
  },
};

export const viewport: Viewport = {
  themeColor: '#0B2453',
  width: 'device-width',
  initialScale: 1,
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const nonce = (await headers()).get('x-nonce') ?? undefined;

  return (
    <html
      lang="id"
      suppressHydrationWarning
      className={`${plusJakartaSans.variable} ${jetbrainsMono.variable}`}
    >
      <body className="bg-[#F4F7FB] text-slate-900 antialiased">
        <Script src="/theme-init.js" strategy="beforeInteractive" nonce={nonce} />
        <AppProviders>{children}</AppProviders>
      </body>
    </html>
  );
}
