import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import './globals.css';
import { AppToaster } from '@/components/ui/AppToaster';
import { ThemeProvider } from '@/components/providers/ThemeProvider';
import { PWAExperience } from '@/components/pwa/PWAExperience';
import { PwaThemeColor } from '@/components/pwa/PwaThemeColor';

// Self-hosted Inter (SIL Open Font License) — variable woff2, latin subset.
// Bundled in-repo so builds never require a runtime font fetch.
const inter = localFont({
  src: './fonts/InterVariable.woff2',
  variable: '--font-sans',
  display: 'swap',
});

/**
 * Full-screen app: the page is drawn behind the phone's system bars (Android gesture bar, iPhone
 * home indicator), so the app's own colour — light, charcoal or the glass photo — fills the whole
 * screen. Fixed and bottom elements keep clear of the bars with env(safe-area-inset-*).
 */
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export const metadata: Metadata = {
  title: 'Mizania Business Suite',
  applicationName: 'Mizania Business Suite',
  description: 'Rekodi, fuatilia na simamia shughuli za biashara katika sehemu moja.',
  manifest: '/manifest.webmanifest',
  appleWebApp: {
    capable: true,
    title: 'Mizania',
    statusBarStyle: 'default',
  },
  icons: {
    icon: [
      {
        url: '/MIZANIA_BRAND_PACKAGE/logos/png/mizania-app-icon-16x16.png',
        sizes: '16x16',
        type: 'image/png',
      },
      {
        url: '/MIZANIA_BRAND_PACKAGE/logos/png/mizania-app-icon-32x32.png',
        sizes: '32x32',
        type: 'image/png',
      },
    ],
    apple: [
      {
        url: '/MIZANIA_BRAND_PACKAGE/pwa/apple-touch-icon-180x180.png',
        sizes: '180x180',
        type: 'image/png',
      },
    ],
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={inter.variable} suppressHydrationWarning>
      <head>
        <meta name="referrer" content="no-referrer" />
        <meta name="theme-color" content="#f0f2ee" />
      </head>
      <body><ThemeProvider>{children}<PwaThemeColor /><PWAExperience /><AppToaster /></ThemeProvider></body>
    </html>
  );
}
