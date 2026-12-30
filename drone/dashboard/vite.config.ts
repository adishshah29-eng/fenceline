import { defineConfig } from 'vite'

export default defineConfig({
  envDir: '..', // drone/.env. Vite only shows the page names that start with VITE_
  build: { rollupOptions: { input: ['index.html', 'simulator.html'] } }, // two pages: dashboard and simulator
  server: { port: 5173, strictPort: true, fs: { allow: ['.', '../../shared'] } },
})
