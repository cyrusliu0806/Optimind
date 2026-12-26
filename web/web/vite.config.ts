import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: {
      // V2 Optimization Studio API (standalone service) — must precede the generic /api rule
      '/api/v2': process.env.VITE_V2_API_TARGET || 'http://127.0.0.1:8031',
      '/api': process.env.VITE_API_TARGET || 'http://127.0.0.1:8000',
    },
  },
  preview: {
    port: 4173,
    proxy: {
      // changeOrigin:false 必须显式声明：preview 的 http-proxy 默认会把 Host
      // 重写为后端地址，导致后端的 SAME-ORIGIN 检查（Origin == Host）误判 403。
      '/api': {
        target: process.env.VITE_API_TARGET || 'http://127.0.0.1:8000',
        changeOrigin: false,
      },
    },
  },
})
