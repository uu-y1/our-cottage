import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  server: {
    host: true,
    port: 5173,
    open: false
  },
  build: {
    outDir: 'dist',
    assetsInlineLimit: 0,
    // 兼容老一点的手机浏览器：别输出 ?. / ?? 这类较新语法
    target: ['es2015', 'safari11', 'chrome60']
  }
})
