import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import type { Plugin } from 'vite'

/**
 * 把「游戏数据走哪套实现」写进首页 HTML：
 * 忘记设 VITE_GAME_API_MODE=http 时站点会静默退回 local 模式（数据只存本机、埋点无服务端可写），
 * 部署后没有任何报错。带上这个 meta，运维与冒烟脚本都能一眼确认构建产物到底是哪种模式。
 */
const apiModeMeta = (): Plugin => ({
  name: 'qf-api-mode-meta',
  transformIndexHtml(html) {
    const mode = process.env.VITE_GAME_API_MODE === 'http' ? 'http' : 'local'
    return html.replace('<head>', `<head>\n    <meta name="qf-api-mode" content="${mode}" />`)
  },
})

export default defineConfig({
  base: './',
  plugins: [react(), apiModeMeta()],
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
