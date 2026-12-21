#!/bin/sh
# 启动生产服务：单个前台 Node 进程，监听 0.0.0.0:$PORT（平台 runtime.port），退出码透传。
# 数据库、邮件等密钥由平台运行时环境注入，不写入任何文件。
set -eu

export NODE_ENV="${NODE_ENV:-production}"
export PORT="${PORT:-8000}"
export PUBLIC_DIR="${PUBLIC_DIR:-$PWD/public}"

exec node server.cjs
