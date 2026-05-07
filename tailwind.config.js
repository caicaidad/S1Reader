/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        'ide-bg': 'var(--color-bg)',
        'ide-sidebar': 'var(--color-sidebar)',
        'ide-tab': 'var(--color-tab)',
        'ide-tab-active': 'var(--color-tab-active)',
        'ide-border': 'var(--color-border)',
        'ide-text': 'var(--color-text)',
        'ide-text-primary': 'var(--color-text-primary)',
        'ide-accent': 'var(--color-accent)',
      },
    },
  },
  darkMode: 'class',
  plugins: [],
}
