// Selected from 漫画分镜技巧, catalogue entries 112, 113, 115, 117, 126, 129, 130, 133.
// Comparison rectangles use the original, unscaled two-up images. See public/reference/CREDITS.txt.
import type { StoryboardTechnique } from './storyboard-techniques'
import type { TechniqueArt } from './technique-art'

export const studySources = {
  'action-outcome-source-1': {
    label: '省略事件的阅读实验',
    url: 'https://www.cambridge.org/core/journals/language-and-cognition/article/picture-perfect-peaks-comprehension-of-inferential-techniques-in-visual-narratives/F2D94718451DACCDE2F5C076F8996372',
  },
  'action-outcome-source-2': {
    label: '古舘春一谈排球分镜',
    url: 'https://www.jump-mangasho.com/interview/furudate-sensei-vol5/',
  },
  'identity-clue-source-1': {
    label: '局部与全貌的跨格辨认',
    url: 'https://pubmed.ncbi.nlm.nih.gov/35504305/',
  },
  'identity-clue-source-2': {
    label: '佐藤ヒロシ谈角色辨识',
    url: 'https://love-spo.com/article/manga-blueprint024/',
  },
  'turn-back-source-1': {
    label: 'MakingComics 的连续性示范',
    url: 'https://makingcomics.com/2014/02/08/anatomy-storyboard-part-2-continuity/',
  },
  'turn-back-source-2': {
    label: 'SORAJIMA 的运动轴线课',
    url: 'https://tatelab.sorajima.jp/textbook/OJW33d9m',
  },
  'character-knowledge-source-1': {
    label: '漫画主观视点的跨文化研究',
    url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC10259188/',
  },
  'script-choice-source-1': {
    label: '小学馆新人大赏 · 故事构成与检查',
    url: 'https://shincomi.shogakukan.co.jp/training/016.html',
  },
  'script-choice-source-2': {
    label: 'Kopatich 等（2019）· 人物目标和身体姿态的变化',
    url: 'https://link.springer.com/article/10.1186/s41235-019-0176-1',
  },
  'script-misread-source-1': {
    label: 'シーモアコミックス编辑部 · 分镜草稿的作用与画法',
    url: 'https://www.cmoa.jp/cmoacomics/pickup/post-51-9.html',
  },
  'script-misread-source-2': {
    label: '集英社 Young Jump · 青崎有吾与松原利光谈脚本和画面',
    url: 'https://youngjump.jp/comic_award/interview/2026/08/index2.html',
  },
  'script-contrast-source-1': {
    label: '集英社 少年 Jump · 齊藤谈画面与台词的配合',
    url: 'https://www.shonenjump.com/p/sp/2019/saito_blog/blog/001.html',
  },
  'script-depth-source-2': {
    label: 'Neil Cohn · 读者怎样理解连续画面的认知模型',
    url: 'https://onlinelibrary.wiley.com/doi/full/10.1111/tops.12421',
  },
}

export const techniqueStudies: StoryboardTechnique[] = [
  {
    id: 'action-outcome',
    name: '动作省略与结果确认',
    group: '调优方案',
    aliases: ['格间叙事', '投篮', '结果确认', '动作成败', '省略接触', '证据', '悬念', '进球'],
    use: '一件事有两种可能的结果时，找出能把它们区分开的那一下。',
    caution: '只看落地的球，投中和弹出都说得通。若想让人先猜，保留疑问，稍后再给能定论的画面。',
    layout: 'split-top',
    beats: [
      {
        title: '目送',
        direction: '看清投球者正盯着空中的目标。',
      },
      {
        title: '离手',
        direction: '球朝篮圈飞去，保留明确的运动方向。',
      },
      {
        title: '分出结果',
        direction: '切近球穿过篮网的瞬间，让篮网的形变也入画。',
      },
      {
        title: '余响',
        direction: '球在空场落地。此时响声只负责收尾。',
      },
    ],
    sources: ['action-outcome-source-1', 'action-outcome-source-2'],
  },
  {
    id: 'identity-clue',
    name: '特写中的身份线索',
    group: '调优方案',
    aliases: ['格间叙事', '同类辨认', '身份线索', '两只黑猫', '特写', '裁切', '项圈', '道具连续'],
    use: '从全景切到局部之前，先确认两个相似对象靠什么区分。',
    caution: '画面里的左右位置会变。换地点后，能跟着对象一起移动的特征更可靠。',
    layout: 'column',
    beats: [
      {
        title: '并排比较',
        direction: '让两只相似的黑猫同框，只有一只戴浅色项圈。',
      },
      {
        title: '位置改变',
        direction: '箱子里传来动静。别让旧站位替读者回答。',
      },
      {
        title: '认出是谁',
        direction: '特写放宽到项圈，让读者有办法认回同一只。',
      },
    ],
    sources: ['identity-clue-source-1', 'identity-clue-source-2'],
  },
  {
    id: 'turn-back',
    name: '运动换向与折返',
    group: '调优方案',
    aliases: ['格间叙事', '折返', '换向', '回头', '转身', '运动轴线', '刹车', '掉头'],
    use: '需要把折返和换机位区分开时，先让身体的一部分改变方向。',
    caution: '头、肩和脚可以分拍转动。先给出新的刺激，避免把回头看误读成已经转身。',
    layout: 'column',
    beats: [
      {
        title: '定去向',
        direction: '小狗沿岸向左跑，围巾和海岸线帮助辨认前进方向。',
      },
      {
        title: '听到呼唤',
        direction: '叫声从右边来。身体还在向左，头先朝右转。',
      },
      {
        title: '完成折返',
        direction: '仍在海岸同一侧取景，让四肢和身体改朝右边。',
      },
    ],
    sources: ['turn-back-source-1', 'turn-back-source-2'],
  },
  {
    id: 'character-knowledge',
    name: '角色获知信息的时机',
    group: '调优方案',
    aliases: ['格间叙事', '信息差', '角色认知', '目击', '听见', '证词', '证据', '门镜', '主观视点'],
    use: '读者先看过的画面，人物可能还没见过。把一句判断放在人物可以做出判断的那一格。',
    caution: '门铃能提示有人来，不能说明对方带了什么。猜测、事先约定和亲眼所见，要给不同的依据。',
    layout: 'split-top',
    beats: [
      {
        title: '先给读者看',
        direction: '让读者看到访客带来的花束，声响传到门内。',
      },
      {
        title: '听见',
        direction: '门内的人只有声音线索。此时先不说出礼物。',
      },
      {
        title: '第一次看见',
        direction: '从猫眼看出去，访客和花束同时进入她的视野。',
      },
      {
        title: '确认',
        direction: '回到她的表情，把认出花的心声放在这里。',
      },
    ],
    sources: ['character-knowledge-source-1'],
  },
  {
    id: 'script-choice',
    name: '把动因放在选择前',
    group: '调优方案',
    aliases: ['剧本转分镜', '选择动机', '因果顺序', '末班车', '赶车', '目标', '取舍', '角色主动性'],
    use: '一个人留在原地，可能是主动放弃，也可能只是没赶上。先交代她做决定时知道什么。',
    caution: '试着交换中间两格。读者对行为的解释变了，就找到了这个选择依赖的信息。',
    layout: 'split-middle',
    beats: [
      {
        title: '有机会离开',
        direction: '她跑到车站，看见自己还能赶上车。',
      },
      {
        title: '发现另一件事',
        direction: '孩子在找家人。让这声呼喊能传到她耳边。',
      },
      {
        title: '机会消失',
        direction: '车驶远，镜头还留在站台。',
      },
      {
        title: '看出选择',
        direction: '她坐到孩子身边，陪他一起等。',
      },
    ],
    sources: ['script-choice-source-1', 'script-choice-source-2'],
  },
  {
    id: 'script-misread',
    name: '把误认和纠正分开画',
    group: '调优方案',
    aliases: ['剧本转分镜', '误会', '误认', '反转', '核对号码', '先信后知', '笑点', '抽奖'],
    use: '要让读者明白人物曾经信错，先留下一个只有相信时才会做出的反应。',
    caution: '先把两个相似的数字排得足够清楚。笑点依靠核对，读者若看不清就只剩困惑。',
    layout: 'split-middle',
    beats: [
      {
        title: '听到号码',
        direction: '广播报出中奖号码。让三个数字清晰可读。',
      },
      {
        title: '信以为真',
        direction: '她还没低头看票就先笑了。',
      },
      {
        title: '核对',
        direction: '切到票面。字号和排列便于与上一串数字对照。',
      },
      {
        title: '纠正',
        direction: '她愣住了。给表情一格，省掉解释错误的旁白。',
      },
    ],
    sources: ['script-misread-source-1', 'script-misread-source-2'],
  },
  {
    id: 'script-contrast',
    name: '让画面透露说话人隐瞒的事',
    group: '调优方案',
    aliases: [
      '剧本转分镜',
      '谎言',
      '画面反证',
      '台词',
      '潜台词',
      '隐瞒',
      '声画反差',
      '打电话',
      '信息差',
    ],
    use: '让对方只能听见台词，让读者额外看见能验证这句话的环境。',
    caution: '画面要能回答台词里的具体问题。只有气氛反差，读者未必看得出哪句话不实。',
    layout: 'column',
    beats: [
      {
        title: '问得具体',
        direction: '电话那边问食堂里有多少人。',
      },
      {
        title: '听起来可信',
        direction: '画面只给说话人的侧脸，她笑着说很挤。',
      },
      {
        title: '退远看实情',
        direction: '让满屋空座入画。读者能看见，电话那边的人仍然只能听。',
      },
    ],
    sources: ['script-contrast-source-1', 'script-misread-source-2'],
  },
  {
    id: 'script-depth',
    name: '前后景合画，交代去向',
    group: '调优方案',
    aliases: [
      '剧本转分镜',
      '道具去向',
      '前后景',
      '同框',
      '伞',
      '物件归属',
      '交代后果',
      '合并镜头',
      '纵深',
    ],
    use: '画面分开后会漏掉两者之间的联系时，试把结果放回同一个空间。',
    caution: '让关键物件在前景仍能被认出。若物件怎样交出去影响情节，再补交接的一瞬。',
    layout: 'hero',
    beats: [
      {
        title: '先认物件',
        direction: '女孩撑着有浅色滚边的黑伞，在雨里停下。',
      },
      {
        title: '看到需要',
        direction: '纸箱里有只小狗，纸箱上方没有遮蔽物。',
      },
      {
        title: '交代去向',
        direction: '把伞和纸箱留在近处，让没有伞的女孩跑向远处。',
      },
    ],
    sources: ['script-misread-source-2', 'script-depth-source-2', 'action-outcome-source-1'],
  },
]

export const studyArt: Record<string, TechniqueArt> = {
  'action-outcome': {
    file: 'v5-action-outcome.webp',
    caption:
      '先设想一个相反的结果。两种结果都能接到同一幅画时，换掉分不出成败的那一格。需要吊胃口时，也可以留到后面再回答。',
    compare: {
      width: 1800,
      height: 1387,
      question: '这一球进了吗？',
      variants: [
        {
          label: '飞向篮圈',
          rect: [9, 8, 891, 1379],
          note: '球还在飞，接下去只听见落地声。投中和弹出都说得通。适合把答案留到比分揭晓。',
        },
        {
          label: '穿过篮网',
          rect: [909, 8, 1791, 1379],
          note: '球从上方进入篮网。读者已经看到决定结果的那一下，后面的一声响可以留给场馆的寂静。',
        },
      ],
    },
  },
  'identity-clue': {
    file: 'v5-identity-clue.webp',
    caption:
      '先让两个相似的对象同场，再切到其中一个。比较特写裁到哪里，读者还能从画面中找到先前见过的区别。',
    compare: {
      width: 1800,
      height: 1263,
      question: '箱子里的是开头哪只猫？',
      variants: [
        {
          label: '只见猫脸',
          rect: [9, 8, 891, 1255],
          note: '眼睛和黑毛都清楚，开头两只却都具备这些特征。需要暂时隐去身份时，这个范围就很合适。',
        },
        {
          label: '带到项圈',
          rect: [909, 8, 1791, 1255],
          note: '把特写放宽到白项圈。开头能区分两只猫的线索在后面仍然可见，可以据此认回左边那只。',
        },
      ],
    },
  },
  'turn-back': {
    file: 'v5-turn-back.webp',
    caption:
      '两版的呼喊、起跑和结尾方向相同。比较中格能否让人看出是角色主动折返，还是观察位置变了。',
    compare: {
      width: 1800,
      height: 1424,
      question: '小狗是掉了头，还是镜头换到了另一边？',
      variants: [
        {
          label: '直行后切换',
          rect: [9, 8, 891, 1416],
          note: '末格确实换向了，呼喊也给出了可能的动机。读者还要自己补出转身，这种跳切适合要赶节奏的追逐。',
        },
        {
          label: '回头再跑',
          rect: [909, 8, 1791, 1416],
          note: '肩背仍顺着原方向，脑袋已经转向叫声。下一格全身朝右，回头与折返就连得上。',
        },
      ],
    },
  },
  'character-knowledge': {
    file: 'v5-character-knowledge.webp',
    caption:
      '假定她事先不知道来客带了什么。读者看过花束，女孩只听见铃响。两版画面相同，把心声放在不同的位置，检查她的话有没有来由。',
    compare: {
      width: 1800,
      height: 1409,
      question: '她从哪一格起，才看得见门外的花？',
      variants: [
        {
          label: '先有心声',
          rect: [9, 8, 891, 1401],
          note: '心声早于门镜视野。若她没有事先收到消息，读者就得另补一个她能认出花的理由。',
        },
        {
          label: '看后再想',
          rect: [909, 8, 1791, 1401],
          note: '先从她的视点看见访客，再给认出花的心声。看的人、看到的东西和反应都能对应。',
        },
      ],
    },
  },
  'script-choice': {
    file: 'v5-script-choice.webp',
    caption:
      '先盖住末格，讲一遍她为什么没上车。哭声放在哪一格，会影响读者把她的停留理解为错过还是选择。',
    compare: {
      width: 1800,
      height: 1511,
      question: '车开走的时候，她已经知道孩子在找妈妈了吗？',
      variants: [
        {
          label: '车先开走',
          rect: [9, 8, 891, 1503],
          note: '她说赶上了，下一格车却开远。此时可以读成没来得及上车，留下陪孩子是后来的事。',
          trial: {
            layout: 'split-middle',
            steps: [1, 3, 2, 4],
          },
        },
        {
          label: '先听见哭声',
          rect: [909, 8, 1791, 1503],
          note: '孩子先喊妈妈，随后车开远。读到两人一起等，读者能把她的停留和哭声连起来。',
          trial: {
            layout: 'split-middle',
          },
        },
      ],
    },
  },
  'script-misread': {
    file: 'v5-script-misread.webp',
    caption:
      '读完只记得她没中奖，还是也能说出她曾经相信自己中了？核对号码能交代事实，先欢呼才交代了误会。',
    compare: {
      width: 1800,
      height: 1286,
      question: '她从一开始就知道自己没中吗？',
      variants: [
        {
          label: '直接验票',
          rect: [9, 8, 891, 1278],
          note: '广播、票面、发愣。可以理解成一次普通的核对。',
          trial: {
            layout: 'column',
            steps: [1, 3, 4],
          },
        },
        {
          label: '先欢呼再验票',
          rect: [909, 8, 1791, 1278],
          note: '先让她望着喇叭笑出声，才看到票上两个数字颠倒了。发愣接住前一刻的高兴。',
          trial: {
            layout: 'split-middle',
          },
        },
      ],
    },
  },
  'script-contrast': {
    file: 'v5-script-contrast.webp',
    caption: '把最后一句抄在纸上，再单看最后一幅画。谁只能听见这句话，谁还有机会看到实情？',
    compare: {
      width: 1800,
      height: 1417,
      question: '你和电话那头的人，谁知道食堂里有多少人？',
      variants: [
        {
          label: '切到窗外',
          rect: [9, 8, 891, 1409],
          note: '烟花和笑声都衬托节日热闹。食堂坐了多少人，读者只能听她说。',
        },
        {
          label: '退到食堂远处',
          rect: [909, 8, 1791, 1409],
          note: '话没有变，满屋空座却让读者看见实情。电话另一头的妈妈没有这幅画。',
        },
      ],
    },
  },
  'script-depth': {
    file: 'v5-script-depth.webp',
    caption: '把末排的两张近景分别说一遍。再看横贯两栏的末格，找出两张近景之间原先少了哪件东西。',
    compare: {
      width: 1800,
      height: 1217,
      question: '女孩跑远时，开头那把伞在哪里？',
      variants: [
        {
          label: '分别取近景',
          rect: [9, 8, 891, 1209],
          note: '小狗还在，女孩跑了。两人各有一格，画外却恰好藏住了把两者联系起来的那把伞。',
        },
        {
          label: '前后景同框',
          rect: [909, 8, 1791, 1209],
          note: '白边黑伞落在近处的纸箱上，远处的人已没有伞。一格同时交代伞到了谁那里、谁在淋雨。',
        },
      ],
    },
  },
}
