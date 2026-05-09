import type { Config } from 'tailwindcss';

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        bg: {
          0: 'var(--bg-0)',
          1: 'var(--bg-1)',
          2: 'var(--bg-2)',
          3: 'var(--bg-3)',
        },
        line: {
          DEFAULT: 'var(--line)',
          2: 'var(--line-2)',
        },
        fg: {
          DEFAULT: 'var(--fg)',
          2: 'var(--fg-2)',
          3: 'var(--fg-3)',
        },
        ok: 'var(--ok)',
        'ok-dim': 'var(--ok-dim)',
        warn: 'var(--warn)',
        'warn-dim': 'var(--warn-dim)',
        err: 'var(--err)',
        'err-dim': 'var(--err-dim)',
        info: 'var(--info)',
        'info-dim': 'var(--info-dim)',
        accent: 'var(--accent)',
      },
      fontFamily: {
        sans: ['Inter Tight', 'Inter', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'IBM Plex Mono', 'ui-monospace', 'monospace'],
      },
      letterSpacing: {
        'tight-1': '-0.01em',
        'tight-2': '-0.02em',
        'tight-3': '-0.03em',
        wide: '0.06em',
      },
      fontSize: {
        display: ['56px', { lineHeight: '1.04', letterSpacing: '-0.03em' }],
        h1: ['32px', { lineHeight: '1.12', letterSpacing: '-0.02em' }],
        h2: ['20px', { lineHeight: '1.25', letterSpacing: '-0.01em' }],
        body: ['15px', { lineHeight: '1.55' }],
        small: ['13px', { lineHeight: '1.45' }],
        mono: ['13px', { lineHeight: '1.5' }],
        micro: ['11px', { lineHeight: '1.3', letterSpacing: '0.06em' }],
      },
      maxWidth: {
        prose: '64ch',
        page: '1180px',
      },
      animation: {
        'beacon-pulse': 'beacon-pulse 1.6s cubic-bezier(0.4, 0, 0.6, 1) infinite',
      },
      keyframes: {
        'beacon-pulse': {
          '0%, 100%': { boxShadow: '0 0 0 0 var(--pulse, var(--ok-dim))' },
          '50%': { boxShadow: '0 0 0 6px transparent' },
        },
      },
    },
  },
  plugins: [],
} satisfies Config;
