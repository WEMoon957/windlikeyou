# Phase 2 数据库服务商可行性与成本比较（只调研，未采购）

- 调研日期：2026-12-21；来源为各厂商官网定价页与帮助文档（链接见文末）。
- **未注册账号、未提交订单、未产生任何费用**；价格随地域/促销/账号资格波动，采购前必须以控制台实际报价核验。
- 约束：预算 USD 20–50/月（约 ¥145–360/月）；区域优先中国大陆；PostgreSQL 14+；`sslmode=require`；公网可达 + IP 白名单；连接数 ≥ 20（应用单实例连接池上限 5）；支持自动备份，最好支持 PITR。

## 1. 结论与推荐排序

| 排序 | 候选 | 规格 | 月成本 | 结论 |
|---|---|---|---|---|
| 1 | 腾讯云 云数据库 PostgreSQL | 1核2G 双机高可用 + 50GB | 目录价 ≈¥240（¥204 + 存储 ¥36）；促销档 ≈¥153/月，个别拉新档 ¥12.9–19.9/月（限购） | **预算内且满足全部技术要求**：PG 11–19、`max_connections` 上限 2048、外网 IPv4 + 白名单、SSL、自动备份 + 日志备份 + PITR（7–3650 天）、备份空间赠送实例容量 100% |
| 2 | 阿里云 RDS PostgreSQL 高可用标准版 | 2核4G / 50GB 一主一备 | 新人专享 ≈¥232/月（¥2784/年）；官网折扣价 ≈¥393/月 | PITR 能力最明确（日志保留 7–7300 天），连接数 400；**续费按折扣价将超预算**，需核验新人价是否首年限定 |
| 3 | 京东云 RDS PostgreSQL | 1核2G 主备 + 50GB 本地盘 | ≈¥200/月 | 价格最低的主备方案；**但 PG 14 支持已于 2026-11 结束**（仅 PG 15 可选，PG 18 需工单），SSL 默认关闭需手动开启 |

## 2. 关键对比

| 候选 | 最低可用规格 | 月价格 | 连接数 | 备份 / PITR | 公网访问 | 主要风险 |
|---|---|---|---|---|---|---|
| 腾讯云 | 1核2G 双机高可用 + 50GB | ≈¥240（促销更低） | 2048 | 自动备份 + 日志备份 + PITR | 外网 IPv4 + 白名单（仅部分地域支持） | 促销限购/限时长、续费恢复目录价 |
| 阿里云 高可用 | 2核4G / 50GB | ≈¥232（新人）/ ≈¥393（折扣） | 400 | 自动备份 + PITR | 外网地址 + IP 白名单 | 续费价超预算；外网流出流量计费 |
| 阿里云 基础版 | 2核4G / 50GB 单机 | ≈¥124（新人）/ ≈¥144 | 400 | 自动备份；**无 PITR**（基础系列不支持日志备份） | 同上 | 不满足「最好支持 PITR」；开通外网时默认加 0.0.0.0/0 白名单，必须手动收紧 |
| 华为云 单机 | 2核4G / 40GB SSD | ¥196 | 未标注 | 自动备份；PITR 待核验 | 需绑定 EIP + 安全组（EIP 另计费） | EIP 额外成本；可选 PG 版本需核验 |
| 华为云 主备 | 2核4G / 40GB | ¥470 | — | — | 同上 | **超出预算** |
| 火山引擎 | 1C2G 主+备 + 50GB | ≈¥300 + EIP ≈¥23–46 | 200 | 备份空间免费；PITR 未明确 | 需申请公网地址并绑 EIP（另计费） | 总价逼近/突破预算上沿；无单节点版 |
| 京东云 | 1核2G 主备 + 50GB | ≈¥200 | 待核验 | 待核验 | 外网地址 + 白名单 | PG 14 支持已结束；SSL 默认关闭 |
| Supabase Pro | Micro 1GB / 8GB | $25 | 60 直连 / 200 池化 | 每日备份 7 天；PITR 未明确 | 连接串 + 白名单 | 中国大陆延迟；数据出境合规；Free 档 7 天无活动即暂停（不满足长期保存） |
| Neon Launch | 按量（0.25CU 常驻） | ≈$19–25（估算） | 待核验 | PITR（$0.20/GB·月，最高 7 天） | 连接串 + IP 允许列表 | scale-to-zero 冷启动；用量计费不可控 |
| Render | 256MB RAM | $6 + 存储 | 100 | PITR | 连接串 + IP 允许列表 | 256MB 对 PG14+ 偏小 |
| Aiven | Developer 1CPU/1GB | $5；Hobbyist $12 | 待核验 | **低档无 PITR**；PITR 需 Startup $75/月 | 连接串 + 白名单 | 带 PITR 的档位**超出预算** |

## 3. 与部署平台的关系

- 只读核验显示函数平台运行在火山引擎华北（北京）区域，站点每日出网上限 10 GiB、QPS 上限 100。
- 同云同区域的火山引擎 RDS 延迟与出网成本最优，但需额外 EIP，总价 ≈¥323–346/月，接近预算上沿且 PITR 文档不明确；跨云（腾讯云/阿里云）走公网，延迟可接受但需把函数出口 IP 加入白名单。
- 函数能否向任意外部主机/端口（5432）出网**尚未验证**，需一次真实部署验证；若不满足，按 `deploy/ops-runbook.md` §8 走独立 API 备用方案。

## 4. 采购前必须自行核验

1. 所有新人价/促销价的适用条件、限购数量与**续费价**（最大不确定性）。
2. 腾讯云外网地址的地域限制（仅特定地域主实例支持）。
3. 公网流量 / EIP / 备份空间等附加成本，按预估流量测算真实月账单。
4. 华为云、京东云的连接数上限与 PITR 细节；火山引擎是否支持 PITR。
5. 各厂商购买页实际可选的 PostgreSQL 版本（≥14）。
6. 百度智能云 RDS PostgreSQL 未检索到公开定价页，如需纳入需登录控制台核验。

## 5. 采购后的强制配置

- 白名单只放应用出口 IP，**禁止保留 0.0.0.0/0**。
- 强制 `sslmode=require`（生产配置禁止 `DATABASE_SSL=disable`），开启厂商侧 SSL。
- 开启自动备份与日志备份（PITR），并额外配置跨地域备份或定期逻辑导出到对象存储。
- 连接池保持小（`DATABASE_POOL_MAX=5`）；函数多实例扩张前评估连接数与是否引入连接池代理。

## 6. 来源

- 腾讯云：[定价](https://buy.cloud.tencent.com/price/pgsql)、[优惠活动](https://cloud.tencent.com/act/pro/dis-postgres)、[参数值限制](https://cloud.tencent.com/document/product/409/65105)、[开启外网地址](https://cloud.tencent.com/document/product/409/67114)、[备份与日志备份](https://intl.cloud.tencent.com/zh/document/product/409/79623)、[SSL](https://cloud.tencent.cn/document/product/409/137227)
- 阿里云：[产品页](https://www.aliyun.com/product/rds/postgresql/)、[规格列表](https://help.aliyun.com/zh/rds/apsaradb-rds-for-postgresql/primary-apsaradb-rds-for-postgresql-instance-types)、[恢复数据（基础系列无 PITR）](https://help.aliyun.com/zh/rds/apsaradb-rds-for-postgresql/restore-data-of-an-apsaradb-rds-for-postgresql-instance)、[开通外网地址](https://help.aliyun.com/zh/rds/apsaradb-rds-for-postgresql/apply-for-or-release-a-public-endpoint-on-an-apsaradb-rds-for-postgresql-instance-4)、[SSL](https://help.aliyun.com/en/rds/apsaradb-rds-for-postgresql/ssl-encryption/)、[免费试用](https://free.aliyun.com/?searchKey=rds%20postgresql)
- 华为云：[产品页](https://www.huaweicloud.com/product/pg.html)、[计费说明](https://support.huaweicloud.com/price-rds-pg/price-rds-pg-pdf.pdf)、[免费试用](https://activity.huaweicloud.cn/free_test/)
- 火山引擎：[定价](https://www.volcengine.com/pricing?product=RDS+for+PostgreSQL&tab=2)、[计费项与价格](https://www.volcengine.com/docs/6438/79224)、[产品规格](https://docs.volcengine.com/docs/rds-for-pg/product-specifications?lang=zh)、[SSL](https://www.volcengine.com/docs/6438/1864762?lang=zh)、[EIP 计费](https://www.volcengine.com/docs/6402/75104?lang=zh)
- 京东云：[价格](https://docs.jdcloud.com/cn/rds/postgresql-price)、[版本生命周期](https://docs.jdcloud.com/cn/rds/engine-versions-and-lifecycle)、[SSL](https://docs.jdcloud.com/cn/rds/postgresql-configure-ssl)
- 海外：[Supabase 定价](https://supabase.com/pricing)、[Neon 计划](https://neon.com/docs/introduction/plans)、[Railway 定价](https://railway.com/pricing)、[Render 定价](https://render.com/pricing)、[Aiven 定价](https://aiven.io/pricing/postgresql)

## 附：自建开源 PostgreSQL（当前选型，2026-12-31 起）

本文件其余章节比较的是**托管服务**候选。**当前决定是不采购托管数据库，改为自建开源 PostgreSQL**：

- 引擎不变（PostgreSQL），只把托管换成自建；换引擎（MySQL / SQLite）会重写数据层，不采纳。
- 启动方式、连接串、传输加密开关、备份与升级步骤见 [deploy/postgres/README.md](../deploy/postgres/README.md)；
  运维与实测记录见 [deploy/ops-runbook.md](../deploy/ops-runbook.md) §12。
- 已在 PostgreSQL 16.16（容器）上实测通过：迁移 / 回滚 / 种子 / 生产启动 / 冒烟。
- 仍需自担：备份与恢复演练、磁盘与连接数监控、大版本升级、以及（若要多实例）高可用方案。
