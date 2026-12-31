import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
  },
  build: {
    rollupOptions: {
      output: {
        // Biblioteki zmieniają się rzadko, więc przeglądarka nie pobiera ich po każdym wdrożeniu.
        // Storage i Functions zostają poza paczką, bo potrzebują ich tylko pojedyncze strony.
        manualChunks(id) {
          if (
            /node_modules\/(@firebase|firebase)\/(app|app-check|auth|firestore|util|component|logger|webchannel-wrapper)\//.test(
              id,
            )
          ) {
            return 'firebase';
          }
          if (
            /node_modules\/(react|react-dom|react-router|react-router-dom|scheduler)\//.test(id)
          ) {
            return 'react';
          }
          if (/node_modules\/(@mui\/(material|system|utils|styled-engine)|@emotion)\//.test(id)) {
            return 'mui';
          }
        },
      },
    },
  },
});
