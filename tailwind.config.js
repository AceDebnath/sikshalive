/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'Inter', 'system-ui', 'sans-serif'],
      },
      colors: {
        brand: {
          indigo: '#4F46E5',
          'indigo-dark': '#4338CA',
          emerald: '#10B981',
          slate: '#0F172A',
          surface: '#F8FAFC',
        },
      },
    },
  },
  plugins: [],
};
