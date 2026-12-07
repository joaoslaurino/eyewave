import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Two pages: the simulator at / and the development bench at /bench.html.
// The dev server finds both on its own; the production build needs them listed.
export default defineConfig({
  // Relative URLs, so the build also works under /eyewave/ on GitHub Pages.
  base: './',
  plugins: [react()],
  build: {
    rollupOptions: {
      input: {
        app: resolve(import.meta.dirname, 'index.html'),
        bench: resolve(import.meta.dirname, 'bench.html'),
      },
    },
  },
});
