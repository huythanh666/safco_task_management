/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        // Brand palette derived directly from the official SAFCO Fine Foods logo:
        // Deep Forest Green (#145B3A) + Fresh Leaf Green (#6FB33F)
        navy: {
          50: '#eef8f2',
          100: '#d6efe0',
          200: '#b0dfc4',
          300: '#7cc89e',
          400: '#49ab77',
          500: '#268e59',
          600: '#197146',
          700: '#145b3a',
          800: '#10492f',
          900: '#0d3b26',
          950: '#072215',
        },
        leaf: {
          50: '#f3faec',
          100: '#e3f3d3',
          200: '#c8e8ab',
          300: '#a3d778',
          400: '#81c54e',
          500: '#6fb33f',
          600: '#57922e',
          700: '#447225',
        },
      },
    },
  },
  plugins: [],
};
