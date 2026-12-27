import type { Config } from 'tailwindcss';

const rgb = (v: string) => `rgb(var(--${v}) / <alpha-value>)`;

const config: Config = {
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}', './lib/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['var(--font-sans)', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        display: ['var(--font-display)', 'var(--font-sans)', 'ui-sans-serif', 'sans-serif'],
        marker: ['var(--font-marker)', 'ui-rounded', 'cursive'],
        mono: ['var(--font-geist-mono)', 'ui-monospace', 'monospace'],
      },
      colors: {
        // Surfaces and neutrals: graphite, a touch warm, never cream.
        canvas: rgb('canvas'),
        panel: rgb('panel'),
        subtle: rgb('subtle'),
        line: rgb('line'),
        'line-strong': rgb('line-strong'),
        ink: rgb('ink'),
        muted: rgb('muted'),
        faint: rgb('faint'),
        // The highlighter set. Always a fill behind ink text, never text on white.
        lemon: { DEFAULT: rgb('lemon'), soft: rgb('lemon-soft'), deep: rgb('lemon-deep') },
        mint: { DEFAULT: rgb('mint'), soft: rgb('mint-soft') },
        sky: { DEFAULT: rgb('sky'), soft: rgb('sky-soft') },
        lilac: { DEFAULT: rgb('lilac'), soft: rgb('lilac-soft') },
        peach: { DEFAULT: rgb('peach'), soft: rgb('peach-soft') },
        pink: { DEFAULT: rgb('pink'), soft: rgb('pink-soft') },
        // Status.
        success: { DEFAULT: rgb('success'), soft: rgb('success-soft') },
        danger: { DEFAULT: rgb('danger'), soft: rgb('danger-soft') },
      },
      borderRadius: {
        card: '1.125rem',
      },
      boxShadow: {
        xs: '0 1px 0 rgb(20 20 20 / 0.04)',
        card: '0 1px 2px rgb(20 20 20 / 0.05)',
        lift: '0 1px 2px rgb(20 20 20 / 0.05), 0 14px 30px -18px rgb(20 20 20 / 0.35)',
        pop: '0 0 0 1px rgb(20 20 20 / 0.07), 0 18px 40px -12px rgb(20 20 20 / 0.28)',
      },
      fontSize: {
        '2xs': ['0.6875rem', { lineHeight: '1rem' }],
        'display-sm': ['clamp(1.75rem, 3.2vw, 2.25rem)', { lineHeight: '1.05', letterSpacing: '-0.022em' }],
        'display-md': ['clamp(2.25rem, 5vw, 3.5rem)', { lineHeight: '1', letterSpacing: '-0.027em' }],
        'display-lg': ['clamp(2.75rem, 7.4vw, 6.25rem)', { lineHeight: '0.98', letterSpacing: '-0.03em' }],
      },
      keyframes: {
        'fade-in': { from: { opacity: '0' }, to: { opacity: '1' } },
        'slide-up': { from: { opacity: '0', transform: 'translateY(6px)' }, to: { opacity: '1', transform: 'none' } },
        swipe: { from: { backgroundSize: '0% var(--hl-h, 72%)' }, to: { backgroundSize: '100% var(--hl-h, 72%)' } },
        draw: { from: { strokeDashoffset: 'var(--len, 400)' }, to: { strokeDashoffset: '0' } },
        pulse_ring: { '0%': { transform: 'scale(0.8)', opacity: '0.6' }, '100%': { transform: 'scale(2.2)', opacity: '0' } },
        drift: { '0%,100%': { transform: 'translateY(0)' }, '50%': { transform: 'translateY(-6px)' } },
      },
      animation: {
        'fade-in': 'fade-in 160ms ease-out',
        'slide-up': 'slide-up 220ms cubic-bezier(0.2, 0.7, 0.2, 1)',
        swipe: 'swipe 700ms cubic-bezier(0.6, 0, 0.2, 1) both',
        draw: 'draw 900ms cubic-bezier(0.6, 0, 0.2, 1) both',
        'pulse-ring': 'pulse_ring 1.6s cubic-bezier(0.2,0.6,0.4,1) infinite',
        drift: 'drift 6s ease-in-out infinite',
      },
    },
  },
  plugins: [],
};

export default config;
