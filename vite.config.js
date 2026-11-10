import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { devTerminalLogger } from './server/devTerminalLogger.js';

export default defineConfig({
  plugins: [react(), devTerminalLogger()],
});
