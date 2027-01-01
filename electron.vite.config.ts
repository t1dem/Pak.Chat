import { resolve } from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'electron-vite'

const alias = { '@shared': resolve('src/shared') }

export default defineConfig({
  main: {
    resolve: { alias },
    build: { rollupOptions: { input: 'src/main/index.ts' } },
  },
  preload: {
    resolve: { alias },
    // A sandboxed preload script can only be CommonJS.
    build: { rollupOptions: { input: 'src/preload/index.ts', output: { format: 'cjs', entryFileNames: 'index.cjs' } } },
  },
  renderer: {
    root: 'src/renderer',
    resolve: { alias },
    build: { rollupOptions: { input: 'src/renderer/index.html' }, minify: true, chunkSizeWarningLimit: 2000 },
    plugins: [react(), tailwindcss()],
  },
})
