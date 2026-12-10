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
      // Mirrors PHONE_MEDIA_QUERY / TABLET_UP_MEDIA_QUERY in src/utils/viewport.js
      addVariant(
        'phone',
        '@media (max-width: 767.98px), (max-width: 1023.98px) and (max-height: 500px) and (orientation: landscape)'
      );
      addVariant(
        'tablet',
        '@media (min-width: 768px) and (min-height: 500.02px), (min-width: 1024px)'
      );
    },
  ],
};
