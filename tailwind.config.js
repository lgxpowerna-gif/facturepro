/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./app/**/*.{js,ts,jsx,tsx}", "./components/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: { DEFAULT: "#142033", soft: "#3c4a5c", faint: "#6a7686" },
        paper: { DEFAULT: "#f3f0e8", card: "#fffcf8" },
        line: "#e4ddd0",
        pine: { DEFAULT: "#1c5c45", dark: "#144532", soft: "#e7f3ec" },
        brass: "#8a6232",
        brand: {
          50: "#eff6ff",
          500: "#3b82f6",
          600: "#2563eb",
          700: "#1d4ed8",
        },
      },
      fontFamily: {
        sans: ["var(--font-sans)", "ui-sans-serif", "system-ui", "sans-serif"],
        serif: ["var(--font-serif)", "ui-serif", "Georgia", "serif"],
      },
      boxShadow: {
        paper: "0 1px 2px rgba(20, 32, 51, 0.04), 0 12px 32px rgba(20, 32, 51, 0.06)",
      },
    },
  },
  plugins: [],
};
