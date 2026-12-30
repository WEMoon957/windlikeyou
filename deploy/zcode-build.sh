#!/bin/sh
# ZCode Sites 专用单进程预览产物。与 deploy/build.sh（外部 PostgreSQL）完全隔离。
set -eu
cd "$(dirname "$0")/.."
ROOT="$PWD"
STAGE="$ROOT/build/zcode-site"
mkdir -p build
rm -rf "$STAGE"
mkdir -p "$STAGE"
# 使用根目录已经 npm ci 的开发依赖；构建期不读取或向包内复制任何 .env。
VITE_GAME_API_MODE=http VITE_GAME_GUEST_PREVIEW=1 VITE_GAME_API_BASE='' \
VITE_HISTORY_API_MODE=http VITE_HISTORY_API_BASE='' \
  npm run build -- --outDir "$STAGE/public" --emptyOutDir
node --import tsx server/scripts/dumpSeedContent.ts "$ROOT/build/seed-content.json"
SEED_JSON="$ROOT/build/seed-content.json" node --import tsx server/scripts/makePgliteSnapshot.ts "$STAGE/pglite-snapshot" "$ROOT/server/migrations"
./node_modules/.bin/esbuild server/src/index-pglite.ts --bundle --platform=node --target=node24 --format=esm --packages=external --outfile="$STAGE/server.mjs"
cp -R server/migrations "$STAGE/migrations"
cp build/seed-content.json "$STAGE/seed-content.json"
cp deploy/zcode-run.sh "$STAGE/run.sh"
cp package.json package-lock.json "$STAGE/"
# 保留 lockfile 的精确运行依赖，并提供 npm start 单进程入口。
node --input-type=module -e 'import fs from "node:fs"; const p=JSON.parse(fs.readFileSync(process.argv[1],"utf8")); p.scripts={start:"sh run.sh"}; fs.writeFileSync(process.argv[1],JSON.stringify(p,null,2)+"\n")' "$STAGE/package.json"
(cd "$STAGE" && npm ci --omit=dev --no-audit --no-fund)
test -s "$STAGE/public/index.html"
test -s "$STAGE/server.mjs"
test -s "$STAGE/pglite-snapshot/PG_VERSION"
printf 'ZCode stage ready: %s\n' "$STAGE"
