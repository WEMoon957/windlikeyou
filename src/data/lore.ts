export interface LoreEntry {
  id: string
  volume: string
  title: string
  subtitle: string
  image: string
  caption: string
  paragraphs: string[]
  source: string
}

export const loreEntries: LoreEntry[] = [
  {
    id: 'fengguo',
    volume: '卷一',
    title: '枫国',
    subtitle: '十二年不闻乐声的秋日王城。',
    image: 'images/scenes/home-maple.webp',
    caption: '枫国 · 秋日王城',
    paragraphs: [
      '枫国已经十二年没有听过乐声了。卖唱的艺人改了行，琴师拆了琴弦，街边那些靠一把琵琶、一管竹笛讨生活的人，也渐渐散了。后来，连孩子都不再知道一支完整的曲子该怎么唱。',
      '从前宫宴上有歌舞，秋猎归来有庆功之乐。如今偌大的王宫里，只有衣袍摩擦和脚步落地的声音。',
      '枫国以秋日的红枫闻名，王城坐落在群山之间。城外的落枫山山道旁，有一座屋檐塌了半边的废弃驿亭。',
      '这些年各地妖患频发，寻常百姓谈妖色变。',
    ],
    source: '据第一章《禁音之国》',
  },
  {
    id: 'xuanxiao',
    volume: '卷二',
    title: '玄霄',
    subtitle: '猫首狐身，枫国唯一记载在册的妖兽。',
    image: 'images/characters/xuanxiao.webp',
    caption: '玄霄 · 猫首狐身',
    paragraphs: [
      '玄霄原本是枫国境内唯一记载在册的妖兽，旧时常出没于深山，却从未主动伤人。',
      '它猫首、狐身，常年守着落枫山一带，脾气不算好。若葵却说，它曾经救过一个迷路的孩子。',
      '近半年，山中野兽性情大变，村落附近出现不明妖物，甚至有百姓在夜间看见玄霄袭击行人。',
      '王城对此讳莫如深，民间却早已传得沸沸扬扬。',
    ],
    source: '据第一章《禁音之国》',
  },
  {
    id: 'luohuandan',
    volume: '卷三',
    title: '罗幻丹',
    subtitle: '邻国进贡的丹药，改变了一只小兽的命途。',
    image: 'images/characters/ruokui.webp',
    caption: '若葵 · 吞下罗幻丹后化形',
    paragraphs: [
      '罗幻丹是邻国进贡枫国的丹药。',
      '很多年前的一个雨夜，年幼的李俊颖在山中遇见一只奄奄一息的小兽。他从怀里拿出一枚丹药，犹豫片刻，放在它面前：「我不知道你吃不吃得了这个。」',
      '小兽吞下丹药后，身体发生了变化。再后来，它学会了化形，也逐渐拥有了感知人心的能力。',
      '那只小兽，就是后来的若葵。',
    ],
    source: '据第一章《禁音之国》',
  },
  {
    id: 'yaohua',
    volume: '卷四',
    title: '妖化',
    subtitle: '化形为人，或是妖力入体。',
    image: 'images/scenes/falling-maple-mountain.webp',
    caption: '落枫山 · 妖气最浓之处',
    paragraphs: [
      '妖化有两重含义。其一，是妖兽修炼之后化为人形——若葵便是如此。',
      '其二，是妖力侵入人的身体。落枫山的幻阵之后，李俊颖的伤口有黑气渗出，沿着经脉钻入，竟能压制他的灵力。',
      '那股力量既不像普通妖气，也不像天然形成的邪祟。更像是有人将不同的妖力强行揉在一起，再用某种术法封进人的身体里。',
      '枫国这些年妖患频发，山中野兽性情大变，皆非寻常。',
    ],
    source: '据第一章《禁音之国》',
  },
  {
    id: 'yanguo',
    volume: '卷五',
    title: '焱国',
    subtitle: '豹妖一族的国度，幽暗山林中的暗红灯火。',
    image: 'images/characters/lie.webp',
    caption: '焱国妖王 · 烈',
    paragraphs: [
      '焱国是妖族的国度，由豹妖一族的妖王「烈」统御。',
      '幽暗山林之间，宫殿的飞檐在雾中若隐若现，暗红的灯火彻夜不熄。',
      '焱国与枫国之间的纠葛，将在后续章节展开。',
    ],
    source: '据人物设定 · 待正文展开',
  },
  {
    id: 'canghuang',
    volume: '卷六',
    title: '苍皇国',
    subtitle: '虎妖的国度，荒原上压下来的黑金铠甲。',
    image: 'images/characters/cang.webp',
    caption: '苍皇国虎妖 · 苍',
    paragraphs: [
      '苍皇国是虎妖「苍」的国度。',
      '阴沉的宫殿与荒原之上，狂风卷起沙尘与枯叶。',
      '苍是本书的主要反派。枫国真正的麻烦，与他有关。',
    ],
    source: '据人物设定 · 待正文展开',
  },
]
