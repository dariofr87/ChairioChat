import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base './' so the built app loads from file:// inside Electron. overlay.html is the OBS browser-source page.
export default defineConfig({
  base: './',
  plugins: [react()],
  build: { rollupOptions: { input: { main: 'index.html', overlay: 'overlay.html' } } },
});
