import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'

// @ts-expect-error process is a nodejs global
const host = process.env.TAURI_DEV_HOST

// https://vitejs.dev/config/
export default defineConfig(async () => ({
  plugins: [
    vue(),
    tailwindcss(),
    {
      name: 'verify-launcher-layout',
      apply: 'build',
      // Tailwind can silently omit all utilities when a staging .gitignore hides src/.
      writeBundle(_, bundle) {
        const css = Object.values(bundle)
          .map((file) => file.type === 'asset' && file.fileName.endsWith('.css')
            ? typeof file.source === 'string' ? file.source : new TextDecoder().decode(file.source)
            : '')
          .join('')
        const required = ['flex', 'w-full', 'h-screen', 'flex-1', 'shrink-0', 'grid', 'items-center']
        const missing = required.filter((name) => !css.includes(`.${name}{`))
        if (missing.length) {
          this.error(`Missing layout CSS (${missing.join(', ')}). Check Tailwind scanning and Git exclusions for src/.`)
        }
      },
    },
  ],

  optimizeDeps: {
    entries: ['index.html'],
    exclude: ['data/*', 'src-tauri/*'],
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      external: ['node:fs/promises', 'node:zlib'],
    },
  },

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: 'ws',
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // 3. tell vite to ignore watching `src-tauri`
      ignored: ['**/src-tauri/**', '**/data/**'],
    },
  },
}))
