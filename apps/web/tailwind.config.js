/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        obsidian: '#090b10',
        surface: '#111520',
        surfaceHover: '#192031',
        accent: '#e50914',
        accentHover: '#f42530',
        gold: '#f5b942',
      },
    },
  },
  plugins: [],
};
