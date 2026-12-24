# 《枫国纪事》剧情美术规范与资产清单

本文件是剧情美术主线（主线 B）的执行规范：统一风格、角色视觉档案、资产命名与状态规则。
资产元数据的唯一来源是 `src/game/assets/manifest.json`（由 `scripts/art/generate-assets.mjs` 生成），
剧情节点只引用 `assetId`，不出现任何文件路径。

## 1. 统一美术规范

| 项目 | 规范 |
| --- | --- |
| 风格 | 国风扁平矢量（剪纸 + 水墨层次）：大色块、少量渐变、细描边（#2a1f1c，2–3px），远/中/近三层景深 |
| 主色板 | 枫红 `#b93226`、暗金 `#b08d57`、玄黑 `#17171b`、月白 `#eef2ee`、宣纸 `#f3ead8`、夜蓝 `#141a2e`、青灯 `#7fb8a8` |
| 背景 / 插画 / 封面 / 结局 | 1920×1080（SVG 用 `viewBox 0 0 1920 1080`），不透明底；**画面下方 28% 为对话框安全区**，关键主体不放此处 |
| 人物立绘 | 900×1400（SVG 用 `viewBox 0 0 900 1400`），**透明底**，底部贴齐画布下沿（半身像）；同一角色各变体头部位置一致 |
| 道具 / 线索 | `viewBox 0 0 1024 1024`，透明底，主体居中，可加宣纸色衬底 |
| 文件格式 | 两类并存：① 纯 SVG 1.1（道具 / 线索 / UI / 未被剧情引用的背景与立绘），自带 `<defs>` 渐变，不得使用 `<text>`、外链、外部字体、位图；② AI 生成位图 webp（剧情实际引用的 28 个资产，见 §1.1） |
| 体积 | SVG：背景/插画 ≤ 60KB，立绘 ≤ 25KB，道具/线索/UI ≤ 20KB；webp：背景/插画/结局 ≤ 500KB，立绘 ≤ 300KB |
| 禁止 | 随机网络图片、第三方不稳定图片链接；图像生成只用于 §1.1 登记的资产，不新增未登记的生图调用 |

### 1.1 AI 位图资产（剧情实际引用的 28 个）

剧情《无声之城》节点实际引用的 28 个资产已由手写 SVG 替换为 AI 生成位图（webp），`assetId` 不变，`version` 记为 2：

- 背景 6 张：`bg-wusheng-street`、`bg-ruyi-interior`、`bg-ruyi-gate`、`bg-palace-hall`、`bg-tingyu-courtyard`、`bg-luofeng-night`
- 插画 5 张：`ill-wusheng-panorama`、`ill-luofeng-ambush`、`ill-black-qi`、`ill-ruokui-lingxi`、`ill-half-maple`
- 结局 3 张：`ending-ruyi-lamp`、`ending-palace-return`、`ending-night-luofeng`
- 立绘 14 张：若葵 4（`calm-front` / `calm-turn` / `alert-front` / `alert-turn`）、李俊颖 3（`calm-front` / `alert-front` / `alert-turn`）、李烨 3（同上）、芈琳娜 2（`calm-front` / `gentle-front`）、萧如玉 2（`calm-front` / `gentle-turn`）

制作方式：

- 背景 / 插画 / 结局：按本规范的风格块与场景描述文生图（16:9），统一缩放为 1920×1080，不透明底，webp（质量 82）；下方 28% 只铺简洁地面，不放关键主体。
- 立绘：以站点既有 AI 立绘 `public/images/characters/*.webp` 为参考重绘为国风扁平矢量风格，纯色底出图后抠像，转 900×1400 透明底 webp（质量 90）；同一角色各变体取景框统一（宽度以 900 为限，人物贴底，头部上沿距顶约 15% 画布高）。
- 登记与替换：清单 `scripts/art/raster-assets.json` 记录这些 `assetId` 与版本号，生成器据此跳过 SVG 产出、从 webp 文件头读取尺寸写入 manifest；重出图时覆盖同名 webp 并把版本号 +1。

### 1.2 第三章新增 AI 位图资产（14 个）

第三章《摘星台的琴》新增 14 个 AI 生成位图（webp），`assetId` 为首次登记，`version` 记为 1，`status` 为 `approved`：

- 背景 3 张：`bg-tingyu-night`（听雨殿·夜）、`bg-zhaixing-qinroom`（摘星台琴室）、`bg-luofeng-altar`（落枫山祭坛）
- 插画 4 张：`ill-qin-unveil`（掀开白布的古琴）、`ill-xuanxiao-vision`（十二年前的幻象）、`ill-ruokui-string`（断琴弦与红绳）、`ill-stone-gate-open`（缓缓开启的石门）
- 立绘 3 张：`char-xuanxiao-human-{calm-front,alert-front,alert-turn}`（玄霄人形，独立目录 `characters/xuanxiao-human/`）
- 结局 3 张：`ending-qin-echo`、`ending-sealed-terrace`、`ending-gate-opens`
- 章节封面 1 张：`cover-zhaixing`（`chapterId = game-3`）

画面一律忠于第三章正文：古琴为**七弦**、琴身内侧有暗红半片枫叶纹路；玄霄按本章正文画**人形**（黑袍、花白头发、右脸伤疤、左手黑护腕刻半片枫叶）；
石门只画开启与门缝幽光，**不画门后有什么**；所有画面不出现可读文字。

## 2. 目录与命名

```text
public/game-assets/
  world/            世界观设定图（当前为空，保留目录）
  backgrounds/      场景背景
  characters/       人物立绘（每位角色一个目录）
    lijunying/ ruokui/ xuanxiao/ xiaoruyu/ milinna/ liye/
  illustrations/    剧情关键插画
  items/            道具
  clues/            线索
  chapters/         章节封面
  endings/          结局插画
  ui/               对话 UI 素材
```

`assetId` 命名规则：

- 背景 `bg-*`、插画 `ill-*`、道具 `item-*`、线索 `clue-*`、封面 `cover-*`、结局 `ending-*`、UI `ui-*`、世界 `world-*`；
- 人物立绘 `char-<目录>-<表情>-<姿态>`，表情 ∈ `calm`（平静）/ `alert`（警觉）/ `gentle`（温和），姿态 ∈ `front`（正面半身）/ `turn`（四分之三侧身）；
- 既有 AI 图登记为 `photo-char-<id>` / `photo-scene-*`。

## 3. 资产状态与发布规则

`draft → review → approved → published → archived`（后端有对应状态流转接口与审计日志）。

- **只有 `approved` / `published` 的资产可以进入正式剧情**；注册表与后端清单接口都只返回这两种状态。
- 替换图片会生成新版本（`version + 1`）并保留历史；剧情引用的是 `assetId`，路径变化不影响节点数据。
- 管理能力：上传/替换、版本管理、审核状态、正式发布、资源引用检查、未使用资源检查、图片缺失检测。

## 4. 角色视觉档案（六位主要角色）

标准形象以站点既有 AI 立绘 `public/images/characters/*.webp` 为**已确认形象**（登记为 `photo-char-*`，状态 `published`）。
本批立绘在发型、发色、年龄、服装上向其对齐；同一角色的 6 张变体只有五官表情与姿态不同。
其中剧情实际引用的 14 张为 AI 位图（以已确认形象为参考重绘，见 §1.1），其余 22 张仍为手写 SVG。

| 角色 | characterId | 目录 | 主色（取自 `src/data/characters.ts`） | 形象要点 |
| --- | --- | --- | --- | --- |
| 李俊颖 | `li-junying` | `lijunying` | 玄黑 `#17171b` / 暗金 `#b08d57` / 玉青 `#7fb8a8` | 青年皇子；玄衣金带，肩伤未愈时神情仍沉稳 |
| 若葵 | `ruokui` | `ruokui` | 浅青 `#a8d5cf` / 月白 `#eef2ee` / 淡金 `#e3c98a` | 化形妖兽；月白衣裙、发挽脑后、手腕红绳 |
| 玄霄 | `xuanxiao` | `xuanxiao` | 银白 `#e6e7ea` / 秋金 `#d9a441` / 枫红 `#b93226` | **猫首狐身**的妖兽（非人形），银白与秋金毛色 |
| 萧如玉 | `xiao-ruyu` | `xiaoruyu` | 月白 `#eceff0` / 玉色 `#b9cfc6` / 浅灰 `#9aa0a3` | 端庄医女出身的王后；月白与玉色，衣饰克制 |
| 芈琳娜 | `mi-linna` | `milinna` | 鎏金 `#c9a24a` / 赤红 `#9c2a22` / 深棕 `#4a2f22` | 深紫宫装、金饰繁复、华贵强势 |
| 李烨 | `li-ye` | `liye` | 玄黑 `#15151a` / 暗金 `#a8834c` / 铁灰 `#5c6068` | 中年君王；玄金礼服、鬓边白发 |

每位角色的立绘 `assetId`：`char-<目录>-{calm|alert|gentle}-{front|turn}`（共 6 张 / 人，合计 36 张）。

**玄霄人形立绘（第三章）**：第三章正文写玄霄以人形出场，因此另立一组 `char-xuanxiao-human-*`（独立目录 `characters/xuanxiao-human/`，3 张），
按本章正文绘制；`characters/xuanxiao/` 下既有的 6 张猫首狐身 SVG 保持不动，仍用于站点与既有的世界探索。两者形象冲突属内容问题，待作者定夺。

## 5. 场景背景（14 张）

| assetId | 场景 | sceneId |
| --- | --- | --- |
| `bg-fengguo-capital` | 枫国王城 | `scene-city` |
| `bg-wusheng-street` | 无声之城街道 | `scene-wusheng-street` |
| `bg-palace-hall` | 王宫内部·承明殿 | `scene-palace-hall` |
| `bg-ruyi-interior` | 如意坊室内 | `scene-ruyi` |
| `bg-ruyi-gate` | 如意坊门口 | `scene-ruyi-gate` |
| `bg-luofeng-trail` | 落枫山山道 | `scene-luofeng` |
| `bg-luofeng-night` | 落枫山夜景 | `scene-luofeng-night` |
| `bg-zhaixing-terrace` | 摘星台 | `scene-zhaixing` |
| `bg-forbidden-gate` | 禁地入口 | `scene-forbidden-gate` |
| `bg-stone-chamber` | 神秘石室 | `scene-stone-chamber` |
| `bg-tingyu-courtyard` | 听雨殿庭院 | `scene-tingyu` |
| `bg-tingyu-night` | 听雨殿·夜（第三章新增） | `scene-tingyu-night` |
| `bg-zhaixing-qinroom` | 摘星台琴室（第三章新增） | `scene-zhaixing-qinroom` |
| `bg-luofeng-altar` | 落枫山祭坛（第三章新增） | `scene-luofeng-altar` |

## 6. 关键剧情插画（11 张）

`ill-wusheng-panorama`（无声之城全景）、`ill-luofeng-ambush`（落枫山伏击）、`ill-black-qi`（黑气侵入身体）、
`ill-ruyi-awake`（如意坊醒来）、`ill-ruokui-lingxi`（若葵发现异常灵息）、`ill-half-maple`（半片枫叶印记）、
`ill-qin-forbidden-clue`（古琴与禁地相关的已知线索）。

**内容边界**：只表现已发布正文（第一至第三章）中的内容；不得表现伏击者身份、黑气来源、禁地石门之后、
玄霄是否清白等未公开设定。伏击者只能画成模糊黑影。

## 7. 道具与线索（7 组）

| assetId | 内容 | 造型要点 |
| --- | --- | --- |
| `item-guqin` | 古琴 | **七弦、十三徽、长条形琴身、岳山与龙龈、雁足** |
| `item-konghou` | 箜篌 | **竖琴形、曲颈、多根弦、凤首装饰**（轮廓必须与古琴截然不同） |
| `item-ancient-book` | 古籍 | 线装、泛黄纸页 |
| `item-key-letter` | 关键书信 | 无署名信封 + 一片干枯枫叶 |
| `clue-half-maple-leaf` | 半片枫叶 | 暗红，只有半边完整 |
| `clue-lingxi-trace` | 灵息痕迹 | 青白灵光与一缕黑气交缠 |
| `clue-mystery-mark` | 神秘印记 | 抽象的半叶形符纹，不揭示含义 |

## 8. 章节封面与结局插画

- 章节封面：`cover-wusheng`（《无声之城》，`chapterId = game-2`）、`cover-zhaixing`（《摘星台的琴》，`chapterId = game-3`）。
- 结局插画：`ending-ruyi-lamp`（如意坊的灯）、`ending-palace-return`（宫门在望）、`ending-night-luofeng`（夜探落枫山）；
  第三章新增 `ending-qin-echo`（琴音已响）、`ending-sealed-terrace`（封锁）、`ending-gate-opens`（石门之前）。

## 9. UI 资产

`ui-paper-texture`（可平铺宣纸纹理，512×512）、`ui-nameplate`（姓名牌底板，640×96）。

## 9.1 静态产物文件数

> **2026-12-24 更新**：产品负责人确认静态产物的 **99 个文件上限已解除**，新增资产不再受该上限约束。
> 新增资产后仍建议核对 `find dist -type f | wc -l` 与总体积，避免无节制膨胀。

生成器 `scripts/art/generate-assets.mjs` 仍用 `OMIT` 集合跳过未被剧情引用的可选资产
（`world-fengguo-map`、`ui-maple-corner`）。站点配图（`public/images/`）与剧情资产分开计数，但都进同一个静态产物。

历史记录：接入节气活动页后产物为 97 个文件（新增 `public/images/events/dongzhi-hero.svg`），
接入历史大事件卷首插画后为 98 个文件（新增 `public/images/history/milinna-palace-move.webp`）；
第三章接入后新增 14 个 AI 位图与 1 个 BGM 音频（`public/audio/zhaixing-theme.mp3`），当前产物 114 个文件。

BGM 音频不属于图片资产体系：放在 `public/audio/`，由 `src/game/audio/` 的音频管理器按固定路径引用，
**不登记进 `manifest.json`**，也不占用 `public/game-assets/` 的资产一致性约束。
活动页配图仍按「一节日一图」控制，历史插画仍按「一事件一图」控制。

### 9.2 历史大事件插画（站点页面）

- 一事件一图，放在 `public/images/history/<事件 id>.webp`：1920×1080、不透明底、webp（质量 82），与站点既有 AI 图（`public/images/`）同一套国风写实画面；人物以 `public/images/characters/*.webp` 已确认形象为参考重绘。
- 画面与正文遵守同一条内容边界：未载设定（宫名、规制、仪程等）不画成定论，不出现匾额文字；需要说明的写进该事件的 `imageCaption`。
- 同一张图三处复用：详情页卷首图（裱画式画框 + 题注）、时间轴缩略图、今日大事件头图。无图条目三处都不显示。
- 页面装饰（回纹角花、时间轴节点、空状态卷轴）是 `src/history/HistoryArt.tsx` 里内联的手写 SVG，不落静态文件、不占名额。

## 10. 既有 AI 图登记

`public/images/characters/*.webp`（8 张）与 `public/images/scenes/*.webp`（5 张）登记为 `photo-*`，状态 `published`，
继续用于人物志与世界探索页；剧情节点不使用它们，避免两种画风在同一场景内混用。

## 11. 已知缺口

见交付报告中的「未完成事项」。剧情实际引用的资产为 AI 生成位图（第二章 28 个 §1.1 + 第三章 14 个 §1.2，合计 42 个），
其余 SVG 为手写矢量原创图；未被剧情引用的 22 张立绘变体与 5 张背景仍为 SVG，若要统一为位图需另行安排。
第三章三张玄霄人形立绘的肩袖在原图边缘有裁切，如需完整可见需重出。
