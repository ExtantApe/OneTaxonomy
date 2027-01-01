import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The student page. The classroom server has exactly three files built into it (src-tauri/src/lib.rs), so the names are fixed.
export default defineConfig({
  root: 'student',
  plugins: [react()],
  build: {
    target: ['safari15', 'chrome100', 'firefox100'],
    outDir: '../dist-student',
    emptyOutDir: true,
    modulePreload: false,
    cssCodeSplit: false,
    rollupOptions: { output: { entryFileNames: 'student.js', assetFileNames: 'student[extname]', inlineDynamicImports: true } },
  },
})
