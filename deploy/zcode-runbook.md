# ZCode Sites 单进程游客预览

该部署独立于 TRAE StaticWeb / FunctionWeb。以 Node 24、同源 Express + PGlite 运行，**不是正式持久化生产库**。ZCode Sites 的 /data 为临时磁盘，实例重启或重新部署可能清空；平台无数据库与邮件密钥注入。仅提供游客体验、不提供邮箱账号/跨设备同步，不向用户承诺永久存档。

## 从仓库构建与验收

```sh
npm ci
npm run server:check
npm test
npm run build:zcode
python3 deploy/zcode-smoke.py
```

构建生成 `build/zcode-site/`；包含静态资源、单个 ESM 服务入口、锁定的运行依赖、八个迁移与预种子快照。启动命令为 `npm start`（或 `sh run.sh`），监听环境变量 PORT（默认 8000）。构建源码、.env、账号凭证和当前玩家数据不需要上传；不要上传本地 DATA_DIR。构建快照只含发布内容。

ZCode 中使用原项目的 Sites 插件，将此目录作为发布产物，保留原 ZCode 站点（如已有）；测试部署成功后核查 /api/health、/#/story/4–6、/#/game、/#/game/skills 和 /#/game/progress。通过 HTTPS 验证真实游客会话及短期存档。请先核实当前部署 ID、站点与上传额度；本脚本不会触发任何发布。

## 数据与安全

- 预览入口单独解析配置，真实生产入口继续要求外部 PostgreSQL 和邮件网关。
- 预览 Cookie 为 Secure、HttpOnly；开发 outbox 不开放；前端显式说明临时存储，邮箱验证码/注册/登录/绑定/找回密码均拒绝。
- 首次启动优先复制预种子快照、补齐打包时可能丢失的空目录，再校验迁移。只有全新目录初始化失败才允许回退。已有目录损坏时保留原数据并停止，不能静默启动空库。
- 本地同一个可写 DATA_DIR 可重启保留游客和存档，**不同于 ZCode 实例回收后的持久化保证**。
- 平台若仍出现初始化失败，请保留 /site-logs 原始错误和部署 ID，不删数据，不直接更换正式站点架构。

平台能力参考：[ZCode 官方部署说明](https://zcode.z.ai/cn/docs/agents#部署为网站)。
