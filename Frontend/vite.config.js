import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    host: true, // expose to all network interfaces (needed for Docker / LAN access)
  },
  preview: {
    port: 4173,
    host: true,
  },
});