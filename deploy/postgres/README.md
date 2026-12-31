# 自建开源 PostgreSQL（不采购托管数据库）

PostgreSQL 本身是开源软件（PostgreSQL License）。「不采购数据库」= 不买托管服务，改为自建；
**不建议换成 MySQL / SQLite 等其他引擎**：现有 schema 与代码大量依赖 PostgreSQL 特性
（`jsonb`、数组、`make_interval`、`gen_random_uuid`、部分唯一索引、`ON CONFLICT ... WHERE`、
`FOR UPDATE OF`、advisory lock、`to_regclass`、`array_agg`、`AT TIME ZONE`），换引擎等于重写数据层。

## 1. 启动

```sh
cd deploy/postgres
cp env.example .env          # 填一个强密码（.env 不进仓库）
docker compose up -d
docker compose ps            # 等 healthy
```

- 未设置 `POSTGRES_PASSWORD` 时 compose 直接失败，不会带着空密码起来。
- 默认只绑定 `127.0.0.1`，数据库不对外网暴露；端口被占用时改 `.env` 里的 `POSTGRES_PORT`。
- 数据在命名卷 `pgdata` 里，容器重建不丢数据；`docker compose down -v` 会**删除数据**。

## 2. 迁移与种子（各执行一次，不在部署期执行）

```sh
export DATABASE_URL='postgresql://qiufeng:<密码>@127.0.0.1:5432/qiufeng'
export DATABASE_SSL=disable

npm run server:migrate     # 建表（可重复执行）
npm run server:seed        # 灌入已发布内容 + 商品目录（按 code 幂等）
```

应用在容器里时，把应用容器接入同一网络，主机名用服务名 `postgres`（端口 5432），
并把 compose 里的端口映射去掉或改为仅内网。

## 3. 生产环境的传输加密

生产环境默认**必须**加密连接数据库（`DATABASE_SSL=require`），否则启动失败。
数据库与应用同机 / 同私有网络时，可以显式放行明文：

```sh
DATABASE_SSL=disable
DATABASE_PRIVATE_NETWORK=1     # 必须显式声明，否则生产启动直接失败
```

启动时会打一条 warn 日志提醒「数据库连接未加密」。跨主机或跨公网时不要这样做：
保持 `DATABASE_SSL=require`，并在 compose 里挂载证书目录、配置 `ssl_cert_file` / `ssl_key_file`。

## 4. 备份与恢复（开源工具即可）

```sh
# 逻辑备份（建议每日一次，保留 >= 30 天，备份文件不要与生产库同权限）
docker exec qf-postgres pg_dump -U qiufeng -d qiufeng -Fc > backup-$(date +%F).dump

# 恢复到一个新库
docker exec -i qf-postgres pg_restore -U qiufeng -d qiufeng_restored --clean --if-exists < backup-2026-12-31.dump
```

- 逻辑备份的 RPO 是「上一次备份」，需要更小 RPO 时再开 WAL 归档（`archive_mode` + `archive_command`）做 PITR；
  本 compose 默认**没有**配置 WAL 归档，需要自行按运维手册补。
- 恢复后先校验 `schema_migrations` 与关键表行数，再切连接串。
- `admin_audit_logs` 是只追加表，恢复后要保留审计链；玩家云存档不得在恢复中被覆盖。

## 5. 升级

```sh
docker compose pull && docker compose up -d   # 小版本升级
```

大版本升级前必须先备份，并先在测试库演练；本仓库的迁移器只负责**本应用自己的**迁移，
不负责 PostgreSQL 大版本升级（用 `pg_dumpall` / `pg_upgrade`）。

## 6. 与「单进程 PGlite」模式的取舍

仓库已有 `server/src/index-pglite.ts`（进程内 WASM PostgreSQL + 预种子快照），完全不需要外部数据库：

| | 自建 PostgreSQL（本目录） | 单进程 PGlite |
|---|---|---|
| 外部依赖 | 需要一台能跑容器/服务的机器 | 无 |
| 并发与多实例 | 支持（连接池、事务、行锁） | 单进程单实例，多实例会各写各的数据 |
| 数据可靠性 | 卷 + 备份，可做 PITR | 取决于平台持久盘，实例回收即可能丢失 |
| 内存 | 独立进程 | WASM Postgres，1GB 实例上吃紧 |
| 适合 | 正式运营 | 演示 / 内部试用 / 过渡期 |

结论：**要正式运营就用自建 PostgreSQL**；PGlite 只适合演示或过渡。
