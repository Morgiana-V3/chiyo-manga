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
    label: 'Nate Piekos · 对白尾线与切线',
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
}

export const storyboardTechniques: StoryboardTechnique[] = [
  {
    id: 'emphasis',
    name: '小格铺垫，大格揭示',
    group: '格框与版式',
    aliases: ['主格', '主次', '重点放大', '大小变化', '主次格', '景别变化'],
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
    name: '四格起承转结',
    group: '格框与版式',
    aliases: ['四格漫画', '四格漫', '等格', '起承转合', '四格段子'],
    use: '让四个同权重的格子托住铺陈、变化和落点。',
    caution: '把真正改变局面的信息留给转折格，末格留出反应空间。',
    layout: 'grid',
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
    name: '同刻细节插格',
    group: '格框与版式',
    aliases: ['插格', '叠格', '画中画', '嵌套格', '局部放大', '同刻特写'],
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
    name: '斜格对冲',
    group: '格框与版式',
    aliases: ['斜框', '斜切格', '倾斜格', '斜格', '冲突格'],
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
    name: '上下连续分格',
    group: '格框与版式',
    aliases: ['纵向分格', '纵向条带', '落差', '向下阅读', '垂直运动'],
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
    name: '纵格跨行',
    group: '格框与版式',
    aliases: ['纵向跨行', '跨行格', '竖长格', '纵长格', '竖格', '竖幅'],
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
    name: '横向通栏',
    group: '格框与版式',
    aliases: ['横带', '宽格', '横长格', '全景格', '横向展开'],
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
        direction: '挑出这一刻唯一要看的主体，用光影、轮廓或对白围出阅读范围。',
      },
    ],
    sources: ['panels'],
  },
  {
    id: 'edge-bleed',
    name: '出血大格',
    group: '格框与版式',
    aliases: ['出血格', '满版', '通边格', '通版', 'タチキリ'],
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
    name: '整页单格',
    group: '格框与版式',
    aliases: ['整页大画', '扉页大图', '满页格', '全页主格', 'splash page'],
    use: '给登场、发现或长久的安静留一整页。',
    caution: '先定单一视觉中心，远景中小人物也能承担这一页的重点。',
    layout: 'single',
    beats: [{ title: '整页主画', direction: '先摆视觉中心，再安排人物、环境和读者视线的停留处。' }],
    sources: ['panels', 'furudate'],
  },
  {
    id: 'break-frame',
    name: '人物破框',
    group: '格框与版式',
    aliases: ['破格', '破框', '越框', '出框', '突破格线'],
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
    name: '建立镜头',
    group: '景别与机位',
    aliases: ['定场', '建立空间', '全景', '远景', '交代镜头'],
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
    name: '全景到特写',
    group: '景别与机位',
    aliases: ['推近', '景别递进', '中景', '近景', '大特写', '渐进镜头'],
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
    name: '过肩外反打',
    group: '景别与机位',
    aliases: ['外反打', '正反打', '过肩镜头', '过肩反打', '双人对话'],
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
    name: '单人内反打',
    group: '景别与机位',
    aliases: ['内反打', '内反拍', '单人反打', '单人正反打'],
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
    name: '主观视点',
    group: '景别与机位',
    aliases: ['人物视角', '第一人称', '主观镜头', 'POV', '眼位'],
    use: '让读者先认出观看者，再借角色的眼位发现一件事。',
    caution: '物件大小、俯仰角和遮挡要与该角色的身体位置相合。',
    layout: 'panorama',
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
    name: '同机位换焦点',
    group: '景别与机位',
    aliases: ['视角相同焦点不同', '同镜位换焦点', '转移焦点', '固定视点', '移焦'],
    use: '在同一场景内挪动注意对象，让第二格出现读者刚才忽略的东西。',
    caution: '固定住一项背景参照，再通过取景、明暗或人物视线转移重点。',
    layout: 'column',
    beats: [
      { title: '第一焦点', direction: '先让人物成为注意中心，把稍后要发现的物件安排在同一空间。' },
      { title: '第二焦点', direction: '保持观察方向，借裁切或明暗把目光引到先前的物件。' },
    ],
    sources: ['notes', 'camera'],
  },
  {
    id: 'foreground-framing',
    name: '前景框景',
    group: '景别与机位',
    aliases: ['框中框', '前中后景', '遮挡构图', '景深', '窥视'],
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
    name: '视线接切',
    group: '动作与视线',
    aliases: ['目光匹配', '视线引导', '视线匹配', '看与被看'],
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
    name: '越轴与重新定位',
    group: '动作与视线',
    aliases: ['主观越轴', '过轴', '跳轴', '轴线', '180度', '中性镜头'],
    use: '人物绕桌、交换位置或观察角度换边时，给读者一个重新定位的机会。',
    caution: '有意造成迷向时可缩短中间格，在分镜备注里留下这个决定。',
    layout: 'panorama',
    beats: [
      { title: '原有位置', direction: '用双人镜头交代谁在画面哪一侧，在背景立一个固定参照。' },
      { title: '越过轴线', direction: '让人物经过参照物、画一个沿轴线的镜头，或用俯视交代移动。' },
      { title: '新侧取景', direction: '从新侧恢复对话或动作，让同一背景物证明两人的新位置。' },
    ],
    sources: ['axis', 'notes'],
  },
  {
    id: 'action-match',
    name: '动作接切',
    group: '动作与视线',
    aliases: ['动作匹配', '接动作', '连续动作', 'match on action'],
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
    name: '入画与出画',
    group: '动作与视线',
    aliases: ['运动方向', '入框出框', '方向连续', '屏幕方向', '追逐'],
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
    name: '动作三拍',
    group: '动作与视线',
    aliases: ['预备动作', '蓄力', '动作分解', '接触点', '余势', '关键姿势'],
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
    name: '等拍后变速',
    group: '节奏与信息',
    aliases: ['节奏变化', '变拍', '加速', '减速', '节拍', '格间距'],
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
    name: '环境空镜',
    group: '节奏与信息',
    aliases: ['空镜头', '环境描写', '无人镜头', '侧面到侧面', '场景细节'],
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
    name: '预示格与反应格',
    group: '节奏与信息',
    aliases: ['预示格', '反应格', '预兆', '关键格', '前摇', '反应镜头'],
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
    name: '情绪反差格',
    group: '节奏与信息',
    aliases: ['反差格', '情绪反转', '落差', '反差分镜'],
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
    name: '同构图重复停顿',
    group: '节奏与信息',
    aliases: ['完全重复', '重复分镜', '固定镜头', '尴尬', '冷场', '无语'],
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
    name: '省略与跳时',
    group: '节奏与信息',
    aliases: ['格间省略', '时间压缩', '跳接', '留空', '动作间省略'],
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
    name: '让读者先发现',
    group: '节奏与信息',
    aliases: ['戏剧性反讽', '信息差', '悬念', '读者先知', '伏笔'],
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
    name: '页末悬念',
    group: '节奏与信息',
    aliases: ['翻页揭示', '翻页点', '页钩', '藏答案', '翻面'],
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
    name: '交叉蒙太奇',
    group: '时空与蒙太奇',
    aliases: ['交叉剪辑', '交替剪辑', '倒计时', '同时异地', '平行动作'],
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
    name: '象征与视觉隐喻',
    group: '时空与蒙太奇',
    aliases: ['象征蒙太奇', '隐喻蒙太奇', '类比', '意象', '视觉比喻'],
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
    name: '重复蒙太奇',
    group: '时空与蒙太奇',
    aliases: ['视觉母题', '反复蒙太奇', '首尾呼应', '回扣', '重复意象'],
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
    name: '同空异时',
    group: '时空与蒙太奇',
    aliases: ['同景异时', '同空间不同时间', '共享背景', '时间推移', '同一空间'],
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
    name: '异时空相接',
    group: '时空与蒙太奇',
    aliases: ['图形匹配', '形状接切', '匹配转场', '匹配剪辑', '异时异空', '异时空转场'],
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
    name: '用气泡引导读序',
    group: '对白与声音',
    aliases: ['气泡动线', '气泡顺序', '对白串联', '字图引导', '对话框'],
    use: '让读者从第一句对白看到人物表情，再顺势找到回应。',
    caution:
      '先按本作读向摆好气泡位置，让对白尾线的延长线指向说话者的嘴，检查是否误指另一张脸或遮住手势。',
    layout: 'column',
    beats: [
      { title: '先说的人', direction: '先给发言者的气泡留位，让落点能把目光送到听者的表情。' },
      { title: '听者回应', direction: '用表情接住上一句，再给回应气泡留出明确的阅读位置。' },
    ],
    sources: ['lettering', 'keli'],
  },
  {
    id: 'offscreen-voice',
    name: '画外对白',
    group: '对白与声音',
    aliases: ['画外音', '场外对白', '先声后人', '旁听', '说话人未入画'],
    use: '先让读者跟着画内人物听到一句话，随后才看到声音从哪里来。',
    caution: '画外发言仍需标上角色，构图应给后续气泡或指向画外的尾巴留位。',
    layout: 'panorama',
    beats: [
      { title: '先听见', direction: '把听者的反应留在画内，把说话者放在画外，标出声音来向。' },
      { title: '声音来源', direction: '切给刚才的说话者，用空间关系或姿态接上前格的声音。' },
    ],
    sources: ['lettering', 'editing'],
  },
  {
    id: 'sound-bridge',
    name: '跨格声桥',
    group: '对白与声音',
    aliases: ['声音转场', '拟声跨格', '声音桥', '声桥', '音桥'],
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
    name: '无声表演',
    group: '对白与声音',
    aliases: ['无声格', '默剧', '无字分镜', '表情与手势', '沉默'],
    use: '省去台词，利用姿态、手势和物件的位置让读者推断角色的选择。',
    caution: '遮住所有字读一遍，检查做动作的人、对象和结果是否清楚。',
    layout: 'triptych',
    beats: [
      { title: '欲言又止', direction: '让肩膀、嘴角或指尖先露出犹豫，给对象一个明确位置。' },
      { title: '做出选择', direction: '在手势或身体转向最清楚的一刻取景。' },
      { title: '让人读懂', direction: '给对方的反应或物件的新状态一格，让这个决定有可见的后果。' },
    ],
    sources: ['mccloud', 'keli'],
  },
  {
    id: 'sound-graphic',
    name: '拟声入画',
    group: '对白与声音',
    aliases: ['拟声字', '音喻字', '状声词', '图像化文字', '音效字'],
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
    name: '气泡与轮廓避切',
    group: '对白与声音',
    aliases: ['切线', '气泡避让', '排字', '对白遮脸', '负空间'],
    use: '让读者一眼分清气泡边缘、发梢和背景线，也能看清是谁在说话。',
    caution:
      '缩到成品大小检查。两条轮廓若像是粘在一起，把气泡移开一点，或让它明确遮住一段次要背景线。',
    layout: 'single',
    beats: [
      {
        title: '给对白留出形状',
        direction:
          '女孩在窗边开口。把气泡放在窗外的亮面，尾线指向她的嘴。检查窗框、发梢和气泡之间的空隙。',
      },
    ],
    sources: ['blambot', 'lettering'],
  },
  {
    id: 'scroll-reveal',
    name: '条漫滚动揭示',
    group: '格框与版式',
    aliases: ['条漫', '手机', '屏外', '留白', '悬念', '滚读'],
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
    name: '倾斜地平线（荷兰角）',
    group: '景别与机位',
    aliases: ['倾斜机位', '侧倾镜头', '失衡', 'dutch angle', 'canted framing'],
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
    name: '单点透视引导视线',
    group: '景别与机位',
    aliases: ['一点透视', '平行透视', '消失点', '视平线', '引导线', 'one-point perspective'],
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
    name: '用集中线突出静物',
    group: '动作与视线',
    aliases: ['放射线', '聚焦线', '视线集中', '静物强调', 'focus lines'],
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
    name: '用剪影读出动作',
    group: '动作与视线',
    aliases: ['动作剪影', '姿势', '外轮廓', '负形', '动作辨识', 'silhouette'],
    use: '把人物缩成一个黑形，只凭外轮廓也能看出正在做什么。适合远景和逆光中的关键动作。',
    caution:
      '找出传达动作的那只手、那条腿或那件道具。与躯干重叠时，试着换个观察角度，留出有意义的空隙。',
    layout: 'single',
    beats: [
      {
        title: '保住决定动作的轮廓',
        direction:
          '选动作中最有辨识度的姿势，给关键肢体与躯干之间留一块亮面。把人物涂黑，检查还能否认出动作。',
      },
    ],
    sources: ['posing'],
  },
  {
    id: 'deep-staging',
    name: '前中后景的纵深调度',
    group: '景别与机位',
    aliases: ['纵深构图', '多层叙事', '前中后景', '深空间', 'staging in depth', 'deep staging'],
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
