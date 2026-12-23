/** colour token -> rgb(var(--c-…) / alpha), so opacity modifiers such as bg-brand-primary/10 work */
const v = (name) => `rgb(var(--c-${name}) / <alpha-value>)`;

/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      // Clean & Minimal design system. Every colour is a CSS variable in src/index.css (light + dark), so a page never needs a hard-coded hex.
      colors: {
        page: v('page'),
        surface: v('surface'),
        'surface-alt': v('surface-alt'),
        border: { DEFAULT: v('line'), subtle: v('line'), strong: v('line-strong') },
        text: { primary: v('ink'), secondary: v('ink-2'), muted: v('ink-3') },
        // brand-primary = links, icons and text; brand-fill = solid buttons (white text on it is readable in both themes)
        brand: { primary: v('brand'), 'primary-hover': v('brand-hover'), fill: v('brand-fill'), 'fill-hover': v('brand-fill-hover'), soft: v('brand-soft'), secondary: v('coral'), dark: v('brand-dark') },
        coral: { DEFAULT: v('coral'), ink: v('coral-ink') },
        success: { DEFAULT: v('success'), soft: v('success-soft') },
        warning: { DEFAULT: v('warning'), soft: v('warning-soft') },
        danger: { DEFAULT: v('danger'), soft: v('danger-soft'), fill: v('danger-fill') },
        accent: { mint: '#1FA97D', amber: '#E7A93B', sky: '#5B74D8', lilac: '#7C87CF' },
        primary: { DEFAULT: v('brand'), 50: '#F3F4FC', 100: '#ECEEFA', 200: '#D3D8F3', 300: '#A9B3E4', 400: '#6F7DC9', 500: '#2E3A8C', 600: '#263077', 700: '#1F2861', 800: '#1A2152', 900: '#141A40' },
        secondary: { DEFAULT: v('coral'), 50: '#FFF3F0', 100: '#FFE4DE', 200: '#FFCABD', 300: '#FFA58F', 400: '#FF6B4A', 500: '#E8532F', 600: '#C93A1C', 700: '#A52E15', 800: '#852814', 900: '#6C2413' },
        dark: { 900: '#12172F', 800: '#1A2144', 700: '#28305C', 600: '#313A66', 500: '#48527F' },
      },
      backgroundColor: { 'brand-primary': v('brand-fill'), 'brand-primary-hover': v('brand-fill-hover'), primary: v('brand-fill') },
      textColor: { 'accent-mint': v('success'), 'accent-amber': v('warning'), 'accent-sky': v('brand'), 'accent-lilac': v('brand') },
      fontFamily: {
        heading: ['Poppins', 'system-ui', 'sans-serif'],
        display: ['Poppins', 'system-ui', 'sans-serif'],
        sans: ['Inter', 'system-ui', 'sans-serif'],
        body: ['Inter', 'system-ui', 'sans-serif'],
      },
      borderRadius: { lg: '8px', xl: '10px', '2xl': '12px', '3xl': '16px', card: '12px', pill: '9999px', panel: '16px' },
      // small text never drops below 12px; headings use one calm weight
      fontSize: { xs: ['0.8125rem', { lineHeight: '1.15rem' }] },
      fontWeight: { bold: '600', extrabold: '700', black: '700' },
      boxShadow: { sm: 'none', DEFAULT: 'none', md: '0 1px 3px rgb(31 40 97 / 0.08)', lg: '0 4px 14px rgb(31 40 97 / 0.10)', xl: '0 8px 30px rgb(31 40 97 / 0.18)', '2xl': '0 12px 40px rgb(31 40 97 / 0.22)', soft: 'none', 'soft-hover': '0 1px 3px rgb(31 40 97 / 0.08)' },
      animation: {
        'fade-in': 'fadeIn 0.5s ease-in-out',
        'slide-up': 'slideUp 0.4s ease-out',
        'slide-down': 'slideDown 0.4s ease-out',
        'pulse-slow': 'pulse 3s ease-in-out infinite',
        'bounce-in': 'bounceIn 0.6s ease-out',
        'shimmer': 'shimmer 2s linear infinite',
        'float': 'float 3s ease-in-out infinite',
        'score-reveal': 'scoreReveal 0.8s ease-out',
        'float-reaction': 'floatReaction 2.8s ease-out forwards',
      },
      keyframes: {
        fadeIn: { '0%': { opacity: '0' }, '100%': { opacity: '1' } },
        slideUp: { '0%': { transform: 'translateY(20px)', opacity: '0' }, '100%': { transform: 'translateY(0)', opacity: '1' } },
        slideDown: { '0%': { transform: 'translateY(-20px)', opacity: '0' }, '100%': { transform: 'translateY(0)', opacity: '1' } },
        bounceIn: { '0%': { transform: 'scale(0.8)', opacity: '0' }, '60%': { transform: 'scale(1.05)' }, '100%': { transform: 'scale(1)', opacity: '1' } },
        shimmer: { '0%': { backgroundPosition: '-200% 0' }, '100%': { backgroundPosition: '200% 0' } },
        float: { '0%, 100%': { transform: 'translateY(0)' }, '50%': { transform: 'translateY(-10px)' } },
        scoreReveal: { '0%': { transform: 'scale(0) rotateY(180deg)', opacity: '0' }, '100%': { transform: 'scale(1) rotateY(0)', opacity: '1' } },
        floatReaction: {
          '0%': { transform: 'translateY(0) translateX(0) scale(0.4)', opacity: '0' },
          '12%': { transform: 'translateY(-14px) translateX(0) scale(1.15)', opacity: '1' },
          '30%': { transform: 'translateY(-40px) translateX(-6px) scale(1)', opacity: '1' },
          '55%': { transform: 'translateY(-85px) translateX(6px) scale(1)', opacity: '1' },
          '80%': { transform: 'translateY(-130px) translateX(-4px) scale(1)', opacity: '0.9' },
          '100%': { transform: 'translateY(-170px) translateX(0) scale(1)', opacity: '0' },
        },
      },
    },
  },
  plugins: [],
}
