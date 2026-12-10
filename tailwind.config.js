/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {},
  },
  plugins: [
    ({ addVariant }) => {
      // Mirrors PHONE_MEDIA_QUERY / TABLET_UP_MEDIA_QUERY in src/utils/viewport.js.
      // Pass arrays of @media rules (Tailwind v3 rejects comma-separated @media strings in addVariant).
      addVariant('phone', [
        '@media (max-width: 767.98px)',
        '@media (max-width: 1023.98px) and (max-height: 500px) and (orientation: landscape)',
      ]);
      addVariant('tablet', [
        '@media (min-width: 768px) and (min-height: 500.02px)',
        '@media (min-width: 1024px)',
      ]);
    },
  ],
};
