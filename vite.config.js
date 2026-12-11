import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { devTerminalLogger } from './server/devTerminalLogger.js';

export default defineConfig({
  plugins: [react(), devTerminalLogger()],
  build: {
    rollupOptions: {
      output: {
        // Tesseract appends eng.traineddata.gz to the language directory.
        assetFileNames: ({ name }) => name === 'eng.traineddata.gz'
          ? 'assets/ocr/[hash]/[name][extname]'
          : 'assets/[name]-[hash][extname]',
      },
    },
  },
});
