import { chapters as novelChapters, parseBlocks } from '../../data/chapters'
import { findStoryChapter, storyChapters } from './story'
import type { ChapterSummary, ClueSummary, EndingSummary, PendingPlaceholder, RelationshipState, SceneSummary } from '../api/contract'

const firstParagraph = (source: string) => {
  const first = parseBlocks(source).find((b) => b.type === 'p')
  return first && first.type === 'p' ? first.text : ''
}

/** 剧情主线目录：条目已发布；已有剧情数据的章节标记为可玩 */
export const gameChapters: ChapterSummary[] = novelChapters.map((c) => {
  const story = findStoryChapter(`game-${c.id}`)
  return {
    id: `game-${c.id}`,
    number: c.number,
    title: c.title,
    sourceChapterId: c.id,
    cover: c.cover,
    coverAlt: c.coverAlt,
    status: 'published',
    version: story?.version ?? 1,
    playable: !!story,
    note: story ? story.note : '改编内容待作者确认',
    summary: story ? story.summary : firstParagraph(c.source),
    ...(story ? { coverAssetId: story.coverAssetId, unlocked: true } : {}),
  }
})

/** 世界探索场景：场景条目已发布，可调查物件待作者确认 */
export const scenes: SceneSummary[] = [
  {
    id: 'scene-ruyi',
    name: '如意坊',
    image: 'images/scenes/ruyi-workshop.webp',
    imageAlt: '如意坊书房：青灯、信笺与窗外的红枫',
    description: '若葵在王城之外开的铺子，替人传信、解忧、调解纠纷。',
    status: 'published',
    investigable: false,
    note: '可调查物件与调查结果文案待作者确认',
  },
  {
    id: 'scene-luofeng',
    name: '落枫山',
    image: 'images/scenes/falling-maple-mountain.webp',
    imageAlt: '月色下的落枫山',
    description: '王城之外的山林，山道旁有一座废弃的驿亭。十二年前，守山军曾镇守山中的禁地。',
    status: 'published',
    investigable: false,
    note: '可调查物件与调查结果文案待作者确认',
  },
  {
    id: 'scene-city',
    name: '枫国王城',
    image: 'images/scenes/home-maple.webp',
    imageAlt: '秋日枫林与远处的宫城',
    description: '枫国的王城，承明殿与听雨殿都在其中。十二年来不闻乐声。',
    status: 'published',
    investigable: false,
    note: '可调查物件与调查结果文案待作者确认',
  },
  {
    id: 'scene-zhaixing',
    name: '摘星台',
    image: 'images/scenes/tingyu-palace.webp',
    imageAlt: '窗前的琴与落枫',
    description: '王宫西北角的高台，台上有一间琴室。十二年前，那里曾是先王最喜欢的地方。',
    status: 'published',
    investigable: false,
    note: '可调查物件与调查结果文案待作者确认',
  },
  {
    id: 'scene-wusheng-street',
    name: '无声之城街道',
    image: '',
    imageAlt: '青石长街与紧闭的铺门',
    description: '王城的长街。十二年来不闻乐声，铺门开合之间只有脚步声。',
    status: 'published',
    investigable: false,
    note: '可调查物件与调查结果文案待作者确认',
  },
  {
    id: 'scene-palace-hall',
    name: '承明殿',
    image: '',
    imageAlt: '御案、奏折与烛台',
    description: '李烨批阅奏折的殿宇。密报与朱批都从这里发出。',
    status: 'published',
    investigable: false,
    note: '可调查物件与调查结果文案待作者确认',
  },
  {
    id: 'scene-ruyi-gate',
    name: '如意坊门口',
    image: '',
    imageAlt: '如意坊的门脸与老枫树',
    description: '如意坊临街的门脸。侍卫搜捕那一日，六个人就站在这里。',
    status: 'published',
    investigable: false,
    note: '可调查物件与调查结果文案待作者确认',
  },
  {
    id: 'scene-luofeng-night',
    name: '落枫山·夜',
    image: '',
    imageAlt: '月色下的山影与薄雾',
    description: '夜里的落枫山。伏击发生在山道深处。',
    status: 'published',
    investigable: false,
    note: '可调查物件与调查结果文案待作者确认',
  },
  {
    id: 'scene-tingyu',
    name: '听雨殿',
    image: '',
    imageAlt: '晒药的庭院与枫树',
    description: '萧如玉的住处。院中常年晒着药，窗边的木架上放着一只旧琴匣。',
    status: 'published',
    investigable: false,
    note: '可调查物件与调查结果文案待作者确认',
  },
  {
    id: 'scene-forbidden-gate',
    name: '禁地入口',
    image: '',
    imageAlt: '沉睡的石门与藤蔓',
    description: '落枫山深处的石门，沉睡了十二年。',
    status: 'published',
    investigable: false,
    note: '石门之后的设定待作者确认',
  },
  {
    id: 'scene-stone-chamber',
    name: '神秘石室',
    image: '',
    imageAlt: '石壁与尘封的石台',
    description: '山中一处不为人知的石室。',
    status: 'published',
    investigable: false,
    note: '石室内的物件与用途待作者确认',
  },
]

/** 线索档案：全部改写自已发布正文，不含未确认的设定（开发方案 §7.8） */
export const clues: ClueSummary[] = [
  {
    id: 'clue-lingxi-trace',
    title: '异常灵息',
    imageAssetId: 'clue-lingxi-trace',
    summary: '若葵的灵力探入李俊颖胸口时，一缕黑气主动缠了上来。它会吞噬灵力，还会模仿灵息——这不是寻常妖气留下的痕迹。',
    source: '第二章《无声之城》',
    sceneId: 'scene-ruyi',
    relatedCharacterIds: ['ruokui', 'li-junying'],
    status: 'published',
  },
  {
    id: 'clue-black-qi',
    title: '吞噬灵力的黑气',
    summary: '李俊颖体内的东西不是普通妖气：它会吞噬灵力，还会模仿灵息。袭击他的人，应该已经在伤口里留下了某种印记。',
    source: '第二章《无声之城》',
    sceneId: 'scene-ruyi',
    relatedCharacterIds: ['li-junying', 'ruokui'],
    status: 'published',
  },
  {
    id: 'clue-half-maple',
    title: '半片枫叶印记',
    imageAssetId: 'clue-half-maple-leaf',
    summary: '若葵以银针划过白纸，纸面显出暗红色的纹路，像一片枫叶，却只有半边完整。半年前，她在落枫山发现的受伤妖兽身上也有类似印记。',
    source: '第二章《无声之城》',
    sceneId: 'scene-luofeng',
    relatedCharacterIds: ['ruokui', 'li-junying'],
    status: 'published',
  },
  {
    id: 'clue-watched-ruyi',
    title: '被监视的如意坊',
    summary: '若葵查过印记的线索，每次刚有一点眉目，留下的痕迹就被清理干净。后来她还发现，有人在暗中监视如意坊。',
    source: '第二章《无声之城》',
    sceneId: 'scene-ruyi',
    relatedCharacterIds: ['ruokui'],
    status: 'published',
  },
  {
    id: 'clue-oral-order',
    title: '只有口谕的搜捕',
    summary: '侍卫周成奉命寻找大王子，却只有口谕，没有手谕。若葵问他：你们找的是大王子，还是一具尸体？',
    source: '第二章《无声之城》',
    sceneId: 'scene-ruyi',
    relatedCharacterIds: ['ruokui', 'li-junying'],
    status: 'published',
  },
  {
    id: 'clue-secret-report',
    title: '承明殿的密报',
    summary: '密报上只有短短一行字：落枫山伏击失败，大王子尚在人世。李烨随后提笔写下：查清萧如玉近日行踪。',
    source: '第二章《无声之城》',
    sceneId: 'scene-city',
    relatedCharacterIds: ['li-ye', 'xiao-ruyu', 'li-junying'],
    status: 'published',
  },
  {
    id: 'clue-anon-letter',
    title: '没有署名的信',
    imageAssetId: 'item-key-letter',
    summary: '信封没有署名，只有一片干枯的枫叶。信里只有一行字：摘星台的琴，还在。',
    source: '第二章《无声之城》',
    sceneId: 'scene-city',
    relatedCharacterIds: ['xiao-ruyu'],
    status: 'published',
  },
  {
    id: 'clue-old-qin-box',
    title: '听雨殿的旧琴匣',
    summary: '萧如玉窗边的木架上放着一只旧琴匣，边角已经磨损，匣子上落了薄薄一层灰。摘星台的箜篌曾奏过一曲《秋水》。',
    source: '第一章《禁音之国》',
    sceneId: 'scene-city',
    relatedCharacterIds: ['xiao-ruyu', 'li-junying'],
    status: 'published',
  },
  {
    id: 'clue-guqin',
    title: '摘星台的古琴',
    imageAssetId: 'item-guqin',
    summary: '琴身内侧慢慢浮现出一道暗红色的半片枫叶纹路，下方还有一行极小的字：以声为引，以血为门。',
    source: '第三章《摘星台的琴》',
    sceneId: 'scene-zhaixing',
    relatedCharacterIds: ['xiao-ruyu'],
    status: 'published',
  },
  {
    id: 'clue-soul-devour',
    title: '噬灵咒',
    summary: '国师说，李俊颖所中的不是普通妖气，而是封印之中诞生的噬灵咒。中咒之人若不能在七日之内找到解法，灵脉便会彻底枯竭。',
    source: '第三章《摘星台的琴》',
    sceneId: 'scene-city',
    relatedCharacterIds: ['li-ye', 'xiao-ruyu', 'li-junying'],
    status: 'published',
  },
  {
    id: 'clue-mountain-guard',
    title: '守山军',
    summary: '十二年前，枫国有一支守山军，只负责镇守落枫山深处的禁地。后来全军失踪，记录被销毁。传闻玄霄是守山军最后一任统领。',
    source: '第三章《摘星台的琴》',
    sceneId: 'scene-luofeng',
    relatedCharacterIds: ['ruokui', 'li-junying', 'xuanxiao'],
    status: 'published',
  },
  {
    id: 'clue-stone-gate',
    title: '禁地的石门',
    summary: '落枫山深处有一座沉睡了十二年的石门。琴音响起之后，它正在缓缓开启。',
    source: '第三章《摘星台的琴》',
    sceneId: 'scene-luofeng',
    relatedCharacterIds: [],
    status: 'published',
  },
]

/** 待作者确认的设定占位：只有标题，不进入发布版本（开发方案 §7.8） */
export const pendingPlaceholders: PendingPlaceholder[] = [
  { id: 'gap-melody', title: '音律谜题的具体设定', status: 'pending_author' },
  { id: 'gap-gate', title: '禁地石门与琴的互动细节', status: 'pending_author' },
  { id: 'gap-objects', title: '可调查物件清单与调查结果文案', status: 'pending_author' },
  { id: 'gap-deduction', title: '线索组合与推理选项', status: 'pending_author' },
  { id: 'gap-relations', title: '人物关系数值与事件', status: 'pending_author' },
  { id: 'gap-ambusher', title: '落枫山伏击者的身份与来历', status: 'pending_author' },
  { id: 'gap-black-qi-origin', title: '黑气（噬灵咒）的来源', status: 'pending_author' },
  { id: 'gap-xuanxiao-truth', title: '玄霄是否清白', status: 'pending_author' },
]

/** 结局配置：由剧情章节数据给出（不含未公开设定） */
export const endings: EndingSummary[] = storyChapters.flatMap((chapter) =>
  chapter.endings.map((e) => ({
    id: e.code,
    title: e.title,
    kind: e.kind,
    description: e.description,
    status: 'published' as const,
    illustrationAssetId: e.illustrationAssetId,
  })),
)

/** 人物关系配置：数值与触发事件待作者确认；前端只读 */
export const relationshipConfig: RelationshipState[] = []
