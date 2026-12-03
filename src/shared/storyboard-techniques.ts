export type TechniqueLayout =
  | 'single'
  | 'pair'
  | 'triptych'
  | 'hero'
  | 'inset'
  | 'diagonal'
  | 'column'
  | 'grid'
  | 'panorama'
  | 'borderless'
  | 'bleed'
  | 'pause'
  | 'staggered'
  | 'vertical-span'
  | 'diagonal-strips'
  | 'spread'
  | 'overlap'
  | 'portrait-sidebar'
  | 'serpentine'

export interface StoryboardTechnique {
  id: string
  name: string
  group: string
  aliases: string[]
  use: string
  caution: string
  layout: TechniqueLayout
  beats: { title: string; direction: string }[]
  sources: string[]
}

export const techniqueSources: Record<string, { label: string; url: string }> = {
  printArea: {
    label: 'Nate Piekos · 裁切线、出血与安全区',
    url: 'https://blambot.com/pages/original-art-dimensions-for-american-standard-comics',
  },
  blambot: {
    label: 'Nate Piekos · 气泡轮廓、尾线与切线',
    url: 'https://blambot.com/pages/comic-book-grammar-tradition',
  },
  webtoon: {
    label: 'CLIP STUDIO PAINT · 条漫可视范围',
    url: 'https://help.clip-studio.com/en-us/manual_en/540_comic/Webtoons.htm',
  },
  notes: {
    label: 'Parion圆周率 · 分镜二十种技巧',
    url: 'https://www.youtube.com/watch?v=b6hZC39byP8',
  },
  panels: {
    label: '小学馆 · 分格方法',
    url: 'https://shincomi.shogakukan.co.jp/training/005.html',
  },
  order: {
    label: '小学馆 · 格框与阅读顺序',
    url: 'https://shincomi.shogakukan.co.jp/training/004.html',
  },
  furudate: {
    label: '古馆春一 · 格子的大小',
    url: 'https://www.jump-mangasho.com/interview/furudate-sensei-vol5/',
  },
  bennett: {
    label: 'Anina Bennett · 漫画脚本与格间过渡',
    url: 'https://www.bigredhair.com/about/teaching-comic-books/writing-guide',
  },
  editing: {
    label: '耶鲁大学 · 剪辑与镜头衔接',
    url: 'https://filmanalysis.yale.edu/editing/',
  },
  camera: {
    label: '耶鲁大学 · 取景与机位',
    url: 'https://filmanalysis.yale.edu/cinematography/',
  },
  deepSpace: {
    label: '耶鲁大学 · 纵深场面调度',
    url: 'https://filmanalysis.yale.edu/mise-en-scene/',
  },
  perspective: {
    label: '哥伦比亚大学建筑学院 · 单点透视',
    url: 'https://smorgasbord.cdp.arch.columbia.edu/modules/13-arch-drawing/13-2_projection/',
  },
  cenacolo: {
    label: '《最后的晚餐》博物馆 · 透视与视线',
    url: 'https://cenacolovinciano.org/en/story/a-powerful-theatrical-machine/',
  },
  effectLines: {
    label: 'CLIP STUDIO PAINT · 速度线与集中线',
    url: 'https://help.clip-studio.com/en-us/manual_en/540_comic/Speed_lines_and_Focus_lines.htm',
  },
  mangaLines: {
    label: 'lostmemorycs · 流线与集中线的画法示范',
    url: 'https://tips.clip-studio.com/en-us/articles/3372',
  },
  posing: {
    label: '动画师 Anthony Wong · 用轮廓读出姿势',
    url: 'https://www.animationmentor.com/blog/tutorial-building-appealing-character-poses-for-animation/',
  },
  axis: {
    label: '哥伦比亚大学 · 人物关系轴',
    url: 'https://filmglossary.ccnmtl.columbia.edu/term/180-degree-rule/',
  },
  lettering: {
    label: '小学馆 · 气泡与台词',
    url: 'https://shincomi.shogakukan.co.jp/training/006.html',
  },
  keli: {
    label: '柯宥希 · 分镜工作法',
    url: 'https://www.openbook.org.tw/article/p-72913',
  },
  turn: {
    label: '集英社 · 漫画的翻页',
    url: 'https://jumpsq.shueisha.co.jp/contents/manganogokui7/interview4.html',
  },
  navigation: {
    label: 'Neil Cohn · 漫画页面的阅读路径',
    url: 'https://www.frontiersin.org/journals/psychology/articles/10.3389/fpsyg.2013.00186/full',
  },
  mccloud: {
    label: 'Scott McCloud · Making Comics',
    url: 'https://www.scottmccloud.com/2-print/3-mc/index.html',
  },
  polymorphic: {
    label: 'Neil Cohn · 连续姿态与画格取景',
    url: 'https://www.researchgate.net/publication/234113260_A_different_kind_of_cultural_frame_An_analysis_of_panels_in_American_comics_and_Japanese_manga',
  },
  actionStar: {
    label: 'Neil Cohn · 用动作星格省略关键动作',
    url: 'https://www.visuallanguagelab.com/2015/09/inference-generating-comic-panels.html',
  },
  kleinBalloons: {
    label: '漫画字效师 Todd Klein 谈气泡排列',
    url: 'https://kleinletters.com/BalloonPlacement.html',
  },
  staleyBalloons: {
    label: 'Liz Staley · Speech Balloon Placement in Comics',
    url: 'https://tips.clip-studio.com/en-us/articles/4811',
  },
  comicChat: {
    label: 'Kurlander、Skelly、Salesin · Comic Chat，图 2 及第 4.2–4.3 节',
    url: 'https://grail.cs.washington.edu/wp-content/uploads/2015/08/comics.pdf#page=4',
  },
  reestablishing: {
    label: 'StoryboardArt · Establishing Shot: How to Orient Your Audience in Storyboards',
    url: 'https://storyboardart.org/storyboard-tutorials/establishing-shot-storyboards/',
  },
  choiceOfFrame: {
    label: 'Scott McCloud · Making Comics，第 1 章 Choice of Frame',
    url: 'https://www.sci.utah.edu/~chris/Making-Comics-McCloud.pdf#page=30',
  },
  animationPrinciples: {
    label: 'John Lasseter · Principles of Traditional Animation Applied to 3D Computer Animation',
    url: 'https://graphics.cs.cmu.edu/nsp/course/15-464/Fall05/papers/lasseter.pdf#page=4',
  },
  characterStaging: {
    label: 'Nathaniel Seymour · How to Use Character Staging to Guide Viewer Focus',
    url: 'https://www.animationmentor.com/blog/tutorial-use-character-staging-to-guide-viewer-focus/',
  },
  groupComposition: {
    label: 'bayobayo · Group Composition for Comics',
    url: 'https://tips.clip-studio.com/en-us/articles/9824',
  },
  narrativeNavigation: {
    label: 'Kirtley 等 · Navigating the narrative',
    url: 'https://doi.org/10.1002/acp.4018',
  },
  watchmenGrid: {
    label: '《守望者》作者谈基础网格与合并格幅',
    url: 'https://www.johncoulthart.com/feuilleton/2006/06/24/watchmen/',
  },
  pageDesign: {
    label: 'Jessica Abel、Matt Madden · Getting on the Same Page（学生指南）',
    url: 'https://dw-wp.com/2010/03/chapter-6-getting-on-the-same-page/',
  },
  teachingPageDesign: {
    label: 'Jessica Abel、Matt Madden · Getting on the Same Page（教师指南）',
    url: 'https://dw-wp.com/2010/03/teaching-guide-chapter-6/',
  },
  visualArchitecture: {
    label: 'Neil Cohn · The architecture of visual narrative comprehension，图 4、5',
    url: 'https://www.frontiersin.org/journals/psychology/articles/10.3389/fpsyg.2014.00680/full',
  },
  brokenIntoPanels: {
    label: 'Stuart McMillen 展示《Rat Park》第 19、37 页的构图',
    url: 'https://www.stuartmcmillen.com/blog/visual-trademark-broken-into-panels/',
  },
  mangaExhibition: {
    label: '日本经济产业省策展 · 漫画页面实例（《CITY》《相聚一刻》）',
    url: 'https://artsandculture.google.com/story/EAWB4YvyVDqJJQ?hl=ja',
  },
  inference: {
    label: 'Neil Cohn · 视觉叙事中的推断与省略',
    url: 'https://doi.org/10.1017/langcog.2019.6',
  },
  inferentialPeaks: {
    label: '视觉叙事实验 · 风筝示例，见图 1e',
    url: 'https://doi.org/10.1017/langcog.2022.19',
  },
  soundInference: {
    label: 'Manfredi、Cohn 与 Kutas · 拟声词与图像序列的实验',
    url: 'https://pubmed.ncbi.nlm.nih.gov/28242517/',
  },
  overlappingFrames: {
    label: '管清和 · 漫画分格入门②，见「重ねゴマ」段落',
    url: 'https://ichi-up.net/2019/27',
  },
  styleIllustration: {
    label: '米村典子 · 少女漫画与「スタイル画」，见高桥真琴原作图 1',
    url: 'https://www.kyushu-u.ac.jp/ja/research/information/design/2019/design31',
  },
  shojoFashion: {
    label: '明治大学米泽嘉博纪念图书馆 · 少女漫画与时装',
    url: 'https://www.meiji.ac.jp/manga/yonezawa_lib/exh_shoujomanga/corner03.html',
  },
  poiret: {
    label: 'Laurent Poiret · 《Arsène Schrauwen》泳池跨页，见第 161–162 页',
    url: 'https://www.citebd.org/sites/default/files/2025-10/laurent_poiret_m2_2024_2025-laurent-poiret.pdf#page=162',
  },
  transformation: {
    label: 'Neil Cohn · 代替变形过程的画格，图 6c',
    url: 'https://www.cambridge.org/core/services/aop-cambridge-core/content/view/AEBDBD7A09A3892D860463AB57588112/S1866980819000061a.pdf/being_explicit_about_the_implicit_inference_generating_techniques_in_visual_narrative.pdf#page=15',
  },
  ricketyStitch: {
    label: 'Ben Costa · 原作《Rickety Stitch and the Gelatinous Goo》',
    url: 'https://www.bencosta.com/work/ricketystitch',
  },
  letteringHistory: {
    label: 'Todd Klein · 《Terry and the Pirates》，1939 年 2 月 12 日',
    url: 'https://kleinletters.com/Blog/lettering-terms-and-pioneers-part-2/',
  },
}

export const storyboardTechniques: StoryboardTechnique[] = [
  {
    id: 'emphasis',
    name: '主格（大格揭示）',
    group: '格框与版式',
    aliases: ['主格', '主次', '重点放大', '大小变化', '主次格', '景别变化', '小格铺垫，大格揭示'],
    use: '先把手上的小动作说清，再给关键时刻足够的纸面。',
    caution: '先定主格里必须读清的东西，再决定人物要画多近。',
    layout: 'hero',
    beats: [
      { title: '线索', direction: '用近景交代一个征兆，暂时藏起它引出的结果。' },
      { title: '蓄势', direction: '收紧取景，只画人物对征兆作出的第一个动作。' },
      { title: '揭示', direction: '让主格占据读者的视野，画出前两格一直没让人看全的现场。' },
    ],
    sources: ['panels', 'furudate', 'notes'],
  },
  {
    id: 'four-beat',
    name: '四格漫画（起承转合）',
    group: '格框与版式',
    aliases: ['四格漫画', '四格漫', '等格', '起承转合', '四格段子', '四格起承转结'],
    use: '让四个同权重的格子托住铺陈、变化和落点。',
    caution: '把真正改变局面的信息留给转折格，末格留出反应空间。',
    layout: 'column',
    beats: [
      { title: '起', direction: '交代人物正在做什么，以及这件事通常会怎样。' },
      { title: '承', direction: '沿着同一预期再推进一步，让读者能猜接下来会发生什么。' },
      { title: '转', direction: '给一个能推翻刚才预期的动作或物件。' },
      { title: '结', direction: '画出转折的后果，用表情、台词或静默收尾。' },
    ],
    sources: ['bennett', 'order'],
  },
  {
    id: 'inset-detail',
    name: '细节插格（画中格）',
    group: '格框与版式',
    aliases: ['插格', '叠格', '画中画', '嵌套格', '局部放大', '同刻特写', '同刻细节插格'],
    use: '主格保住空间全貌，叠在其上的小格点明容易错过的细节。',
    caution: '小格会盖住主格的一角，给脸、手和对白留出可读空间。',
    layout: 'inset',
    beats: [
      { title: '场面全貌', direction: '在主格画清动作双方的位置，把需要放大的局部留在画面里。' },
      { title: '同刻局部', direction: '只取主格中同一瞬间的细节，核对手势、方向和物件位置。' },
    ],
    sources: ['panels', 'mccloud'],
  },
  {
    id: 'diagonal-impact',
    name: '斜向分格',
    group: '格框与版式',
    aliases: ['斜框', '斜切格', '倾斜格', '斜格', '冲突格', '斜格对冲'],
    use: '用倾斜的框线把两股相反的动作推到同一处。',
    caution: '检查接缝是否误切脸或关键接触点，斜线末端应把目光送到下一格。',
    layout: 'diagonal',
    beats: [
      { title: '来势', direction: '把第一方的动作从格内引向斜边，留出身体前进的空间。' },
      { title: '迎击', direction: '在斜边另一侧安排回应，改变姿态或受力方向，让冲突可见。' },
    ],
    sources: ['panels', 'furudate'],
  },
  {
    id: 'vertical-drop',
    name: '纵向连续分格',
    group: '格框与版式',
    aliases: ['纵向分格', '纵向条带', '落差', '向下阅读', '垂直运动', '上下连续分格'],
    use: '用竖向排列的格子分解攀升、下落或从高处向下的观察。',
    caution: '安排一个重复的窗框、横梁或楼层标志，让高度变化有参照。',
    layout: 'column',
    beats: [
      { title: '起点', direction: '交代人物所在高度和下方的目标，在移动方向留空。' },
      { title: '途中', direction: '沿用同一垂直参照物，画出身体重心越过标志的一刻。' },
      { title: '着落', direction: '画出落点的位置和身体承受重量的反应。' },
    ],
    sources: ['panels', 'mccloud'],
  },
  {
    id: 'spanning-panel',
    name: '跨行长格',
    group: '格框与版式',
    aliases: ['纵向跨行', '跨行格', '竖长格', '纵长格', '竖格', '竖幅', '纵格跨行'],
    use: '用一格贯穿两行展示高挑的场景或全身动作，再用相邻小格补充细节。',
    caution:
      '这套示例从长格进入。换边或调整格间距后，读者可能先读完相邻的一列。遮住编号，请人指出第一格和第二格。',
    layout: 'vertical-span',
    beats: [
      {
        title: '长格全貌',
        direction: '在贯穿两行的长格里画清人物全身或垂直空间，留出动作展开的高度。',
      },
      { title: '旁格细节', direction: '从长格中挑出上方或先发生的线索，切近去画。' },
      { title: '旁格回应', direction: '接着上格的动作画出反应，让视线自然落到这一组的终点。' },
    ],
    sources: ['order', 'panels', 'navigation'],
  },
  {
    id: 'horizontal-bands',
    name: '横向通栏分格',
    group: '格框与版式',
    aliases: ['横带', '宽格', '横长格', '全景格', '横向展开', '横向通栏'],
    use: '用相继的宽横格展现场景横向延伸或队伍的前进。',
    caution: '重复的地平线有助于衔接，每格都应有一个新出现的地点或动作。',
    layout: 'column',
    beats: [
      { title: '交代路线', direction: '在宽景里摆出起点、沿途参照和人物要去的方向。' },
      { title: '沿途变化', direction: '挪动人物或改变环境细节，让读者顺着上一格的方向寻找。' },
      { title: '到达', direction: '把目的地放在视线去向，画出这段移动带来的变化。' },
    ],
    sources: ['panels', 'furudate'],
  },
  {
    id: 'open-border',
    name: '无框格',
    group: '格框与版式',
    aliases: ['无框', '开放格', '无边框', '留白格'],
    use: '拿走格线，用纸白和主体轮廓承接独白、回忆或瞬间。',
    caution: '落笔前检查相邻内容的距离，衣服或脸的轮廓要能从纸白里读出来。',
    layout: 'borderless',
    beats: [
      {
        title: '无框画面',
        direction: '在相邻两格之间留出纸白，用主体轮廓围出独立的无框画面，检查阅读顺序。',
      },
    ],
    sources: ['panels'],
  },
  {
    id: 'edge-bleed',
    name: '出血格（满版出血）',
    group: '格框与版式',
    aliases: ['出血格', '满版', '通边格', '通版', 'タチキリ', '出血大格'],
    use: '让环境或动作伸到页面边缘，获得向外延伸的空间感。',
    caution:
      '用于印刷时，背景要越过裁切线并延伸到出血边界。按印厂模板把脸、对白和关键手势留在安全区。',
    layout: 'bleed',
    beats: [
      {
        title: '延伸至页边',
        direction: '让背景的大形、衣摆或运动线向画幅外延续，画出主焦点与页边的距离。',
      },
    ],
    sources: ['panels', 'printArea'],
  },
  {
    id: 'splash-page',
    name: '整页大格',
    group: '格框与版式',
    aliases: ['整页大画', '扉页大图', '满页格', '全页主格', 'splash page', '整页单格'],
    use: '给登场、发现或长久的安静留一整页。',
    caution: '先定单一视觉中心，远景中小人物也能承担这一页的重点。',
    layout: 'single',
    beats: [{ title: '整页主画', direction: '先摆视觉中心，再安排人物、环境和读者视线的停留处。' }],
    sources: ['panels', 'furudate'],
  },
  {
    id: 'break-frame',
    name: '破框',
    group: '格框与版式',
    aliases: ['破格', '破框', '越框', '出框', '突破格线', '人物破框'],
    use: '让一个局部越过格线，把伸手、冲刺或回望带进相邻空间。',
    caution: '先在格内完成构图，再用破框工具划定越界局部，保住邻格的字与脸。',
    layout: 'pair',
    beats: [
      {
        title: '越界动作',
        direction: '在格内安排主体，让伸出的手、衣摆或道具朝接缝延伸，标好越框部位。',
      },
      { title: '承接空间', direction: '在邻格给越界轮廓留出净空，把本格重点安排在仍可读的位置。' },
    ],
    sources: ['panels', 'notes'],
  },
  {
    id: 'staggered-rows',
    name: '错列分格',
    group: '格框与版式',
    aliases: ['错列', '错层', '错位格线', '错开十字线'],
    use: '通过上下两排不同位置的接缝，把前一排和后一排分开读。',
    caution: '在缩略图上从第一格走一遍，人物的视线避免跳过本排的第二格。',
    layout: 'staggered',
    beats: [
      { title: '上排起笔', direction: '用姿态或气泡选定本排入口。' },
      { title: '上排收束', direction: '在本排末格留下往下一排走的视觉线索。' },
      { title: '下排回应', direction: '用新主体接住上一排末格的视线。' },
      { title: '下排收尾', direction: '把这一组事件的结果放在本排末端。' },
    ],
    sources: ['order', 'navigation'],
  },
  {
    id: 'establish-space',
    name: '建立镜头（定场镜头）',
    group: '景别与机位',
    aliases: ['定场', '建立空间', '全景', '远景', '交代镜头', '建立镜头'],
    use: '第一次进入新场面时，让读者先知道人、物件与出口的位置。',
    caution: '远景至少要交代后面用得上的一个空间关系。',
    layout: 'panorama',
    beats: [
      { title: '空间全貌', direction: '从能看清出入口的位置画场景，把即将互动的两方同时放进去。' },
      { title: '进入人物', direction: '切近其中一方，保留远景里出现过的背景物，说明人仍在原处。' },
    ],
    sources: ['camera', 'mccloud'],
  },
  {
    id: 'distance-change',
    name: '景别递进（全景到大特写）',
    group: '景别与机位',
    aliases: ['推近', '景别递进', '中景', '近景', '大特写', '渐进镜头', '全景到特写'],
    use: '把注意逐步从整个现场收束到人物的动作，再落到一个细节。',
    caution: '逐格补充新信息，近景中只保留这个距离实际能看见的部位。',
    layout: 'column',
    beats: [
      { title: '全景定位', direction: '交代人物所在环境、站位和即将接触的物件。' },
      { title: '中景选人', direction: '缩小范围，画出肩、手和物件之间的动作。' },
      { title: '特写落点', direction: '让改变局势的微小细节占据主要空间，保留身份或方位线索。' },
    ],
    sources: ['camera', 'panels'],
  },
  {
    id: 'over-shoulder',
    name: '过肩正反打',
    group: '景别与机位',
    aliases: ['外反打', '正反打', '过肩镜头', '过肩反打', '双人对话', '过肩外反打'],
    use: '在对话双方的肩后各看一次，让读者同时读到表情和人物距离。',
    caution: '按人物关系轴安排两次取景，前景肩的高度和服装要与人物吻合。',
    layout: 'column',
    beats: [
      { title: '从甲肩后看乙', direction: '甲的后肩占一角，给乙的脸、目光和第一句对白留位置。' },
      { title: '从乙肩后看甲', direction: '保持两人相对的位置，换乙做前景，看清甲听完后的表情。' },
    ],
    sources: ['notes', 'editing', 'axis'],
  },
  {
    id: 'clean-reverse',
    name: '单人正反打',
    group: '景别与机位',
    aliases: ['内反打', '内反拍', '单人反打', '单人正反打', '单人内反打'],
    use: '把相对而立的两人分别收入单人近景，突出话语的来回和微表情。',
    caution: '让两人的目光朝向彼此，只有机位确在角色眼位时才标为主观。',
    layout: 'column',
    beats: [
      {
        title: '甲的单人镜头',
        direction: '从乙这一侧取甲的单人近景，在甲看向乙的一边留出目光空间。',
      },
      { title: '乙的单人镜头', direction: '转向乙的脸，延续相对视线并画出乙收到话语后的反应。' },
    ],
    sources: ['notes', 'editing'],
  },
  {
    id: 'subjective-view',
    name: '主观镜头（第一人称视点）',
    group: '景别与机位',
    aliases: ['人物视角', '第一人称', '主观镜头', 'POV', '眼位', '主观视点'],
    use: '让读者先认出观看者，再借角色的眼位发现一件事。',
    caution: '物件大小、俯仰角和遮挡要与该角色的身体位置相合。',
    layout: 'column',
    beats: [
      { title: '谁在看', direction: '用侧面或背面交代观看者朝哪里转头。' },
      { title: '他看见的', direction: '把视点放到角色眼睛的位置，画出此处真正可见的对象。' },
      { title: '看后反应', direction: '回到观看者，画出身体或表情的变化。' },
    ],
    sources: ['camera', 'editing'],
  },
  {
    id: 'high-low-angle',
    name: '俯拍与仰拍',
    group: '景别与机位',
    aliases: ['俯视', '仰视', '鸟瞰', '低机位', '高机位', '高低角度'],
    use: '从高低不同的视点看同一人物关系，突出距离、压迫或高度差。',
    caution: '保留地平线或门框等参照，让读者看出高低机位各属于谁。',
    layout: 'column',
    beats: [
      { title: '高位俯看', direction: '交代高处的观察位置，从上方看低处人物与环境的关系。' },
      { title: '低位仰看', direction: '把视点移到低处人物一侧，以身体轮廓和高处背景交代落差。' },
    ],
    sources: ['camera'],
  },
  {
    id: 'fixed-focus-shift',
    name: '选择性照明（固定机位）',
    group: '景别与机位',
    aliases: ['视角相同焦点不同', '同镜位换焦点', '转移焦点', '固定视点', '移焦', '同机位换焦点'],
    use: '在固定机位中移动亮区，让原本暗处的物件成为新的注意中心。',
    caution: '两格保持同一机位、景别和道具位置，让光区的转移清楚可辨。',
    layout: 'column',
    beats: [
      { title: '照亮第一处', direction: '固定取景，把第一件道具置于亮处，另一件留在较暗的位置。' },
      {
        title: '移动亮区',
        direction: '保留道具轮廓和背景参照，将光移到第二件道具上，让第一处退入暗部。',
      },
    ],
    sources: ['notes', 'camera'],
  },
  {
    id: 'foreground-framing',
    name: '框式构图（框中框）',
    group: '景别与机位',
    aliases: ['框中框', '前中后景', '遮挡构图', '景深', '窥视', '前景框景'],
    use: '借门缝、窗框或人群前景制造窥视感，限定读者能看到的范围。',
    caution: '给真正的焦点留出清楚轮廓，画出前景与主体的距离。',
    layout: 'single',
    beats: [
      { title: '透过前景', direction: '用近处遮挡物围住画面，只露出读者此刻应看见的表情或动作。' },
    ],
    sources: ['camera', 'mccloud'],
  },
  {
    id: 'eyeline-match',
    name: '视线匹配',
    group: '动作与视线',
    aliases: ['目光匹配', '视线引导', '视线匹配', '看与被看', '视线接切'],
    use: '把第一格的目光交给第二格的具体对象，引导读者自己发现联系。',
    caution: '如果看者望向高处，下一格的物件应能从该眼位看到。',
    layout: 'column',
    beats: [
      { title: '目光发出', direction: '画清眼睛、转头方向和观看者的位置，给目光去向留空。' },
      { title: '目光落点', direction: '接上被看的物件，表现能说明距离与高度的背景关系。' },
    ],
    sources: ['editing', 'keli'],
  },
  {
    id: 'axis-change',
    name: '越轴与空间重新定位',
    group: '动作与视线',
    aliases: ['主观越轴', '过轴', '跳轴', '轴线', '180度', '中性镜头', '越轴与重新定位'],
    use: '人物绕桌、交换位置或观察角度换边时，给读者一个重新定位的机会。',
    caution: '有意造成迷向时可缩短中间格，在分镜备注里留下这个决定。',
    layout: 'column',
    beats: [
      { title: '原有位置', direction: '用双人镜头交代谁在画面哪一侧，在背景立一个固定参照。' },
      { title: '越过轴线', direction: '让人物经过参照物、画一个沿轴线的镜头，或用俯视交代移动。' },
      { title: '新侧取景', direction: '从新侧恢复对话或动作，让同一背景物证明两人的新位置。' },
    ],
    sources: ['axis', 'notes'],
  },
  {
    id: 'action-match',
    name: '动作匹配剪辑',
    group: '动作与视线',
    aliases: ['动作匹配', '接动作', '连续动作', 'match on action', '动作接切'],
    use: '在动作进行到一半时更换景别，让下格接住动作后半段。',
    caution: '检查同一只手、同一个物件的接触状态，跳过的时间要能由读者补出。',
    layout: 'pair',
    beats: [
      {
        title: '动作起势',
        direction: '画人物开始抬手、推门或转身，把将要接续的动作点留在画面里。',
      },
      { title: '动作承接', direction: '在新景别完成同一次动作，延续手势、受力方向和物体朝向。' },
    ],
    sources: ['editing'],
  },
  {
    id: 'screen-direction',
    name: '运动方向连续',
    group: '动作与视线',
    aliases: ['运动方向', '入框出框', '方向连续', '屏幕方向', '追逐', '入画与出画'],
    use: '把人物出现在画框里的位置与运动方向接起来，串起追逐或行走。',
    caution: '角色折返时，加转身、路标或朝向变化的线索。',
    layout: 'column',
    beats: [
      { title: '离开第一处', direction: '表现人物将从画面哪侧离开，画出目的地线索和奔跑方向。' },
      { title: '进入下一处', direction: '让人物在新场地沿同一方向入画，用路标说明已经换了地点。' },
    ],
    sources: ['editing', 'axis'],
  },
  {
    id: 'motion-phases',
    name: '动作分解（关键姿势）',
    group: '动作与视线',
    aliases: ['预备动作', '蓄力', '动作分解', '接触点', '余势', '关键姿势', '动作三拍'],
    use: '把难看清的快速动作拆成准备、接触和作用结果。',
    caution: '三格的剪影要能彼此区别，留住影响结果的受力方向。',
    layout: 'column',
    beats: [
      { title: '预备', direction: '把重心放到动作前的位置，交代人物接下来要碰到的对象。' },
      { title: '接触', direction: '选择力量真正传递的一瞬，画清动作两端如何相接。' },
      { title: '余势', direction: '用姿态或物件位移画出结果，让读者认出刚才的动作造成了什么。' },
    ],
    sources: ['mccloud', 'bennett'],
  },
  {
    id: 'tempo-shift',
    name: '分格节奏',
    group: '节奏与信息',
    aliases: ['节奏变化', '变拍', '加速', '减速', '节拍', '格间距', '等拍后变速'],
    use: '先用相近的小格建立可预期的节拍，再改变格幅与信息量。',
    caution: '格子大小和阅读用时可分别变化，字量或细节也会影响停留。',
    layout: 'hero',
    beats: [
      { title: '第一拍', direction: '在固定机位画一个反复发生的小动作，先建立惯常速度。' },
      { title: '第二拍', direction: '重复机位，只改变一个可看清的动作状态。' },
      { title: '改拍', direction: '在大格让动作突然完成、停下或失手，给新的重点留足空间。' },
    ],
    sources: ['notes', 'furudate'],
  },
  {
    id: 'environment-cutaway',
    name: '空镜头',
    group: '节奏与信息',
    aliases: ['空镜头', '环境描写', '无人镜头', '侧面到侧面', '场景细节', '环境空镜'],
    use: '用空间里的残留痕迹交代人物处境，或在一段戏之后留一点余韵。',
    caution: '给空镜挑一件与前后格有关的物件，读者才知道为何在此停下。',
    layout: 'panorama',
    beats: [
      { title: '人物与空间', direction: '先画人物离开或停下的地点，留下与动作有关的一处标志。' },
      {
        title: '环境余韵',
        direction: '移开人物，画刚才留下的痕迹，让光线、物件或天气承担下一拍。',
      },
    ],
    sources: ['notes', 'bennett'],
  },
  {
    id: 'anticipation-reaction',
    name: '反应镜头',
    group: '节奏与信息',
    aliases: ['预示格', '反应格', '预兆', '关键格', '前摇', '反应镜头', '预示格与反应格'],
    use: '通过征兆、事件、观察者反应，让读者看清发生了什么、它对谁重要。',
    caution: '一段戏只需要其中两步时可删一格，注意谁有可能看见或听见事件。',
    layout: 'column',
    beats: [
      { title: '预示', direction: '给一个即将变化的可见征兆，保留结果的悬念。' },
      { title: '关键动作', direction: '抓住征兆变成事实的那一刻，让人物与动作对象清楚入画。' },
      { title: '反应', direction: '切给真正目睹事件的人，用视线、手或姿态交出反应。' },
    ],
    sources: ['notes', 'mccloud'],
  },
  {
    id: 'emotion-reversal',
    name: '表情对比',
    group: '节奏与信息',
    aliases: ['反差格', '情绪反转', '落差', '反差分镜', '情绪反差格'],
    use: '先建立一种明确预期，再用相同对象的变化迫使人物改变态度。',
    caution: '给反差找到具体触发点，前后两格的表演才有因果。',
    layout: 'pair',
    beats: [
      { title: '期待', direction: '把希望落在一件看得见的事情上，用人物姿态表示笃定。' },
      { title: '反转', direction: '保持同一件事的参照，画出消息或物件如何突然改写人物的表情。' },
    ],
    sources: ['notes'],
  },
  {
    id: 'identical-hold',
    name: '重复分格（停顿）',
    group: '节奏与信息',
    aliases: ['完全重复', '重复分镜', '固定镜头', '尴尬', '冷场', '无语', '同构图重复停顿'],
    use: '重复相同的画面，让停顿、犹豫或尴尬本身成为被读到的一拍。',
    caution: '让上一格的问句或动作给等待提供原因。要保持绝对静止时可复用同一底图。',
    layout: 'pause',
    beats: [
      { title: '停住', direction: '选好人物动作、机位和背景，留下需要等待回应的空间。' },
      {
        title: '空拍',
        direction: '保持同一取景、姿态和道具位置，省去回应，给这段等待一个完整画格。',
      },
    ],
    sources: ['notes', 'bennett'],
  },
  {
    id: 'time-ellipsis',
    name: '时间省略',
    group: '节奏与信息',
    aliases: ['格间省略', '时间压缩', '跳接', '留空', '动作间省略', '省略与跳时'],
    use: '只画决定和后果，用两格之间的空白略过可推断的过程。',
    caution: '保留一个前后都能辨认的物件或空间，让省略后的人物身份明确。',
    layout: 'pair',
    beats: [
      { title: '留下起因', direction: '画出决定性的起始状态，把中段可推断的动作留在格外。' },
      { title: '展示结果', direction: '通过位置、衣着、光线或道具的变化，让读者补出经过的时间。' },
    ],
    sources: ['bennett', 'mccloud'],
  },
  {
    id: 'dramatic-irony',
    name: '戏剧性反讽（信息差）',
    group: '节奏与信息',
    aliases: ['戏剧性反讽', '信息差', '悬念', '读者先知', '伏笔', '让读者先发现'],
    use: '把线索藏在人物看不到的位置，让读者提前知道危险、惊喜或误会。',
    caution: '安排人物确实看不见线索的角度，否则人物的迟钝会破坏可信度。',
    layout: 'triptych',
    beats: [
      { title: '人物所信', direction: '先交代人物正专注的事，让其视线有明确去向。' },
      { title: '读者先见', direction: '把线索置于人物背后或遮挡之外，给读者一格确认它的意义。' },
      { title: '带着线索再看', direction: '回到仍未察觉的人，留出读者等待其发现的余地。' },
    ],
    sources: ['mccloud', 'bennett'],
  },
  {
    id: 'page-turn-hook',
    name: '翻页悬念',
    group: '节奏与信息',
    aliases: ['翻页揭示', '翻页点', '页钩', '藏答案', '翻面', '页末悬念'],
    use: '先画揭示前的页末两拍，把读者的问题留给翻页后的画面。',
    caution: '这两格用于铺垫。揭示格放到下一次翻页才可见的页，核对实际对页与读向。',
    layout: 'pair',
    beats: [
      { title: '铺垫', direction: '露出一个能引起注意的细节，同时藏住真正的对象。' },
      { title: '页末留问', direction: '在页尾停在人物即将看清的一瞬，记录翻页后要揭晓的内容。' },
    ],
    sources: ['turn', 'keli'],
  },
  {
    id: 'continuous-montage',
    name: '连续蒙太奇',
    group: '时空与蒙太奇',
    aliases: ['顺叙', '连续剪辑', '动作到动作', '连续叙事'],
    use: '让同一行动沿着一条易懂的因果链往前走。',
    caution: '每格选择确实不同的状态，读者能补上的例行动作可以省略。',
    layout: 'triptych',
    beats: [
      { title: '起因', direction: '在人物伸手或起步前，画清目标和目标所处的位置。' },
      { title: '推进', direction: '挑出行动成功所必需的一步，让物件或人物状态发生可见改变。' },
      { title: '结果', direction: '回到人物或环境，画出这一串动作最后达成了什么。' },
    ],
    sources: ['notes', 'bennett'],
  },
  {
    id: 'parallel-montage',
    name: '平行蒙太奇',
    group: '时空与蒙太奇',
    aliases: ['平行叙事', '双线并行', '双线剪辑', '平行剪辑'],
    use: '让不同地点或年代的两条线互相呼应，读者可以在交替中比较。',
    caution: '给每条线自己的场景标记，时间是否相同由这场戏决定。',
    layout: 'grid',
    beats: [
      { title: '甲线开场', direction: '确定第一条线的地点和可与另一条线呼应的姿势或物件。' },
      { title: '乙线开场', direction: '换地点或年代，让第二条线与第一条线产生可见联系。' },
      { title: '甲线发展', direction: '回到甲线的标记，选一个发生变化的状态。' },
      { title: '乙线回应', direction: '用乙线的动作或构图回应甲线的变化，收束共同主题。' },
    ],
    sources: ['notes', 'editing'],
  },
  {
    id: 'crosscut',
    name: '交叉剪辑',
    group: '时空与蒙太奇',
    aliases: ['交叉剪辑', '交替剪辑', '倒计时', '同时异地', '平行动作', '交叉蒙太奇'],
    use: '在互相关联的两处行动之间往返，让截止时刻或等待逐渐逼近。',
    caution: '先决定两线的时间关系和是否会合，用钟表、声响或事件留下证据。',
    layout: 'grid',
    beats: [
      { title: '甲线处境', direction: '画出甲线正在发生的事和时间压力。' },
      { title: '乙线动作', direction: '切到另一地点的人，交代这次动作会怎样影响甲线。' },
      { title: '甲线逼近', direction: '回到熟悉的地点标记，画出时间或处境的新变化。' },
      { title: '两线落点', direction: '呈现两条行动产生的共同后果，有交会时再画出交会位置。' },
    ],
    sources: ['notes', 'editing'],
  },
  {
    id: 'contrast-montage',
    name: '对比蒙太奇',
    group: '时空与蒙太奇',
    aliases: ['对照蒙太奇', '并置', '贫富对比', '明暗对比', '形式对比'],
    use: '并置两个可比较的场景，让处境或动作的差异从画面中显出来。',
    caution: '挑定一个共同动作、物件或构图，避免两格陌生到无从比较。',
    layout: 'pair',
    beats: [
      { title: '建立参照', direction: '画出一方怎样使用物件，或怎样生活在这个空间里。' },
      { title: '并置差异', direction: '在相近位置重复物件或姿势，改变其数量、状态、明暗或环境。' },
    ],
    sources: ['notes', 'editing'],
  },
  {
    id: 'lyrical-montage',
    name: '抒情蒙太奇',
    group: '时空与蒙太奇',
    aliases: ['景物抒情', '借景抒情', '意境', '情绪余韵'],
    use: '在事件过后串起有情绪联系的景物，让读者有时间体会余韵。',
    caution: '每格保留与人物经历相连的痕迹，让景物之间有一条可追随的情绪线。',
    layout: 'panorama',
    beats: [
      { title: '事件余声', direction: '画人物刚离开的地方，保留最后一次动作留下的痕迹。' },
      { title: '景物接续', direction: '转到能呼应此刻情绪的光影、天气或物件。' },
      { title: '余韵落点', direction: '让最后一个安静的细节回扣先前人物的经历。' },
    ],
    sources: ['notes', 'bennett'],
  },
  {
    id: 'subjective-montage',
    name: '心理蒙太奇',
    group: '时空与蒙太奇',
    aliases: ['心理描写', '内心蒙太奇', '梦境', '幻觉', '闪回', '回忆'],
    use: '借人物眼前的触发物，短暂进入记忆、想象或梦境。',
    caution: '设好进入与返回的标记。想保留疑惑时，让作者决定哪一步故意含混。',
    layout: 'triptych',
    beats: [
      { title: '现实触发', direction: '画清谁看见、摸到或听到什么，使其联想到别处。' },
      {
        title: '进入心象',
        direction: '选一幅只有这个角色会联想到的画面，借边界、明暗或重复形状标明转换。',
      },
      { title: '回到当下', direction: '重现现实里的姿势或触发物，画出心象对人物的影响。' },
    ],
    sources: ['notes', 'editing'],
  },
  {
    id: 'visual-metaphor',
    name: '视觉隐喻',
    group: '时空与蒙太奇',
    aliases: ['象征蒙太奇', '隐喻蒙太奇', '类比', '意象', '视觉比喻', '象征与视觉隐喻'],
    use: '借两个不同事物的形状、处境或运动，让情绪被读者看见。',
    caution: '保留能辨认现实层次的线索，并给象征的含义留下余地。',
    layout: 'pair',
    beats: [
      { title: '具体处境', direction: '用人物的实际动作呈现压力、期待或困境。' },
      {
        title: '意象回应',
        direction: '选一个姿态、形状或处境相呼应的意象，让并置产生第二层意思。',
      },
    ],
    sources: ['notes', 'mccloud'],
  },
  {
    id: 'recurring-motif',
    name: '视觉母题（重复意象）',
    group: '时空与蒙太奇',
    aliases: ['视觉母题', '反复蒙太奇', '首尾呼应', '回扣', '重复意象', '重复蒙太奇'],
    use: '让同一物件或姿势数次出现，用周围状态的变化累积含义。',
    caution: '第一次先让读者认清母题，最后一次要让它和角色经历发生新的关系。',
    layout: 'triptych',
    beats: [
      { title: '首次出现', direction: '自然地交代一个可辨认的物件、姿势或角落。' },
      { title: '意义变化', direction: '重复这个细节，只改持有者、状态或周围环境。' },
      { title: '回收', direction: '让同一细节再次出现，接住读者从前两格得到的信息。' },
    ],
    sources: ['notes'],
  },
  {
    id: 'same-place-time',
    name: '同景异时（固定机位）',
    group: '时空与蒙太奇',
    aliases: ['同景异时', '同空间不同时间', '共享背景', '时间推移', '同一空间', '同空异时'],
    use: '让同一处空间承载多个时刻，用固定背景凸显人物移动或岁月变化。',
    caution: '挑一种明确的时间尺度，人物的重复出现要能与多人同时在场区分。',
    layout: 'column',
    beats: [
      { title: '固定空间', direction: '选定门框、窗台或建筑轮廓，标出它们在画面里的位置。' },
      { title: '第二时刻', direction: '保持参照物，改变人物的位置、光线或能识别年代的陈设。' },
      { title: '第三时刻', direction: '沿用空间坐标，画出变化累积后的状态，为这段时间收尾。' },
    ],
    sources: ['notes', 'bennett'],
  },
  {
    id: 'graphic-match',
    name: '图形匹配剪辑',
    group: '时空与蒙太奇',
    aliases: [
      '图形匹配',
      '形状接切',
      '匹配转场',
      '匹配剪辑',
      '异时异空',
      '异时空转场',
      '异时空相接',
    ],
    use: '让相似的轮廓、方向或物件位置把读者从一个时空带进另一个。',
    caution: '第二格保留能标明新地点或新年代的证据，以免两件物品被认作一件。',
    layout: 'pair',
    beats: [
      { title: '离开原场景', direction: '把用于转场的形状、动作或线条停在清楚的位置。' },
      {
        title: '进入新场景',
        direction: '在相近位置接上呼应的形状，同时画出区别新旧场景的环境线索。',
      },
    ],
    sources: ['notes', 'editing'],
  },
  {
    id: 'balloon-flow',
    name: '对白气泡的阅读顺序',
    group: '对白与声音',
    aliases: ['气泡动线', '气泡顺序', '对白串联', '字图引导', '对话框', '用气泡引导读序'],
    use: '让读者从第一句对白看到人物表情，再顺势找到回应。',
    caution:
      '先按本作读向摆好气泡位置，让对白尾线的延长线指向说话者的嘴，检查是否误指另一张脸或遮住手势。',
    layout: 'single',
    beats: [
      {
        title: '同格一问一答',
        direction:
          '把双方摆进同一格，依照读向拉开问句和答句的高度，让两个尾尖分别指回各自的发话者。',
      },
    ],
    sources: ['lettering', 'keli'],
  },
  {
    id: 'offscreen-voice',
    name: '画外对白',
    group: '对白与声音',
    aliases: ['画外音', '场外对白', '先声后人', '旁听', '说话人未入画'],
    use: '把发话者留在画外，用越出格边的气泡尾和画内人物的反应交代声音来向。',
    caution: '画外发言仍需标上角色，构图应给后续气泡或指向画外的尾巴留位。',
    layout: 'single',
    beats: [
      {
        title: '只看听者',
        direction: '让画内人物循声转头。把气泡放在声音传来的一侧，尾尖朝向框外的发话者。',
      },
    ],
    sources: ['lettering', 'editing'],
  },
  {
    id: 'sound-bridge',
    name: '声音桥（声桥）',
    group: '对白与声音',
    aliases: ['声音转场', '拟声跨格', '声音桥', '声桥', '音桥', '跨格声桥'],
    use: '让持续的声音先出现或延续到另一处，把两格连成一次顺畅的转场。',
    caution: '拟声字或台词另放可编辑文字层，空出声源与声音去向，照顾读序。',
    layout: 'pair',
    beats: [
      { title: '声音先入', direction: '从原地点听到声响，给第一处拟声或对白预留位置。' },
      {
        title: '声音接场',
        direction: '切到声源或新地点，重复声音的形状、节奏或字势，再显出环境变化。',
      },
    ],
    sources: ['editing', 'lettering'],
  },
  {
    id: 'silent-beat',
    name: '无字分镜',
    group: '对白与声音',
    aliases: ['无声格', '默剧', '无字分镜', '表情与手势', '沉默', '无声表演'],
    use: '省去台词，利用姿态、手势和物件的位置让读者推断角色的选择。',
    caution: '遮住所有字读一遍，检查做动作的人、对象和结果是否清楚。',
    layout: 'column',
    beats: [
      { title: '欲言又止', direction: '让肩膀、嘴角或指尖先露出犹豫，给对象一个明确位置。' },
      { title: '做出选择', direction: '在手势或身体转向最清楚的一刻取景。' },
      { title: '让人读懂', direction: '给对方的反应或物件的新状态一格，让这个决定有可见的后果。' },
    ],
    sources: ['mccloud', 'keli'],
  },
  {
    id: 'sound-graphic',
    name: '拟声字（音效字）',
    group: '对白与声音',
    aliases: ['拟声字', '音喻字', '状声词', '图像化文字', '音效字', '拟声入画'],
    use: '把声音的方向、分量和距离作为画面构图的一部分。',
    caution: '先给字形留位，后续可用拟声字工具排字，保留声源和动作的接触点。',
    layout: 'single',
    beats: [
      { title: '声音落点', direction: '标好发声位置，让预留的字势沿声音传播或物体运动方向展开。' },
    ],
    sources: ['lettering'],
  },
  {
    id: 'balloon-tangency',
    name: '轮廓相切（气泡避切）',
    group: '对白与声音',
    aliases: ['切线', '气泡避让', '排字', '对白遮脸', '负空间', '气泡与轮廓避切'],
    use: '让读者一眼分清气泡边缘、发梢和背景线，也能看清是谁在说话。',
    caution:
      '缩到成品大小检查。两条轮廓若像是粘在一起，把气泡移开一点，或让它明确遮住一段次要背景线。',
    layout: 'single',
    beats: [
      {
        title: '给对白留出形状',
        direction:
          '给气泡留出一片干净背景，尾尖指向说话者。缩成阅读尺寸，确认泡身与尾尖都和发梢、背景线分得开。',
      },
    ],
    sources: ['blambot', 'lettering'],
  },
  {
    id: 'scroll-reveal',
    name: '条漫留白与滚动揭示',
    group: '格框与版式',
    aliases: ['条漫', '手机', '屏外', '留白', '悬念', '滚读', '条漫滚动揭示'],
    use: '让读者先跟女孩听见动静，再随手指向下滚动看到门后的来客。',
    caution:
      '用目标手机的长、短两种视窗检查来客第一次出现的位置。格间留白的作用取决于屏幕比例和读者的滚动速度。',
    layout: 'pause',
    beats: [
      { title: '门缝', direction: '在上格画女孩俯身听门后的抓挠声，让读者先看到她的反应。' },
      {
        title: '来客',
        direction: '留出纵向间隔，在下格低处画一只抬爪的猫。按设备视窗检查耳尖何时进入画面。',
      },
    ],
    sources: ['webtoon'],
  },
  {
    id: 'dutch-angle',
    name: '荷兰角（倾斜镜头）',
    group: '景别与机位',
    aliases: [
      '倾斜机位',
      '侧倾镜头',
      '失衡',
      'dutch angle',
      'canted framing',
      '倾斜地平线（荷兰角）',
    ],
    use: '在平正的矩形格里侧倾视点，让熟悉的地平线偏离水平，给原本平稳的场面添一分不安。',
    caution: '找一条本应水平的参照线，再看直立物是否一起侧倾。单独一段向上延伸的楼梯也会形成斜线。',
    layout: 'single',
    beats: [
      {
        title: '让地平线侧倾',
        direction: '保持矩形格框平正，把格内整个场景向一侧转。让地平线与格底形成清楚的夹角。',
      },
    ],
    sources: ['camera'],
  },
  {
    id: 'one-point-perspective',
    name: '一点透视（单点透视）',
    group: '景别与机位',
    aliases: [
      '一点透视',
      '平行透视',
      '消失点',
      '视平线',
      '引导线',
      'one-point perspective',
      '单点透视引导视线',
    ],
    use: '让现实中沿同一方向伸向远处的边线，在画面里汇向同一点。把想让读者发现的线索放在那一带。',
    caution: '平视正对一面墙，横边保持水平，竖边保持竖直。垂直于画面的那组边线才向消失点收拢。',
    layout: 'single',
    beats: [
      {
        title: '把目光引到尽头',
        direction:
          '在视平线上定一个消失点，沿地面和两侧各选一条纵深边线向它收拢，在汇聚处附近留出主体的轮廓。',
      },
    ],
    sources: ['perspective', 'cenacolo'],
  },
  {
    id: 'parallel-speed-lines',
    name: '平行速度线',
    group: '动作与视线',
    aliases: ['平行流线', '运动线', '动感线', '疾驰', 'speed lines'],
    use: '沿运动方向排列一束平行长线，让静止的单格也能读出主体正快速掠过。',
    caution: '平行线能交代运动的轴向。再用主体的姿态或后方拖迹交代它正往哪一头去。',
    layout: 'single',
    beats: [
      {
        title: '沿运动方向排线',
        direction: '选动作最清楚的一瞬，在主体身后的空处画一束长短错落的平行线，露出它的前缘。',
      },
    ],
    sources: ['effectLines', 'mangaLines'],
  },
  {
    id: 'radial-focus-lines',
    name: '集中线（放射线）',
    group: '动作与视线',
    aliases: ['放射线', '聚焦线', '视线集中', '静物强调', 'focus lines', '用集中线突出静物'],
    use: '给静止的道具一个被发现的瞬间。让四周墨线的延长线汇向道具，缩小画面仍能指出那个落点。',
    caution: '给中心留白。线头一旦穿过小物件的轮廓，最想让人看见的细节反而容易消失。',
    layout: 'single',
    beats: [
      {
        title: '让线头指向道具',
        direction: '先摆好静物，从四周向它布置几束放射线，在接近物件前收笔，留出完整轮廓。',
      },
    ],
    sources: ['effectLines', 'mangaLines'],
  },
  {
    id: 'silhouette-staging',
    name: '剪影构图',
    group: '动作与视线',
    aliases: ['动作剪影', '姿势', '外轮廓', '负形', '动作辨识', 'silhouette', '用剪影读出动作'],
    use: '把角色缩成一个黑形，只凭外轮廓交代它正在做什么，尤其适合远景和逆光。',
    caution:
      '找出传达动作的那只手、那条腿或那件道具。与躯干重叠时，试着换个观察角度，留出有意义的空隙。',
    layout: 'single',
    beats: [
      {
        title: '保住决定动作的轮廓',
        direction:
          '选动作中最有辨识度的姿态，在肢体和躯干间留出亮处。把角色涂黑，检查还能否认出动作。',
      },
    ],
    sources: ['posing'],
  },
  {
    id: 'deep-staging',
    name: '纵深调度',
    group: '景别与机位',
    aliases: [
      '纵深构图',
      '多层叙事',
      '前中后景',
      '深空间',
      'staging in depth',
      'deep staging',
      '前中后景的纵深调度',
    ],
    use: '把同一时刻有关联的线索分放在近、中、远三层，让读者从一幅画里看清它们的空间关系。',
    caution: '按成品大小检查最远的线索。可以简化远处的纹理，保住能识别人物、物件或动作的轮廓。',
    layout: 'single',
    beats: [
      {
        title: '三层信息同格可读',
        direction:
          '在一个连续空间里让前、中、后景各交代一件相关的事。错开三层的关键轮廓，遮住任一层，看看少读到了什么。',
      },
    ],
    sources: ['deepSpace', 'camera'],
  },
  {
    id: 'single-panel-sequence',
    name: '同格连续动作',
    group: '动作与视线',
    aliases: ['同格多姿态', '单格动作分解', '多态格', 'polymorphic panel'],
    use: '同一格里沿一条路径重复画出同一角色，让读者看见动作从哪里开始、怎样经过、在哪里结束。',
    caution: '固定背景与角色标记。把三个姿态缩小看，仍应能分清先后和移动方向。',
    layout: 'single',
    beats: [
      {
        title: '一条路径上的三个姿态',
        direction: '选好起点、途中和落点，在同一背景上分别画出蓄力、展开与收势。',
      },
    ],
    sources: ['polymorphic'],
  },
  {
    id: 'action-star',
    name: '动作星格',
    group: '节奏与信息',
    aliases: ['星爆代动作', '星形冲击格', 'action star', 'action star panel'],
    use: '用独占一格的星形闪光代替冲击发生的瞬间，让读者从前因和余波补出动作。',
    caution: '前后格要能辨认同一件物品。单看星形只能知道发生了冲击。',
    layout: 'column',
    beats: [
      { title: '将要碰到', direction: '让两个物体接近，露出即将接触的位置。' },
      { title: '冲击一拍', direction: '把接触的一瞬留给明暗对照的星形，让它独占整格。' },
      { title: '留下痕迹', direction: '回到物体，画出破裂、位移或形变后的样子。' },
    ],
    sources: ['actionStar'],
  },
  {
    id: 'whisper-balloon',
    name: '耳语气泡（虚线气泡）',
    group: '对白与声音',
    aliases: ['低语气泡', '悄声对白', '虚线对白框', 'whisper balloon', 'whispering'],
    use: '用断续的气泡轮廓标记低声对白，再用靠近的姿态交代谁能听见。',
    caution: '保持气泡尾尖可辨。缩小到阅读尺寸，虚线间隔和短句都应清楚。',
    layout: 'single',
    beats: [
      { title: '贴近耳语', direction: '让说话者靠向听者，把短句放进虚线气泡，尾尖指回说话者。' },
    ],
    sources: ['blambot'],
  },
  {
    id: 'three-way-dialogue',
    name: '三人对白的话轮交接',
    group: '多人场面与密集分镜',
    aliases: ['三人对话', '话轮交接', '说话人与听者', '气泡尾与视线'],
    use: '三人同场时，把上一句的听者画成下一句的发话者，让读者跟得上话轮。',
    caution: '认清发话者要看气泡尾，认清他在跟谁说话要看朝向。两条线索都要留得下。',
    layout: 'column',
    beats: [
      { title: '三人同框', direction: '交代三人的间距，让第一位举起物件向第二位发问。' },
      { title: '把话转过去', direction: '切近第二位，把目光转向第三位，用短句交代转问的缘由。' },
      { title: '第三位回应', direction: '给最后的听者一个可辨认的表情和答句，收住话轮。' },
    ],
    sources: ['kleinBalloons', 'staleyBalloons', 'comicChat'],
  },
  {
    id: 'ensemble-reestablish',
    name: '重建镜头（多人换位）',
    group: '多人场面与密集分镜',
    aliases: ['重建镜头', '重新交代站位', '回到主镜头', '群戏空间连续性'],
    use: '近景打断全场视野后，回到能看清众人的景别，交代哪些人换了位置。',
    caution: '前后全景保留相同的门、座椅或地面标记，读者才能判断是谁走动了。',
    layout: 'column',
    beats: [
      { title: '记住站位', direction: '用全景同时摆出几个人和两处固定参照。' },
      { title: '引出换位', direction: '切近转头或起身的人，让视线指出要去的位置。' },
      { title: '重建全景', direction: '回到原空间，同时画出留在原处的人和移动后相遇的人。' },
    ],
    sources: ['reestablishing', 'choiceOfFrame'],
  },
  {
    id: 'three-person-handoff',
    name: '接力传递（动作连续性）',
    group: '多人场面与密集分镜',
    aliases: ['多人交接', '道具传递', '连续动作'],
    use: '让同一件物品经过三个人，用每次接住与转手的姿态接起动作。',
    caution: '保留物品最鲜明的外形。中间人要能同时交代上一手的结果和下一手的去向。',
    layout: 'column',
    beats: [
      { title: '送出', direction: '画清物品离开第一人的手，给前进方向留空。' },
      { title: '承接转送', direction: '让第二人握住同一件物品，把目光送到下一位。' },
      { title: '落到谁手中', direction: '画清最后一人接住物品后的姿态，并带入前一人的反应。' },
    ],
    sources: ['furudate', 'animationPrinciples', 'characterStaging'],
  },
  {
    id: 'cooperative-blocking',
    name: '多人协作的场面调度',
    group: '多人场面与密集分镜',
    aliases: ['协作动作', '群体姿势', '指挥与配合'],
    use: '把操作的人、配合的人和共同目标放在一格，让读者看清每个人出了哪一份力。',
    caution: '错开脸、手和道具边缘。缩小画面后，每个人的动作仍应能单独辨认。',
    layout: 'panorama',
    beats: [
      {
        title: '同格协作',
        direction: '把操作者放在近处，让同伴分别接触同一道具，用目光和手势连起共同目标。',
      },
    ],
    sources: ['groupComposition', 'characterStaging'],
  },
  {
    id: 'paired-reactions-grid',
    name: '等幅六格（动作与反应）',
    group: '多人场面与密集分镜',
    aliases: ['规整六格', '并列反应', '双人反应', '等幅网格'],
    use: '用三行两列把动作和反应成对排列，让读者逐行比较同一拍的两个人。',
    caution: '先定每列跟随谁，再让姿态或表情逐行变化。试着遮住一列，另一列也应读得通。',
    layout: 'grid',
    beats: [
      { title: '亮出道具', direction: '让发起者举起物件，交代它的初始状态。' },
      { title: '看见道具', direction: '在同一行给听者或观看者一个平静的起始表情。' },
      { title: '施加动作', direction: '回到发起者，画清物件正在受力。' },
      { title: '预感后果', direction: '让另一人提前缩肩、躲避或捂耳。' },
      { title: '结果出现', direction: '给出物件状态的变化，并留出动作余势。' },
      { title: '反应落点', direction: '在配对的末格切近表情，收住这一拍。' },
    ],
    sources: ['order', 'navigation', 'narrativeNavigation'],
  },
  {
    id: 'parallel-strands-merge',
    name: '并行叙事（通栏汇合）',
    group: '多人场面与密集分镜',
    aliases: ['多线叙事', '双线汇合', '并行分格', '合并画格'],
    use: '先让两条行动线各占一列同步推进，再用底部通栏交代它们在哪里相遇。',
    caution: '前四格保持人物和道具的列别。汇合格要能同时找到两条线带来的东西。',
    layout: 'grid',
    beats: [
      { title: '甲线准备', direction: '给第一方和随身道具一个容易记住的局部。' },
      { title: '乙线准备', direction: '在另一列交代第二方的目标与道具。' },
      { title: '甲线动身', direction: '回到第一列，让人物带着道具接近会合处。' },
      { title: '乙线靠近', direction: '第二列也推进一步，让行进方向指向目的地。' },
      { title: '通栏汇合', direction: '在贯穿两列的横格里画出共同空间和两条行动线的结果。' },
    ],
    sources: ['watchmenGrid', 'pageDesign', 'teachingPageDesign'],
  },
  {
    id: 'parallel-diagonal-play',
    name: '平行斜格（刀片式分格）',
    group: '多人场面与密集分镜',
    aliases: ['カッター割り', '古馆春一', '刀片分格', '平行斜分格', '视线引导'],
    use: '让一连串配合动作分占几条平行斜格，用一致的斜向格沟维持球路和节奏。',
    caution: '相邻斜边应平行。把持球的手、视线和球留在各自格内。',
    layout: 'diagonal-strips',
    beats: [
      { title: '接球', direction: '在第一条斜格里画出接触点，用肢体方向交代球将去向哪里。' },
      { title: '托起', direction: '沿上一格的去向接住球，用手和眼神把它引向第三人。' },
      { title: '完成配合', direction: '保留球网或场地标志，画出最后一人起跳接应的姿态。' },
    ],
    sources: ['furudate'],
  },
  {
    id: 'divisional-panels',
    name: '一图分格',
    group: '格框与版式',
    aliases: ['divisional panels', '一图多格', '同景分格', '连续画面分格'],
    use: '先画一张连续全景，再用格沟把观看重点分开，让读者能兼读局部和整体。',
    caution: '格沟从主体之间穿过。遮住格沟后，地平线、建筑和人物比例应能接回同一空间。',
    layout: 'triptych',
    beats: [
      { title: '第一处注视', direction: '在全景一端放好人物与环境标志，让视线指向相邻区域。' },
      { title: '中间线索', direction: '沿用同一视点和水平线，在中段留出第二个注视对象。' },
      { title: '接回全貌', direction: '延续背景轮廓，在另一端安排最后一个局部并检查跨格对齐。' },
    ],
    sources: ['visualArchitecture', 'brokenIntoPanels'],
  },
  {
    id: 'double-spread',
    name: '跨页格',
    group: '格框与版式',
    aliases: ['見開きカット', '見開き', '双页展开', '跨页大格'],
    use: '把相对两页当作一个画面起稿，让主景越过中缝，再用下方小格接住细节。',
    caution: '用横向画纸规划对页。沿中线折看一次，脸、手、对白和关键细节都应落在中缝两侧。',
    layout: 'spread',
    beats: [
      {
        title: '横跨对页的主景',
        direction: '用一条连贯的地面、枝干或建筑轮廓横贯中缝，把主焦点移到一侧。',
      },
      { title: '一侧的细节', direction: '在下方取一个人物或局部，回应通栏里出现的线索。' },
      { title: '另一侧的回应', direction: '在另一半对应位置画出第二个局部，保留它与主景的联系。' },
    ],
    sources: ['panels'],
  },
  {
    id: 'manscape',
    name: '漫景',
    group: '多人场面与密集分镜',
    aliases: ['漫景', '群像大场面', '群像全景', '同场多事件'],
    use: '在同一幅大场景中安排几组各自成立的小事件，让读者从不同入口探索同一地点。',
    caution: '每组人之间要有能读懂的动作。用共同的街面或建筑连起各组，并给手和道具留出空间。',
    layout: 'panorama',
    beats: [
      {
        title: '并置几组小事件',
        direction: '先定一条连续街景，再把递物、合作、玩耍等不同动作分布在前后各处。',
      },
    ],
    sources: ['mangaExhibition'],
  },
  {
    id: 'metonymic-framing',
    name: '换喻式选择取景',
    group: '节奏与信息',
    aliases: ['metonymic selective framing', '转喻式取景', '以局部代事件', '换喻式取景'],
    use: '只画事件现场的一部分，用这个局部发生的变化提示画外的完整动作。',
    caution: '选和动作有直接关系的局部，保留能辨认的前因与后果，使线索指向具体事件。',
    layout: 'column',
    beats: [
      { title: '认识行动者', direction: '先交代即将行动的人和所处环境。' },
      { title: '只看现场局部', direction: '把关键动作留在格外，切到被它改变的水面、地面或道具。' },
      { title: '确认后果', direction: '让人物在变化后再次入画，用所在位置补足刚才省去的动作。' },
    ],
    sources: ['inference', 'inferentialPeaks'],
  },
  {
    id: 'onomatopoeic-substitution',
    name: '拟声词替代动作',
    group: '对白与声音',
    aliases: [
      'text-substitution of onomatopoeia',
      'text-substitution',
      '拟声替代',
      '拟声词替代动作',
    ],
    use: '给发声的一瞬单独留一格，只用拟声词让读者补出动作。',
    caution: '前格要让声源有可能出现，后格要给出结果。字形和音量应适合现场。',
    layout: 'column',
    beats: [
      { title: '交代声源环境', direction: '画出听者和可能传来声音的位置。' },
      { title: '只留声音', direction: '省去发声动作，用独立一格的拟声词占据这一拍。' },
      { title: '揭示来者', direction: '回到现场，画出听者的转头、物件变化或来者出现。' },
    ],
    sources: ['inference', 'soundInference'],
  },
  {
    id: 'overlap-panels',
    name: '格框叠置',
    group: '格框与版式',
    aliases: ['重ねゴマ', 'コマを重ねる', '叠格', '格框重叠', '重叠分格'],
    use: '让两个各自成立的画格错开叠放，用前框截断后框的边线来区分层次。',
    caution: '每格都要在交叠区外留一部分。把交叠区放在次要背景上，保住两边的表情。',
    layout: 'overlap',
    beats: [
      { title: '后层画格', direction: '给第一个观看对象留出轮廓，在一角预留可被覆盖的背景。' },
      {
        title: '前层画格',
        direction: '把第二格错开压在预留的一角，让前框连续、后框在遮挡处消失。',
      },
    ],
    sources: ['overlappingFrames', 'mangaExhibition'],
  },
  {
    id: 'style-ga',
    name: '全身造型画',
    group: '格框与版式',
    aliases: ['スタイル画', '全身造型画', '服装展示', '全身时装画'],
    use: '把独立的全身造型留在页侧，旁边的小格继续讲故事，让服装和表演各有空间。',
    caution: '检查头顶、衣摆和鞋尖都能读清，旁格的边线应止于全身像之外。',
    layout: 'portrait-sidebar',
    beats: [
      { title: '页侧全身像', direction: '从发型、领口到鞋尖给出一个连贯站姿，周围留白。' },
      { title: '人物入场', direction: '在旁栏第一格交代另一人物带来的物件。' },
      { title: '接过物件', direction: '在第二格靠近手或目光，画出双方的交接。' },
      { title: '读到消息', direction: '末格回到表情，让读者知道这次交接带来了什么。' },
    ],
    sources: ['styleIllustration', 'shojoFashion'],
  },
  {
    id: 'serpentine',
    name: '蛇形读序',
    group: '格框与版式',
    aliases: ['parcours en serpentin', 'parcours en S', '蛇形阅读', '折返读序'],
    use: '一行读到尽头后直接向下转弯，下一行沿相反方向继续动作。',
    caution: '拐弯处的两格要能上下接续。遮住编号，用手指追一遍状态变化。',
    layout: 'serpentine',
    beats: [
      { title: '初始状态', direction: '在首行起点交代完整的物件或角色。' },
      { title: '出现征兆', direction: '在首行末端画出第一处可辨的变化。' },
      { title: '向下转弯', direction: '在上一格正下方推进同一变化，让读者自然换行。' },
      { title: '折返收尾', direction: '沿反方向回到另一侧，画出完成后的状态。' },
    ],
    sources: ['poiret'],
  },
  {
    id: 'poof-cloud',
    name: '烟团替代变形',
    group: '节奏与信息',
    aliases: [
      'transformative suppletion panels',
      'transformative suppletion panel',
      'poof cloud',
      'TSP',
      '变形替代格',
      '变身烟团',
    ],
    use: '用突然鼓起的烟团遮住变形发生的一拍，再在同一位置揭开新的形态。',
    caution: '变形前后保留一处环境或随身标记，并让烟团把中间形态完全遮住。',
    layout: 'column',
    beats: [
      { title: '变形之前', direction: '定住观察位置，露出原来的轮廓和一个容易记住的特征。' },
      { title: '烟团遮住', direction: '让一团烟云占满主体的位置，只留环境作参照。' },
      { title: '显出新形态', direction: '烟散后在原处画出新轮廓，用相同特征交代仍是刚才的角色。' },
    ],
    sources: ['transformation', 'ricketyStitch'],
  },
  {
    id: 'radio-balloon',
    name: '电波气泡',
    group: '对白与声音',
    aliases: [
      'Radio Balloons',
      'Electric Balloons',
      'Broadcast Balloons',
      '电子传声气泡',
      '广播气泡',
    ],
    use: '用特定气泡标出从设备传来的声音，让读者同时辨认传声渠道和听众。',
    caution: '把闪电形尾尖指向扬声器。同一渠道沿用相同画法，避免尾尖靠近听者的嘴。',
    layout: 'column',
    beats: [
      { title: '设备发声', direction: '让设备和听众同框，把带折角尾巴的气泡指向设备。' },
      { title: '听众回应', direction: '沿用设备位置，切到听众听完后的眼神或表情。' },
    ],
    sources: ['blambot', 'letteringHistory'],
  },
]

export const techniqueById = new Map(storyboardTechniques.map((entry) => [entry.id, entry]))
export const techniqueGroups = [...new Set(storyboardTechniques.map((entry) => entry.group))]
export function findTechniques(query: string, group = '') {
  const words = query.trim().toLowerCase().split(/\s+/u).filter(Boolean)
  return storyboardTechniques.filter((entry) => {
    if (group && entry.group !== group) return false
    const text = [
      entry.name,
      entry.group,
      ...entry.aliases,
      entry.use,
      entry.caution,
      ...entry.beats.map((beat) => beat.title + ' ' + beat.direction),
    ]
      .join(' ')
      .toLowerCase()
    return words.every((word) => text.includes(word))
  })
}
