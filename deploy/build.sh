#!/bin/sh
# FunctionWeb 构建脚本（Node.js 20）。
# 产物根目录只有 output_dir=dist：服务端单文件包 + 前端静态资源 + 生产依赖 + 启动脚本。
# 不在构建期执行数据库迁移（平台禁止部署期迁移）；迁移与内容种子由运维手动执行。
set -eu

export NPM_CONFIG_REGISTRY='https://registry.npmjs.org/'
npm ci --registry='https://registry.npmjs.org/'

# 1) 前端：类型检查 + 静态资源，输出到 build/public（不占用 output_dir）
npx tsc --noEmit
npx vite build --outDir build/public --emptyOutDir

# 2) 服务端：单文件 CJS 包；express / pg / zod 保持外部依赖，由 dist/node_modules 提供
npx esbuild server/src/index.ts \
  --bundle \
  --platform=node \
  --target=node20 \
  --format=cjs \
  --packages=external \
  --outfile=build/server.cjs

# 3) 只保留生产依赖并复制进产物（产物根目录之外无法解析 node_modules）
npm prune --omit=dev

rm -rf dist
mkdir -p dist
cp build/server.cjs dist/server.cjs
cp -R build/public dist/public
cp deploy/run.sh dist/run.sh
cp package.json package-lock.json dist/
cp -R node_modules dist/node_modules
chmod 755 dist/run.sh

# 4) 产物自检：启动入口、启动脚本与首页必须就位
test -f dist/server.cjs
test -x dist/run.sh
test -f dist/public/index.html
echo 'build ok: dist/server.cjs dist/run.sh dist/public/index.html'
