/** @type {import('tailwindcss').Config} */
// Ledger DS theme — docs/frontend-design-tokens.md
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    // md = 아이콘만 있는 사이드바, xl = 이름이 있는 사이드바. 그 아래는 상단 메뉴.
    screens: { sm: '560px', md: '711px', lg: '960px', xl: '1161px', '2xl': '1536px' },
    fontFamily: {
      sans: ['Pretendard Variable', 'Pretendard', '-apple-system', 'Segoe UI', 'system-ui', 'sans-serif'],
      mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'monospace'],
    },
    extend: {
      fontSize: {
        // px 기준 타입 스케일 (html 16px). micro(12px) 미만 금지.
        display: ['2rem', { lineHeight: '2.375rem', fontWeight: '500', letterSpacing: '-0.03em' }], // 32/38
        page: ['1.75rem', { lineHeight: '2.25rem', fontWeight: '500', letterSpacing: '-0.025em' }], // 28/36
        kpi: ['1.4375rem', { lineHeight: '1.9375rem', fontWeight: '500', letterSpacing: '-0.02em' }], // 23/31
        title: ['1.0625rem', { lineHeight: '1.5rem', fontWeight: '600', letterSpacing: '-0.01em' }], // 17/24
        section: ['0.9375rem', { lineHeight: '1.375rem', fontWeight: '600' }], // 15/22
        body: ['0.875rem', { lineHeight: '1.375rem' }], // 14/22
        label: ['0.84375rem', { lineHeight: '1.1875rem' }], // 13.5/19
        caption: ['0.78125rem', { lineHeight: '1.125rem' }], // 12.5/18
        micro: ['0.75rem', { lineHeight: '1rem' }], // 12/16
      },
      colors: {
        'background': 'var(--background)',
        'foreground': 'var(--foreground)',
        'card': 'var(--card)',
        'card-foreground': 'var(--card-foreground)',
        'popover': 'var(--popover)',
        'popover-foreground': 'var(--popover-foreground)',
        'primary': 'var(--primary)',
        'secondary': 'var(--secondary)',
        'secondary-foreground': 'var(--secondary-foreground)',
        'muted': 'var(--muted)',
        'muted-foreground': 'var(--muted-foreground)',
        'accent-foreground': 'var(--accent-foreground)',
        'destructive': 'var(--destructive)',
        'input': 'var(--input)',
        'ring': 'var(--ring)',
        'primary-foreground': 'var(--primary-foreground)',
        'destructive-foreground': 'var(--destructive-foreground)',
        'ui-border': 'var(--border)',
        'ui-accent': 'var(--accent)',
        bg: {
          base: 'var(--ds-bg-base)',
          surface: 'var(--ds-bg-surface)',
          raised: 'var(--ds-bg-raised)',
          inset: 'var(--ds-bg-inset)',
          selected: 'var(--ds-bg-selected)',
          side: 'var(--ds-bg-side)',
          hover: 'var(--ds-bg-hover)',
        },
        border: {
          subtle: 'var(--ds-border-subtle)',
          DEFAULT: 'var(--ds-border-default)',
          strong: 'var(--ds-border-strong)',
        },
        text: {
          primary: 'var(--ds-text-primary)',
          secondary: 'var(--ds-text-secondary)',
          muted: 'var(--ds-text-muted)',
          faint: 'var(--ds-text-faint)',
        },
        cell: {
          past: 'var(--ds-cell-past)',
          rest: 'var(--ds-cell-rest)',
        },
        accent: {
          DEFAULT: 'var(--ds-accent-fg)',
          bg: 'var(--ds-accent-bg)',
          border: 'var(--ds-accent-border)',
        },
        income: {
          DEFAULT: 'var(--ds-income-fg)',
          bg: 'var(--ds-income-bg)',
          border: 'var(--ds-income-border)',
        },
        expense: {
          DEFAULT: 'var(--ds-expense-fg)',
          bg: 'var(--ds-expense-bg)',
          border: 'var(--ds-expense-border)',
        },
        transfer: {
          DEFAULT: 'var(--ds-transfer-fg)',
          bg: 'var(--ds-transfer-bg)',
          border: 'var(--ds-transfer-border)',
        },
        warn: {
          DEFAULT: 'var(--ds-warn-fg)',
          bg: 'var(--ds-warn-bg)',
          border: 'var(--ds-warn-border)',
        },
        estimate: {
          DEFAULT: 'var(--ds-estimate-fg)',
          bg: 'var(--ds-estimate-bg)',
          border: 'var(--ds-estimate-border)',
        },
      },
      borderRadius: {
        ui: 'var(--radius)',
        sm: '6px',
        md: '8px',
        lg: '12px',
      },
      boxShadow: {
        raised: '0 12px 32px rgba(0, 0, 0, 0.14)',
      },
      maxWidth: {
        content: '1180px',
      },
      ringColor: {
        DEFAULT: 'var(--ds-focus-ring)',
      },
      transitionDuration: {
        fast: '120ms',
        base: '200ms',
        slow: '320ms',
      },
    },
  },
  plugins: [],
}
