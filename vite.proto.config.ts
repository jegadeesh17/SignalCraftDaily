import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';

// Prototype dev server: serves src/ directly with the mock adapters
// (run with --mode mock, see the "proto" script). Not part of the Devvit build.
export default defineConfig({
  root: 'src',
  plugins: [react(), tailwind()],
  server: { port: 5173 },
});
