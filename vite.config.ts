import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    sourcemap: false,
  },
  test: {
    // 服务端测试在进程内跑 PGlite（真实 PostgreSQL）：机器负载高时单个用例可能超过默认 5s
    testTimeout: 30_000,
    hookTimeout: 30_000,
    // 并行起太多 PGlite 实例会互相抢 CPU，反而把慢用例拖到超时；限制并发
    maxWorkers: 4,
  },
})
