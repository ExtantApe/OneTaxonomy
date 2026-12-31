import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The instructor window. Tauri serves the built app; in dev it loads this server.
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: { port: 1421, strictPort: true },
  build: { target: 'safari16', outDir: 'dist' },
})
