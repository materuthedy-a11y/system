'use client';

import { useEffect } from 'react';

const THEME_COLORS = {
  light: '#f0f2ee',
  dark: '#141519',
  glass: '#0b0d10',
} as const;

/** Keep browser and installed-PWA chrome aligned with the user's app theme. */
export function PwaThemeColor() {
  useEffect(() => {
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (!meta) return;

    const syncThemeColor = () => {
      const root = document.documentElement;
      const isPhoto = root.dataset.photoTheme === 'true';
      const isDark = root.classList.contains('dark');
      meta.content = isPhoto ? THEME_COLORS.glass : isDark ? THEME_COLORS.dark : THEME_COLORS.light;
      document.documentElement.style.colorScheme = isDark ? 'dark' : 'light';
    };

    syncThemeColor();
    const observer = new MutationObserver(syncThemeColor);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'data-photo-theme'],
    });

    return () => observer.disconnect();
  }, []);

  return null;
}
