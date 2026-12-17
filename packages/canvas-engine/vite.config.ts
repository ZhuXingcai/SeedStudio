import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const __dirname = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
  plugins: [react()],
  base: './',
  build: {
    outDir: 'dist-render',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        render: resolve(__dirname, 'render.html'),
      },
    },
  },
});
