/**
 * 节日活动：由开发者在仓库内维护。
 *
 * 新增一个节日 = 在 festivalEvents 里加一项，并在 public/images/events/ 放好配图。
 * 展示窗口按每年循环（window.from / window.to 为 MM-DD），页面按当前日期自动判定
 * 「正在进行 / 即将到来 / 已结束」，不需要为每一年改代码。
 *
 * 说明：solstice 是数九的起点（冬至当天）。冬至在 12 月 21 日或 22 日，
 * 跨年会有一天的偏差，开发者可按当年实际日期调整这一项。
 *
 * 分类：所有活动统一归入「节日活动」集合，不再细分节气 / 传统 / 季节性等类别。
 * 活动之间只靠 id、展示窗口与内容本身区分；页面徽标与首页入口统一展示 FESTIVAL_CATEGORY。
 * 元旦窗口为每年 01-01 当天：12 月显示即将开始，1 月 1 日当天自动成为进行中活动并上线。
 */

export interface FestivalFact {
  label: string
  value: string
}

export interface FestivalDraw {
  /** 签名，如「一九」 */
  label: string
  /** 消寒图旧例口诀 */
  verse: string
  /** 枫国祝语 */
  wish: string
}

export interface FestivalGame {
  title: string
  desc: string
  action: string
  /** 签池：每一九一支 */
  draws: FestivalDraw[]
}

export interface FestivalLetter {
  title: string
  desc: string
  action: string
  /** 预填到如意坊的字段 */
  prefill: {
    to?: string
    title: string
    body: string
  }
}

/** 所有节日活动统一使用的集合名称（页面徽标 / 首页入口 / 活动页共用，不再细分活动类别） */
export const FESTIVAL_CATEGORY = '节日活动'

/** 点亮枫灯：每日一次，点亮后给出一段祝语并留下一条纪念记录 */
export interface FestivalLantern {
  title: string
  desc: string
  /** 未点亮时的按钮文案 */
  action: string
  /** 已点亮时的按钮文案 */
  litAction: string
  /** 点亮后展示的原创祝语池（按日期确定性取一条） */
  blessings: string[]
  /** 纪念记录抬头 */
  keepsake: string
}

/** 节日祝签：每日一签，抽取前密封，抽取后当天可反复查看 */
export interface FestivalFortune {
  title: string
  desc: string
  /** 未抽时的按钮文案 */
  action: string
  /** 已抽时的按钮文案 */
  drawnAction: string
  /** 签面印记，如「安」 */
  mark: string
  /** 已拆时的签纸抬头，如「今日平安签」 */
  slipLabel: string
  /** 密封时的签纸抬头，如「平安夜 · 今日平安签」 */
  sealedLabel: string
  /** 密封时的提示语 */
  sealedWish: string
  /** 签池 */
  draws: FestivalDraw[]
}

/** 圣诞礼物：每日一份，拆开前密封，拆开后当天可反复查看 */
export interface FestivalGift {
  title: string
  desc: string
  /** 未拆时的按钮文案 */
  action: string
  /** 已拆时的按钮文案 */
  openedAction: string
  /** 礼物卡抬头，如「圣诞夜 · 今夜的礼物」 */
  cardLabel: string
  /** 礼物池 */
  gifts: FestivalDraw[]
}

/** 今夜心愿：只保存在本机，可编辑可删除 */
export interface FestivalWish {
  title: string
  desc: string
  placeholder: string
  maxLength: number
  emptyText: string
}

export interface FestivalEvent {
  /** 唯一标识，同时用于本地存储键 */
  id: string
  /** 节日名 */
  name: string
  /** 页面小标 */
  kicker: string
  /** 活动主题 */
  title: string
  /** 展示窗口（每年循环，MM-DD） */
  window: { from: string; to: string }
  /** 数九起点（MM-DD）；不填则不启用数九玩法 */
  solstice?: string
  /** 头图（相对站点根目录） */
  image: string
  imageAlt: string
  /** 节日祝福（副标题），显示在主视觉上 */
  blessing?: string
  /** 主视觉上的进入活动按钮；target 为页面内区块名 */
  cta?: { label: string; target: string }
  /** 活动正文 */
  paragraphs: string[]
  /** 节气小知识 */
  facts: FestivalFact[]
  /** 站内小玩法 */
  game?: FestivalGame
  /** 点亮枫灯 */
  lantern?: FestivalLantern
  /** 节日祝签 */
  fortune?: FestivalFortune
  /** 圣诞礼物 */
  gift?: FestivalGift
  /** 今夜心愿 */
  wish?: FestivalWish
  /** 写信玩法：跳转如意坊并预填 */
  letter?: FestivalLetter
}

export const festivalEvents: FestivalEvent[] = [
  {
    id: 'dongzhi',
    name: '冬至',
    kicker: '二十四节气 · 一岁将尽',
    title: '数九 · 送暖',
    window: { from: '12-18', to: '12-26' },
    solstice: '12-21',
    image: 'images/events/dongzhi-hero.svg',
    imageAlt: '冬至夜的枫国王城：覆雪的宫檐下挂着成排红灯笼，长街空寂，远处层叠的楼阁隐在云雾里',
    paragraphs: [
      '冬至是枫国一年里最长的夜。此后白昼一日短过一日，短到连正午的日光都像只肯在檐角停一停。',
      '老话说冬至逢壬数九。从这一天起数八十一天，九九八十一天，冬天才算数完。枫国的孩子会在东墙上画九枝梅，每过一日添一瓣；画到第九枝的时候，春天就该来了。',
      '如意坊的青灯在冬至这日点得最久。若葵说，越是长夜，越要有人肯替你留一盏——哪怕只留到天亮。',
    ],
    facts: [
      { label: '节气', value: '二十四节气之第二十二' },
      { label: '三候', value: '蚯蚓结 · 麋角解 · 水泉动' },
      { label: '数九', value: '冬至起数九，计八十一天' },
      { label: '食', value: '南汤圆，北饺子；枫国只煮一碗热的' },
    ],
    game: {
      title: '抽一支消寒签',
      desc: '自冬至起数九，每日一签。签有九支，一九一签，九九八十一日才见得完。抽过的签留在这台设备上——集齐九支，这一冬就算数完了。',
      action: '抽今日的签',
      draws: [
        { label: '一九', verse: '一九二九不出手', wish: '愿你的炉子一直热着，有人替你添炭。' },
        { label: '二九', verse: '三九四九冰上走', wish: '愿你今年要等的那个人，也在等你。' },
        { label: '三九', verse: '五九六九沿河看柳', wish: '愿冷不冷到心里，热不热得长久。' },
        { label: '四九', verse: '七九河开', wish: '愿河开那日，有人肯陪你走一段。' },
        { label: '五九', verse: '八九雁来', wish: '愿你抬头时，看见的是要来的春天。' },
        { label: '六九', verse: '九九加一九', wish: '愿所有难熬的事，都只留在屋外。' },
        { label: '七九', verse: '泥润霜消', wish: '愿你翻过这一页，前面就是春天。' },
        { label: '八九', verse: '雁已北归，梅花未动', wish: '愿你走过的长夜，都记得有灯。' },
        { label: '九九', verse: '耕牛遍地走', wish: '愿此去经年，皆是坦途。' },
      ],
    },
    letter: {
      title: '给谁写一封暖帖',
      desc: '冬至这天，总有一句说不出口的话，想递到某个人手里。如意坊可以代写；落款写不写都行，信会留在这台设备上。',
      action: '去如意坊写一封',
      prefill: {
        to: '若葵',
        title: '冬至暖帖',
        body: '冬至安康。\n\n这一日昼最短，夜最长。我想说的都折在这封信里了，也不知你几时拆。\n\n——',
      },
    },
  },
  {
    id: 'christmas-eve-maple-lantern',
    name: '平安夜',
    kicker: '四时节气 · 节日特别企划',
    title: '枫灯寄愿',
    window: { from: '12-24', to: '12-24' },
    image: 'images/events/christmas-eve-hero.webp',
    imageAlt: '平安夜的枫国王宫：覆雪的宫檐下悬着一排排红色枫灯，暖黄的烛光映在雪地上，远处楼阁隐在深蓝的夜雾里，细雪无声落下',
    blessing: '愿今夜灯火长明，所念之人皆得平安。',
    cta: { label: '进入活动', target: 'lantern' },
    paragraphs: [
      '平安夜不是枫国的节气。二十四节气照旧是二十四个，一个不多，一个不少——这一夜只是枫国人自己挑出来、肯为彼此留一盏灯的日子。',
      '传说很久以前，有人在十二月的寒夜里把枫叶形状的红灯挂上宫檐，替远行未归的人照一段回家的路。后来这一夜便叫作平安夜：灯挂出去，是问一句「你可平安」；灯亮起来，是答一句「我还好」。',
      '如意坊的青灯今夜也点着。若葵说，平安夜不求什么大事，只求灯火长明，所念之人皆得平安。',
    ],
    facts: [
      { label: '类别', value: '节日特别企划 · 非二十四节气' },
      { label: '日期', value: '每年公历 12 月 24 日' },
      { label: '习俗', value: '悬枫灯 · 抽平安签 · 寄平安信' },
      { label: '灯火', value: '灯亮一整夜，不催人归' },
    ],
    lantern: {
      title: '点亮今夜的枫灯',
      desc: '枫国的平安夜，家家把枫叶灯挂上檐角。点亮一盏，是替自己、也替所念之人说一句「平安」。今夜每人只点一次，灯会替你亮到天亮。',
      action: '点亮今夜的枫灯',
      litAction: '今夜已点亮',
      keepsake: '枫灯寄愿 · 平安夜纪念',
      blessings: [
        '今夜枫灯已为你点亮。愿你走过的每一段夜路，都有人替你留着灯。',
        '灯亮在檐下，是替你说一句：我在这里，一切安好。',
        '愿今夜的风雪只落在门外，愿你屋里的烛火一夜不熄。',
        '灯是替远行的人留的。若你今夜也在路上，愿这盏灯照你一程。',
        '灯火不问归期。愿你所念之人，今夜也得一盏灯。',
        '一盏灯，一句平安。愿你今夜好梦，明日仍有热茶。',
        '愿枫国的雪落得轻些，愿你等的那封信，明日就到。',
      ],
    },
    fortune: {
      title: '抽一支平安签',
      desc: '平安夜的签只在这一夜开。签封着，拆开之前谁也不知道写的是什么；每人每夜只拆一支，拆过的签会留在这台设备上。',
      action: '抽今日的签',
      drawnAction: '今日已抽',
      mark: '安',
      slipLabel: '今日平安签',
      sealedLabel: '平安夜 · 今日平安签',
      sealedWish: '抽一支，看看今夜的平安签写的是什么。',
      draws: [
        { label: '灯下', verse: '灯在，人在', wish: '愿你今夜守着的这盏灯，替你等到了要等的人。' },
        { label: '归途', verse: '雪深不阻归人', wish: '愿你在路上，鞋袜是暖的，心也是暖的。' },
        { label: '檐角', verse: '檐角悬灯，照见旧时路', wish: '愿你回头时，还看得见来时的路与灯。' },
        { label: '平安', verse: '平安二字，抵过千言', wish: '愿你把平安带回家，也把平安带给想念的人。' },
        { label: '夜话', verse: '夜长话短', wish: '愿今夜有人陪你把话说完，不必赶在天亮前。' },
        { label: '远信', verse: '一纸抵万金', wish: '愿你写下的那封信，能落到该落的人手里。' },
        { label: '守岁', verse: '灯不熄，夜不寒', wish: '愿你今夜不冷，明日不慌。' },
        { label: '明朝', verse: '雪停之后是晴', wish: '愿明早推门，雪已停了，路上有人扫过。' },
      ],
    },
    wish: {
      title: '今夜心愿',
      desc: '写下今夜的一个心愿。心愿只留在这台设备上，不会上传，也不与剧情存档相连。',
      placeholder: '愿今夜……',
      maxLength: 60,
      emptyText: '还没有心愿。写下一句，它会留在这台设备上。',
    },
    letter: {
      title: '写一封平安信',
      desc: '平安夜总有一句话想递出去。如意坊可以代写；收信人由你挑，落款写不写都行，信会留在这台设备上。',
      action: '去如意坊写一封',
      prefill: {
        title: '平安夜的祝愿',
        body: '平安夜安好。\n\n今夜檐下挂了一盏枫灯，灯是替我留的。\n\n愿你灯火长明，岁岁平安。\n\n——',
      },
    },
  },
  {
    id: 'christmas-day-star-lantern',
    name: '圣诞节',
    kicker: '四时节气 · 节日特别企划',
    title: '星灯赠礼',
    window: { from: '12-25', to: '12-25' },
    image: 'images/events/christmas-day-hero.webp',
    imageAlt: '圣诞夜的枫国王宫：覆雪的宫檐下悬着一盏盏星形灯，台阶与门边摆着红金纸包好的礼物匣，暖光映在雪地上，远处楼阁隐在深蓝的夜雾里',
    blessing: '愿今夜星光落满檐角，所赠之人皆得欢喜。',
    cta: { label: '进入活动', target: 'gift' },
    paragraphs: [
      '圣诞节同样不是枫国的节气。二十四节气照旧是二十四个，一个不多，一个不少——这一夜在枫国叫作「赠礼夜」，是平安夜之后、人们把礼物放到门口的那一天。',
      '枫国的老人说，星灯是替送礼的人点的：灯挂在檐下，礼物放在阶前，不署名，也不问是谁放的。收的人只管拆，拆完把盒子留在门口，明年再放一份回去。',
      '如意坊的青灯今夜照旧点着。若葵说，送出去的礼物不必问去处；只要有一盏灯肯亮着，就有人记得你。',
    ],
    facts: [
      { label: '类别', value: '节日特别企划 · 非二十四节气' },
      { label: '日期', value: '每年公历 12 月 25 日' },
      { label: '习俗', value: '悬星灯 · 拆礼物 · 抽圣诞签' },
      { label: '礼物', value: '放在阶前，不署名' },
    ],
    lantern: {
      title: '点亮今夜的星灯',
      desc: '圣诞夜的枫国人家，檐下挂的是星形灯。点亮一盏，是替送礼的人留个记号；今夜每人只点一次，灯会亮到天亮。',
      action: '点亮今夜的星灯',
      litAction: '今夜已点亮',
      keepsake: '星灯赠礼 · 圣诞夜纪念',
      blessings: [
        '星灯已为你点亮。愿你送出去的那份心意，今夜就有人收下。',
        '灯挂在檐下，礼物放在阶前。愿你今年要送的人，正好推门看见。',
        '愿今夜的风雪绕开门口那盏灯，也绕开你等的那条路。',
        '灯亮着，就是有人记得你。愿你今夜也被谁记得。',
        '愿你拆开的那份礼物，不贵重，却正好是你想要的。',
        '一盏星灯，一句赠言。愿你送出的欢喜，明日还在。',
        '愿枫国的雪落得轻些，愿你门口的礼物盒，明早还在原处。',
      ],
    },
    gift: {
      title: '拆一份圣诞礼物',
      desc: '圣诞夜的礼物放在阶前，不署名。盒子里是什么，拆开之前谁也不知道；每人每夜只拆一份，拆过的礼物会留在这台设备上。',
      action: '拆开今夜的礼物',
      openedAction: '今日已拆',
      cardLabel: '圣诞夜 · 今夜的礼物',
      gifts: [
        { label: '一盏小星灯', verse: '檐下挂的那种小灯，夜里会自己亮', wish: '愿它替你照一段夜路。' },
        { label: '一枚枫叶书签', verse: '夹在书里，像把秋天留住了', wish: '愿你读到的下一段故事，是好结局。' },
        { label: '一包如意坊的茶', verse: '若葵说，冬夜喝这个最暖', wish: '愿你今夜有热茶，不必独饮。' },
        { label: '一张空白信笺', verse: '想写给谁，就写给谁', wish: '愿你有话可说，也有人可寄。' },
        { label: '一截红绳', verse: '系在手腕上，说是能挡住风雪', wish: '愿你今年要走的路，都有人陪。' },
        { label: '一只小木铃', verse: '摇一摇，声音像雪落在瓦上', wish: '愿你听见它时，正好有人推门。' },
        { label: '一包桂花糖', verse: '甜得刚好，不腻', wish: '愿你今年剩下的日子，都带点甜。' },
        { label: '一枚旧铜钱', verse: '枫国孩子说，捡到它的人一年不愁', wish: '愿你明年的烦心事，都比这枚铜钱轻。' },
      ],
    },
    fortune: {
      title: '抽一支圣诞签',
      desc: '圣诞夜的签只在这一夜开。签封着，拆开之前谁也不知道写的是什么；每人每夜只拆一支，拆过的签会留在这台设备上。',
      action: '抽今日的签',
      drawnAction: '今日已抽',
      mark: '星',
      slipLabel: '今日圣诞签',
      sealedLabel: '圣诞夜 · 今日圣诞签',
      sealedWish: '抽一支，看看今夜的圣诞签写的是什么。',
      draws: [
        { label: '赠礼', verse: '礼轻，心意重', wish: '愿你送出去的东西，都不必解释。' },
        { label: '星灯', verse: '灯在檐下，星在天上', wish: '愿你抬头有星，低头有灯。' },
        { label: '归人', verse: '雪夜有人敲门', wish: '愿今夜敲门的，是你等的那个人。' },
        { label: '回礼', verse: '一盒换一盒', wish: '愿你送出的欢喜，明年会回到你手里。' },
        { label: '暖手', verse: '手炉不熄', wish: '愿你今夜有热茶，有人陪。' },
        { label: '旧约', verse: '去年的盒子还在', wish: '愿你说过的话，都还作数。' },
        { label: '夜雪', verse: '雪落无声', wish: '愿你心里那点事，今夜可以先放下。' },
        { label: '明朝', verse: '雪停见晴', wish: '愿明早推门，门口多出一份礼物。' },
      ],
    },
    wish: {
      title: '今夜心愿',
      desc: '写下今夜的一个心愿。心愿只留在这台设备上，不会上传，也不与剧情存档相连。',
      placeholder: '愿今夜……',
      maxLength: 60,
      emptyText: '还没有心愿。写下一句，它会留在这台设备上。',
    },
    letter: {
      title: '写一封圣诞信',
      desc: '圣诞夜总有一句话想递出去。如意坊可以代写；收信人由你挑，落款写不写都行，信会留在这台设备上。',
      action: '去如意坊写一封',
      prefill: {
        title: '圣诞夜的赠言',
        body: '圣诞夜安好。\n\n今夜檐下挂了一盏星灯，阶前放了一份礼物，都是替我留的。\n\n愿你星光满檐，岁岁欢喜。\n\n——',
      },
    },
  },
  {
    id: 'new-year-day',
    name: '元旦',
    kicker: '岁时 · 一元复始',
    title: '岁启新元',
    window: { from: '01-01', to: '01-01' },
    image: 'images/events/new-year-hero.webp',
    imageAlt:
      '枫国新岁元旦的黎明：覆雪的中式宫殿群矗立山巅，金色朝阳从云海升起，檐下悬着朱红灯笼，前景是覆雪的红梅与枫枝',
    blessing: '愿旧岁风霜皆成序章，新岁晨光所照，皆是坦途。',
    cta: { label: '进入活动', target: 'lantern' },
    paragraphs: [
      '元旦不是枫国的节气。二十四节气照旧是二十四个，一个不多，一个不少——这一日只是岁序翻过旧页，枫国人推开新门的日子。',
      '传说枫国旧俗，元旦天亮前，家家把檐下最后一盏旧灯取下，换上新糊的红纸灯。灯亮起来的时候，要对身边的人说一句「新岁安好」；旧年的风雪便留在门外，不再跟人进屋。',
      '如意坊的青灯这一日也亮得早。若葵说，新岁不求事事圆满，只愿每个人写下的心愿，都能在往后的日子里慢慢长成。',
    ],
    facts: [
      { label: '类别', value: '岁时节日 · 非二十四节气' },
      { label: '日期', value: '每年公历 1 月 1 日' },
      { label: '习俗', value: '换新灯 · 抽新岁签 · 写新岁信' },
      { label: '寓意', value: '一元复始，万象更新' },
    ],
    lantern: {
      title: '点亮新岁的第一盏枫灯',
      desc: '枫国的元旦，家家把檐下的旧灯换成新糊的红纸灯。点亮一盏，是替自己、也替所念之人道一句「新岁安好」。今日每人只点一次，灯会替你亮到天亮。',
      action: '点亮新岁枫灯',
      litAction: '新岁灯已点亮',
      keepsake: '岁启新元 · 元旦纪念',
      blessings: [
        '新岁第一盏灯已为你点亮。愿旧年的风雪留在门外，今岁的晨光落在你肩上。',
        '灯换新纸，岁换新章。愿你走过的路都有回响，所念之人皆在身旁。',
        '愿新岁的每一个清晨，都有一盏灯替你照见前路，也照见归途。',
        '旧岁已尽，新岁初启。愿你心里那点未凉的光，陪你走过一整个春天。',
        '愿你在新的一年里，所求皆有回音，所行皆是坦途。',
        '一盏新灯，一句新岁安好。愿你今年提起的事，都能笑着说完。',
        '愿新岁的风把旧年的尘轻轻吹散，留下的都是值得的人与事。',
      ],
    },
    fortune: {
      title: '抽一支新岁签',
      desc: '元旦的签只在这一日开。签封着，拆开之前谁也不知道写的是什么；每人每日只拆一支，拆过的签会留在这台设备上。',
      action: '抽今日的新岁签',
      drawnAction: '今日已抽',
      mark: '元',
      slipLabel: '今日新岁签',
      sealedLabel: '元旦 · 今日新岁签',
      sealedWish: '抽一支，看看新岁的第一支签写的是什么。',
      draws: [
        { label: '启元', verse: '一元复始，万象更新', wish: '愿新岁第一天，就有一件小事值得你欢喜。' },
        { label: '晨光', verse: '雪尽日出，檐角先明', wish: '愿你往后的路，越走越亮堂。' },
        { label: '长明', verse: '灯换新纸，心火不熄', wish: '愿你去年的那点热爱，今年还在。' },
        { label: '归途', verse: '风从旧岁来，人向新岁去', wish: '愿你无论走多远，都有人等你回家。' },
        { label: '故人', verse: '岁序更新，故人如旧', wish: '愿你惦念的人，今年仍能常常见面。' },
        { label: '新章', verse: '旧页已合，新墨初干', wish: '愿你未写完的故事，今年都有好下文。' },
        { label: '山海', verse: '山海不远，来日方长', wish: '愿你今年想去的地方，都能成行。' },
        { label: '长安', verse: '岁岁常欢，万事胜意', wish: '愿你和身边的人，一年到头平平安安。' },
      ],
    },
    wish: {
      title: '新岁心愿',
      desc: '写下新岁的一个心愿。心愿只留在这台设备上，不会上传，也不与剧情存档相连。',
      placeholder: '愿新岁……',
      maxLength: 60,
      emptyText: '还没有心愿。写下一句，它会留在这台设备上。',
    },
    letter: {
      title: '写一封新岁信',
      desc: '新岁第一天，总有一句话想递给某个人。如意坊可以代写；收信人由你挑，落款写不写都行，信会留在这台设备上。',
      action: '去如意坊写一封',
      prefill: {
        title: '新岁启封',
        body: '新岁安好。\n\n旧岁的风雪已经落在身后，今日晨光初起，万象更新。\n\n愿你新岁平安顺遂，所念皆有回响。\n\n——',
      },
    },
  },
]

/** 活动在本地存储中的键（与站点既有 qf-rk: 前缀一致，与游戏数据 qf-game: 隔离） */
export const festivalStorageKey = (eventId: string): string => `qf-rk:event:${eventId}`
