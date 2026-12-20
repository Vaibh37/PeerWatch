/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        canvas: '#08080A',
        surface: '#111114',
        pill: '#0C0C0E',
        ink: '#F4F4F6',
        muted: '#8E8E98',
        synced: '#22C55E',
        syncing: '#F59E0B',
        danger: '#EF4444',
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      keyframes: {
        'reaction-float': {
          '0%': { transform: 'translateY(0) scale(0.75)', opacity: '0' },
          '15%': { transform: 'translateY(-18px) scale(1.1)', opacity: '1' },
          '85%': { transform: 'translateY(-160px) scale(1)', opacity: '0.9' },
          '100%': { transform: 'translateY(-210px) scale(0.9)', opacity: '0' },
        },
      },
      animation: {
        'reaction-float': 'reaction-float 2.4s cubic-bezier(0.22, 1, 0.36, 1) forwards',
      },
    },
  },
  plugins: [],
};
