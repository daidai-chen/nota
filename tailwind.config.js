/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        mist: {
          top: '#C6D4D9',
          bottom: '#D7E2E6',
        },
        ink: {
          primary: '#111315',
          secondary: '#5C6B73',
        },
        saving: '#1E7E4E',
        overspend: '#C85A4A',
      },
      opacity: {
        12: '0.12',
      },
      fontFamily: {
        sans: [
          '-apple-system',
          'BlinkMacSystemFont',
          '"SF Pro Display"',
          '"SF Pro Text"',
          '"PingFang SC"',
          '"Hiragino Sans GB"',
          '"Microsoft YaHei"',
          'sans-serif',
        ],
      },
    },
  },
  plugins: [],
};
