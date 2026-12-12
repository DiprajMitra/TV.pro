/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        // Cinema dark palette — derived from the Video Streaming/OTT recommendation
        ink: {
          950: '#000000',
          900: '#0F0F23',
          800: '#1E1B4B',
          700: '#312E81',
          600: '#4338CA',
        },
        accent: {
          DEFAULT: '#E11D48',
          hover: '#BE123C',
          soft: '#F43F5E',
        },
      },
      fontFamily: {
        display: ['Righteous', 'system-ui', 'sans-serif'],
        sans: ['Poppins', 'system-ui', 'sans-serif'],
      },
      boxShadow: {
        glow: '0 0 24px -4px rgba(225, 29, 72, 0.45)',
        'glow-soft': '0 0 12px -2px rgba(225, 29, 72, 0.35)',
      },
      keyframes: {
        'fade-in': {
          from: { opacity: '0', transform: 'translateY(4px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
        'spin-slow': {
          to: { transform: 'rotate(360deg)' },
        },
        shimmer: {
          '0%': { backgroundPosition: '-200% 0' },
          '100%': { backgroundPosition: '200% 0' },
        },
      },
      animation: {
        'fade-in': 'fade-in 0.24s ease-out both',
        'spin-slow': 'spin-slow 1s linear infinite',
        shimmer: 'shimmer 1.8s linear infinite',
      },
    },
  },
  plugins: [],
}
