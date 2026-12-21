export interface Relation {
  name: string
  id?: string
  note: string
}

export interface Character {
  id: string
  name: string
  identity: string
  faction: string
  appear: string
  image: string
  short: string
  quote?: string
  palette: { name: string; hex: string }[]
  keywords: string[]
  relations: Relation[]
  bio: string[]
}

export const characters: Character[] = [
  {
    id: 'li-junying',
    name: '李俊颖',
    identity: '枫国大王子 · 皇子',
    faction: '枫国王室',
    appear: '第一章登场',
    image: 'images/characters/li-junying.webp',
    short: '玄衣金带，眉目清隽。成人礼那日，他在满城无声的宫道里，先去看了一眼听雨殿。',
    quote: '萧王后与儿臣有没有血缘，并不影响她是儿臣的母亲。',
    palette: [
      { name: '玄黑', hex: '#17171b' },
      { name: '暗金', hex: '#b08d57' },
      { name: '玉青', hex: '#7fb8a8' },
    ],
    keywords: ['温润', '坚定', '成人礼', '落枫山'],
    relations: [
      { name: '萧如玉', id: 'xiao-ruyu', note: '养母' },
      { name: '芈琳娜', id: 'mi-linna', note: '生母' },
      { name: '李烨', id: 'li-ye', note: '父王' },
      { name: '若葵', id: 'ruokui', note: '故人' },
    ],
    bio: [
      '枫国大王子，李烨与芈琳娜之子。五岁以前，他一直由萧如玉教养；芈琳娜生下他之后，才以生母的身份将他带回身边。',
      '他始终记得，小时候是谁抱着他看雪，谁在他生病时守了一整夜，谁教他不要因为一个人的身份而轻贱另一个人。',
      '年幼时他曾随侍卫外出游历，在山中遇见一只奄奄一息的小兽，从怀里拿出一枚邻国进贡的罗幻丹，犹豫片刻，放在它面前。那件事，他后来再也没有对谁提起。',
      '成年礼当日，他在百官面前没有向芈琳娜赔礼，只说了一句「儿臣并未说错话」，随后以身体不适为由先行告退。当晚，他独自出城查探妖患，在落枫山误入幻阵，重伤之下被若葵带回如意坊。',
    ],
  },
  {
    id: 'ruokui',
    name: '若葵',
    identity: '如意坊主人 · 妖兽化形',
    faction: '如意坊',
    appear: '第一章登场',
    image: 'images/characters/ruokui.webp',
    short: '替人传信、解忧、调解纠纷。她能感知人心，却从不替人做决定。',
    quote: '如意坊也不是替人断是非的地方。',
    palette: [
      { name: '浅青', hex: '#a8d5cf' },
      { name: '月白', hex: '#eef2ee' },
      { name: '淡金', hex: '#e3c98a' },
    ],
    keywords: ['青灯', '信笺', '化形', '感知人心'],
    relations: [
      { name: '李俊颖', id: 'li-junying', note: '故人' },
      { name: '玄霄', id: 'xuanxiao', note: '相识' },
    ],
    bio: [
      '如意坊的主人。有人想见，有人想说，有人想道歉，便由她替他们递个话。至于最后能不能和好，她管不了，也不想管。',
      '很多年前，她还只是一只刚刚修炼不久的小兽，受了重伤，连站起来都很困难。一个雨夜，一个少年从山路经过，没有驱赶她，也没有因为她是一只妖兽便拔剑。',
      '她吞下那枚罗幻丹后，身体发生了变化。再后来，她学会了化形，也逐渐拥有了感知人心的能力——那是她记了许多年的感觉。',
      '她见过玄霄，也知道李俊颖身上那几道爪痕不是玄霄留下的。可枫国没有人愿意听她解释。',
    ],
  },
  {
    id: 'xiao-ruyu',
    name: '萧如玉',
    identity: '枫国王后 · 曾为医女',
    faction: '听雨殿',
    appear: '第一章登场',
    image: 'images/characters/xiao-ruyu.webp',
    short: '曾经令天下闻名的医女，如今像一株被遗忘在深宫里的秋兰。',
    quote: '人不能因为后来吃了苦，就说当初的真心是错的。',
    palette: [
      { name: '月白', hex: '#eceff0' },
      { name: '玉色', hex: '#b9cfc6' },
      { name: '浅灰', hex: '#9aa0a3' },
    ],
    keywords: ['医女', '箜篌', '摘星台', '听雨殿'],
    relations: [
      { name: '李俊颖', id: 'li-junying', note: '养子' },
      { name: '李烨', id: 'li-ye', note: '夫君' },
      { name: '芈琳娜', id: 'mi-linna', note: '同在宫中' },
    ],
    bio: [
      '听雨殿的主人。她曾是枫国最受宠爱的王后，也是曾经令天下闻名的医女——行走乡野时，她救过受伤的士兵，也救过后来的国王。',
      '她曾在王城最高的摘星台上奏过一曲《秋水》。那一夜，连宫墙外的百姓都听见了。',
      '如今摘星台空置多年，台上的箜篌不知被收到了何处。她把旧琴匣留在窗边的木架上，边角已经磨损，匣子上落了薄薄一层灰。',
      '成人礼那日，她替李俊颖理了理衣领，只说：「今日之后，你便真正长大了。以后做事，要多想一想。」',
    ],
  },
  {
    id: 'mi-linna',
    name: '芈琳娜',
    identity: '邻国公主 · 枫国王后',
    faction: '枫国后宫',
    appear: '第一章登场',
    image: 'images/characters/mi-linna.webp',
    short: '华贵、强势。她的举止始终像是在提醒所有人：她不是枫国人。',
    quote: '你是本宫的亲生儿子，日后要继承枫国，不能总把心思放在一个无关紧要的人身上。',
    palette: [
      { name: '鎏金', hex: '#c9a24a' },
      { name: '赤红', hex: '#9c2a22' },
      { name: '深棕', hex: '#4a2f22' },
    ],
    keywords: ['华贵', '控制', '压迫', '王后'],
    relations: [
      { name: '李烨', id: 'li-ye', note: '夫君' },
      { name: '李俊颖', id: 'li-junying', note: '亲子' },
      { name: '萧如玉', id: 'xiao-ruyu', note: '同在宫中' },
    ],
    bio: [
      '来自邻国的公主。两国交战，枫国战败；为了平息战事，枫国迎娶了她。自那以后，宫里的许多事情都变了。',
      '即便已经在这里生活多年，她的举止依旧像是在提醒所有人：她不是枫国人，也从来没有打算成为一个真正的枫国人。',
      '她入宫之后，枫国十二年不闻乐声。民间乐器尽数收缴，宫中更是连一声弦响都不许有。',
      '成人礼上，她当着百官的面，要李俊颖往后少去听雨殿。',
    ],
  },
  {
    id: 'li-ye',
    name: '李烨',
    identity: '枫国国王 · 曾为将军',
    faction: '枫国王室',
    appear: '第一章登场',
    image: 'images/characters/li-ye.webp',
    short: '玄金礼服，鬓边添了些白发，眉眼间依稀还看得出年轻时的锋利。',
    quote: '今日先行礼，其他事以后再说。',
    palette: [
      { name: '玄黑', hex: '#15151a' },
      { name: '暗金', hex: '#a8834c' },
      { name: '铁灰', hex: '#5c6068' },
    ],
    keywords: ['君王', '将军', '隐忍', '疲惫'],
    relations: [
      { name: '萧如玉', id: 'xiao-ruyu', note: '王后' },
      { name: '芈琳娜', id: 'mi-linna', note: '王后' },
      { name: '李俊颖', id: 'li-junying', note: '长子' },
    ],
    bio: [
      '枫国国王。尚未登基时，他曾在战场附近遇见医女萧如玉，后来带她回宫，立她为后。',
      '那几年，他时常陪她去摘星台。宫里人都说，陛下最喜欢听王后弹箜篌。',
      '两国交战，枫国战败。为平息战事，他迎娶了邻国公主芈琳娜。',
      '成人礼上，他只说了一句「放肆」，便足以让满殿的人低下头。',
    ],
  },
  {
    id: 'lie',
    name: '烈',
    identity: '焱国妖王 · 男二',
    faction: '焱国',
    appear: '后续登场',
    image: 'images/characters/lie.webp',
    short: '墨黑衣袍，琥珀色眼睛。冷峻、危险，带着妖王的威严。',
    palette: [
      { name: '墨黑', hex: '#101012' },
      { name: '琥珀', hex: '#c98a2b' },
      { name: '暗红', hex: '#6d1a17' },
    ],
    keywords: ['妖王', '琥珀', '豹纹', '冷峻'],
    relations: [{ name: '焱国', note: '统御' }],
    bio: [
      '焱国豹妖一族的王。黑色服饰剪裁凌厉，颈侧与前臂上隐约浮现豹类的斑纹。',
      '一双琥珀色的眼睛，看人时像在看一场早已算好结局的局。',
      '冷峻、危险，具有妖王的威严，却并不因此失去人物的魅力。',
      '他与枫国之间的纠葛，将在后续章节展开。',
    ],
  },
  {
    id: 'cang',
    name: '苍',
    identity: '苍皇国虎妖 · 主要反派',
    faction: '苍皇国',
    appear: '后续登场',
    image: 'images/characters/cang.webp',
    short: '黑金铠甲，竖瞳如虎。侵略与压迫，是他看向人间的唯一方式。',
    palette: [
      { name: '黑金', hex: '#b8862f' },
      { name: '暗褐', hex: '#3d2a1e' },
      { name: '赤金', hex: '#c7541f' },
    ],
    keywords: ['虎妖', '竖瞳', '压迫', '反派'],
    relations: [{ name: '苍皇国', note: '统御' }],
    bio: [
      '苍皇国的虎妖。额上有淡金色的王字纹，瞳孔是虎类的竖瞳，犬齿微露。',
      '黑金色铠甲上刻着虎纹与兽面。他站在那里，便像一座压下来的山。',
      '眼神锐利，气场具有侵略性和压迫感。他不掩饰自己的欲望，也不屑于掩饰。',
      '本书的主要反派。枫国真正的麻烦，与他有关。',
    ],
  },
  {
    id: 'xuanxiao',
    name: '玄霄',
    identity: '枫国原生妖兽 · 猫首狐身',
    faction: '落枫山',
    appear: '第一章提及',
    image: 'images/characters/xuanxiao.webp',
    short: '猫首，狐身。有人说它狡猾，有人说它凶残。',
    quote: '它曾经救过一个迷路的孩子。',
    palette: [
      { name: '银白', hex: '#e6e7ea' },
      { name: '秋金', hex: '#d9a441' },
      { name: '枫红', hex: '#b93226' },
    ],
    keywords: ['猫首狐身', '落枫山', '被误解'],
    relations: [
      { name: '若葵', id: 'ruokui', note: '相识' },
      { name: '李俊颖', id: 'li-junying', note: '爪痕所指' },
    ],
    bio: [
      '枫国境内唯一记载在册的妖兽，旧时常出没于深山，却从未主动伤人。',
      '猫首，狐身，银白与秋金的毛色。它常年守着落枫山一带，脾气不算好。',
      '近半年，有百姓在夜间看见它袭击行人；连李俊颖的伤口上，也留下了与它相似的爪痕。',
      '若葵知道那不是玄霄所为。可没有人愿意听。',
    ],
  },
]

export const findCharacter = (id: string | undefined) => characters.find((c) => c.id === id)
