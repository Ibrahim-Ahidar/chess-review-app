import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const headers = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

export default defineConfig({
  plugins: [react()],
  server: { port: 5173, headers, proxy: { '/api': { target: process.env.API_URL ?? 'http://127.0.0.1:8080', ws: true } } },
  preview: { port: 5173, headers },
  optimizeDeps: { exclude: ['stockfish'] },
});
