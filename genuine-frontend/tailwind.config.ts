import type { Config } from 'tailwindcss';
import defaultTheme from 'tailwindcss/defaultTheme';

const config: Config = {
  darkMode: ['class'],
  content: [
    './pages/**/*.{js,ts,jsx,tsx,mdx}',
    './components/**/*.{js,ts,jsx,tsx,mdx}',
    './app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    container: {
      center: true,
      padding: '2rem',
      screens: {
        '2xl': '1400px',
      },
    },
    extend: {
      colors: {
        // Semantic colors resolve to the CSS custom properties defined in
        // app/globals.css (:root = light, html.dark = dark, photo-glass
        // inherits dark). Prefer these utilities or var(--token) in new code
        // over hardcoded hex so all three themes stay correct.
        border: 'var(--border-2)',
        input: 'var(--border-2)',
        ring: 'var(--accent)',
        background: 'var(--surface-0)',
        foreground: 'var(--text-1)',
        primary: {
          DEFAULT: 'var(--brand-charcoal)',
          foreground: '#FFFFFF',
          dark: 'var(--surface-3)',
          light: 'var(--surface-2)',
        },
        accent: {
          DEFAULT: 'var(--accent)',
          foreground: 'var(--on-accent)',
          light: 'var(--accent-soft)',
          dark: 'var(--accent-strong)',
        },
        success: {
          DEFAULT: 'var(--success)',
          foreground: '#FFFFFF',
          light: 'var(--success)',
          dark: 'var(--success)',
        },
        warning: {
          DEFAULT: 'var(--warning)',
          foreground: '#FFFFFF',
          light: 'var(--warning)',
          dark: 'var(--warning)',
        },
        destructive: {
          DEFAULT: 'var(--danger)',
          foreground: '#FFFFFF',
        },
        muted: {
          DEFAULT: 'var(--surface-2)',
          foreground: 'var(--text-3)',
        },
        card: {
          DEFAULT: 'var(--surface-1)',
          foreground: 'var(--text-1)',
        },
        secondary: {
          DEFAULT: 'var(--surface-3)',
          foreground: 'var(--text-1)',
        },
      },
      borderRadius: {
        lg: 'var(--radius)',
        md: 'calc(var(--radius) - 2px)',
        sm: 'calc(var(--radius) - 4px)',
      },
      fontFamily: {
        sans: ['var(--font-sans)', ...defaultTheme.fontFamily.sans],
      },
      keyframes: {
        'accordion-down': {
          from: { height: '0' },
          to: { height: 'var(--radix-accordion-content-height)' },
        },
        'accordion-up': {
          from: { height: 'var(--radix-accordion-content-height)' },
          to: { height: '0' },
        },
        'slide-in': {
          from: { transform: 'translateX(-100%)' },
          to: { transform: 'translateX(0)' },
        },
      },
      animation: {
        'accordion-down': 'accordion-down 0.2s ease-out',
        'accordion-up': 'accordion-up 0.2s ease-out',
        'slide-in': 'slide-in 0.3s ease-out',
      },
    },
  },
  plugins: [require('tailwindcss-animate')],
};

export default config;
