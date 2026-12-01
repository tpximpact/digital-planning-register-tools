import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { ENV_SCHEMA_VALIDATOR as ENV } from '@dpr/config'
import { devTools, monacoAssets } from './src/dev/vite-plugins'

// Relative base so the build works on any sub-path (e.g. GitHub Pages /<repo>/)
export default defineConfig({
  base: './',
  plugins: [react(), devTools(), monacoAssets()],
  server: { port: ENV.PORT },
  preview: { port: ENV.PORT },
  build: { outDir: 'dist', sourcemap: true, chunkSizeWarningLimit: 4000 }
})
