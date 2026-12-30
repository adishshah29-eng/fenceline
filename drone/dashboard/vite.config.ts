import { defineConfig } from 'vite'

export default defineConfig({
  envDir: '..', // drone/.env. Vite only shows the page names that start with VITE_
  server: { port: 5173, strictPort: true, fs: { allow: ['.', '../../shared'] } },
})
