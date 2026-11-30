import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [vue(), tailwindcss()],
  server: {
    // В dev-режиме все запросы к /api проксируются на локальный backend
    // (node apps/backend/server.js, порт 3001).
    proxy: {
      '/api': 'http://localhost:3001',
    },
  },
})
