export interface TechniqueArt {
  file: string
  caption: string
  steps?: string[]
}

export const techniqueArt: Record<string, TechniqueArt> = {
  emphasis: {
    file: 'v5-emphasis.webp',
    caption:
      '右上只露出书后的条纹尾巴，左格让读者跟着女孩转眼寻找。下方主格才交代书堆上的整只猫和面对它的女孩。',
    steps: ['v5-emphasis-step-1.webp', 'v5-emphasis-step-2.webp', 'v5-emphasis-step-3.webp'],
  },
  'four-beat': {
    file: 'v5-four-beat.webp',
    caption:
      '先看女孩的眼神，再看箱口探出的猫爪。第三格猫露出整张脸，末格箱子空了，它已经蜷在女孩膝上睡着了。',
    steps: [
      'v5-four-beat-step-1.webp',
      'v5-four-beat-step-2.webp',
      'v5-four-beat-step-3.webp',
      'v5-four-beat-step-4.webp',
    ],
  },
  'inset-detail': {
    file: 'v5-inset-detail.webp',
    caption:
      '大格里女孩蹲在猫面前，伸手碰到它抬起的前爪。左上的小格只放大这一处接触，主格里仍能看见完整动作。',
    steps: ['v5-inset-detail-step-1.webp', 'v5-inset-detail-step-2.webp'],
  },
  'diagonal-impact': {
    file: 'v5-diagonal-impact.webp',
    caption: '上格伞面被风推向斜边，下格女孩站稳、双手把伞柄往另一侧拉，动作与斜向格沟形成对冲。',
  },
  'vertical-drop': {
    file: 'v5-vertical-drop.webp',
    caption:
      '黑猫在横梁上压低身体，下一格从同一根横梁旁跃下，末格在地砖上落地。横梁和地面交代了三次姿态的高度。',
    steps: [
      'v5-vertical-drop-step-1.webp',
      'v5-vertical-drop-step-2.webp',
      'v5-vertical-drop-step-3.webp',
    ],
  },
  'spanning-panel': {
    file: 'v5-spanning-panel.webp',
    caption: '右侧长格把灯柱和女孩的全身收在一起，贯穿左边两行；左上切近灯面，左下才看女孩的目光。',
    steps: [
      'v5-spanning-panel-step-1.webp',
      'v5-spanning-panel-step-2.webp',
      'v5-spanning-panel-step-3.webp',
    ],
  },
  'horizontal-bands': {
    file: 'v5-horizontal-bands.webp',
    caption:
      '从上往下读，近处的铁轨贯穿每个横格。远处由稻田变成河面与拱桥，最后是镇上的站房和月台，三个地点连出一段行程。',
    steps: [
      'v5-horizontal-bands-step-1.webp',
      'v5-horizontal-bands-step-2.webp',
      'v5-horizontal-bands-step-3.webp',
    ],
  },
  'open-border': {
    file: 'v5-open-border.webp',
    caption:
      '女孩侧过脸，发梢、嘴角和领线把她从纸白中勾出来。整页只有一个人，四周的留白承担了格框的作用。',
  },
  'edge-bleed': {
    file: 'v5-edge-bleed.webp',
    caption: '树冠与叶片冲出纸张上沿和两边，伞和裙摆从底边延续出去。女孩的脸和握伞的位置留在画内。',
  },
  'splash-page': {
    file: 'v5-splash-page.webp',
    caption:
      '整页只留一次相逢。大面积屋顶、层层梁柱和长椅拉出站台纵深，近处蹲下的女孩和小猫是唯一的叙事焦点。',
  },
  'break-frame': {
    file: 'v5-break-frame.webp',
    caption:
      '灰色格框在女孩的头发两侧中断，头顶伸入框外的纸白，制服躯干仍落在框内。完整的人物轮廓把前后两层空间分开。',
  },
  'staggered-rows': {
    file: 'v5-staggered-rows.webp',
    caption:
      '从右上角的盒子读到女孩，再读下排她开盒后的目光和盒中苹果。上下两排的竖缝分落在右侧与左侧，读者能看清哪两格属于同一排。',
    steps: [
      'v5-staggered-rows-step-1.webp',
      'v5-staggered-rows-step-2.webp',
      'v5-staggered-rows-step-3.webp',
      'v5-staggered-rows-step-4.webp',
    ],
  },
  'establish-space': {
    file: 'v5-establish-space.webp',
    caption: '门框先把右边的女生、左边长凳上的猫和墙上的钟收进同一个远景，下格才切近女生回头的脸。',
  },
  'distance-change': {
    file: 'v5-distance-change.webp',
    caption:
      '第一格先看清门前的石砖、门垫和整只猫，再切近猫的两只眼睛，末格只留一只眼和周围的黑色毛纹。',
  },
  'over-shoulder': {
    file: 'v5-over-shoulder.webp',
    caption: '上格从女生的马尾和肩后看见戴帽男子开口，下格以男子的后脑和帽檐作前景，接住女生的笑。',
  },
  'clean-reverse': {
    file: 'v5-clean-reverse.webp',
    caption:
      '女生独自在上格朝左看，下格戴眼镜的长者朝右看。两格都拿掉对方的肩，用相向的视线维持交谈关系。',
  },
  'subjective-view': {
    file: 'v5-subjective-view.webp',
    caption: '女生俯身望向缝隙，中格沿着她的视线看见猫爪压住纸片，末格再回到她停住的表情。',
  },
  'high-low-angle': {
    file: 'v5-high-low-angle.webp',
    caption:
      '上格从楼梯平台上方俯看，地砖和栏杆围住女生的头顶；下格移至栏杆下方向上看，背景换成顶灯，女学生的下颌显出来。',
  },
  'fixed-focus-shift': {
    file: 'v5-fixed-focus-shift.webp',
    caption:
      '左侧弦乐器与右侧礼帽的站位始终相同。上格亮区罩住琴身，下格光束移到礼帽，画面重心随之换边。',
  },
  'foreground-framing': {
    file: 'v5-foreground-framing.webp',
    caption: '左侧的柜门、上方的隔板和右侧的衣物挡住视野，女生拿纸条的脸和手刚好落在中央的亮缝里。',
  },
  'eyeline-match': {
    file: 'v5-eyeline-match.webp',
    caption: '上格先给女生向下看的侧脸，下格俯看一只站在两只鞋尖之间抬头的猫，直接回答她在看什么。',
  },
  'axis-change': {
    file: 'v5-axis-change.webp',
    caption:
      '首格在白墙前建立左黑方、右白球。中格正俯视木纹桌面，交代两物之间的空隙；末格从桌子对侧看，白球变在左边、黑方块变在右边，背景也换成了帷幕。',
    steps: [
      'v5-axis-change-step-1.webp',
      'v5-axis-change-step-2.webp',
      'v5-axis-change-step-3.webp',
    ],
  },
  'action-match': {
    file: 'v5-action-match.webp',
    caption:
      '上格交代女生俯身握笔，笔尖斜向左下方；切到纸面的特写时，笔尖沿着同一方向接触纸张，留下短短的石墨痕。',
  },
  'screen-direction': {
    file: 'v5-screen-direction.webp',
    caption: '女生在上格走到右边框，下格从左边框走入下一段站台，脚步一直向右。',
  },
  'motion-phases': {
    file: 'v5-motion-phases.webp',
    caption:
      '先留出鞋尖与足球的一小段距离，中格让鞋和球碰到一起，下格沿用同一机位，球已经飞到画面最右端。',
  },
  'tempo-shift': {
    file: 'v5-tempo-shift.webp',
    caption:
      '上排三个窄格重复指尖触票的构图，下方大格切到伸出手掌与纸票的新姿态，格幅和动作同时变化。',
  },
  'environment-cutaway': {
    file: 'v5-environment-cutaway.webp',
    caption: '前两格给提包离去的女孩与她的脸，末格完全切到木条和搭在上面的条纹围巾，没人占据主体。',
  },
  'anticipation-reaction': {
    file: 'v5-anticipation-reaction.webp',
    caption:
      '上格近看手与绳，中格气球脱离掌握，末格切近张口的脸和举起的手，绳、事件、反应分别清楚。',
  },
  'emotion-reversal': {
    file: 'v5-emotion-reversal.webp',
    caption:
      '上格笑着双手拿着完整信封，下格撕开纸，女孩含泪收住笑，背景也由白转黑，前后同一参照清楚。',
  },
  'identical-hold': {
    file: 'v5-identical-hold.webp',
    caption: '两格机位、伞尖、膝盖和椅背都稳在相同位置，小幅留白承担等候。',
  },
  'time-ellipsis': {
    file: 'v5-time-ellipsis.webp',
    caption: '同一俯视机位下从空白画本到画满建筑与钟面，省去中间绘制过程。',
  },
  'dramatic-irony': {
    file: 'v5-dramatic-irony.webp',
    caption: '女孩看手里的钱，小猫在中格靠近她手臂下方的袋口，读者比女孩先看到猫。',
  },
  'page-turn-hook': {
    file: 'v5-page-turn-hook.webp',
    caption: '桌上闭合的盒子停两拍，小动静后才切近女孩凑向它的耳朵与脸，盒子维持关闭，悬念未揭。',
  },
  'continuous-montage': {
    file: 'v5-continuous-montage.webp',
    caption: '窗框、花盆、茎的布置稳定，单一花头从紧闭到侧向初放再完全展开，花的变化清楚可读。',
  },
  'parallel-montage': {
    file: 'v5-parallel-montage.webp',
    caption:
      '上下两排各有长者与女孩。茶壶和长椅区别地点，两人各自让手里的折纸从折起到展开，手部和折纸状态可读。',
  },
  crosscut: {
    file: 'v5-crosscut.webp',
    caption:
      '右列等待上车的女孩摊开手，左列窗口的站员将桌上拾起的车票递向对应的画外位置；两条线通过车票和接应动作关联。',
  },
  'contrast-montage': {
    file: 'v5-contrast-montage.webp',
    caption:
      '两格保留长椅与多把收伞；下格女孩撑起补过的伞，旁边和膝上的猫同处伞下，收起与分享的对比明确。',
  },
  'lyrical-montage': {
    file: 'v5-lyrical-montage.webp',
    caption: '无人长椅的折伞、从棚檐落下的雨滴和水纹中漂着的纸船是三个独立景别，雨贯穿其间。',
  },
  'subjective-montage': {
    file: 'v5-subjective-montage.webp',
    caption: '同一星形物件在女孩手中前后保留，中间柔边小景中孩子与长者牵动衣物，虚实清楚。',
  },
  'visual-metaphor': {
    file: 'v5-visual-metaphor.webp',
    caption: '女孩握紧包带，切到两桩之间绷紧的绳结，收紧手势与绳结产生可辨认的形态呼应。',
  },
  'recurring-motif': {
    file: 'v5-recurring-motif.webp',
    caption: '带黑星的圆牌重复三次，挂环和行李箱始终可辨；中格圆牌挂水滴，末格箱盖打开。',
  },
  'same-place-time': {
    file: 'v5-same-place-time.webp',
    caption: '左侧树干、右侧长椅相对位置稳定，三格枝叶从少到密再到光秃，末格座面、椅背和树枝积雪。',
  },
  'graphic-match': {
    file: 'v5-graphic-match.webp',
    caption:
      '屋檐间的白色满月重复后切到桌上的米饭碗，两个中央的亮圆形保持同一横向中心，环境与视角明确不同。',
  },
  'balloon-flow': {
    file: 'v5-balloon-flow.webp',
    caption:
      '两条竖格右女孩、左站员；右上问句和左下答句分别在各自人物所在格内，读序明确，文字可辨。',
  },
  'offscreen-voice': {
    file: 'v5-offscreen-voice.webp',
    caption: '女孩嘴闭合，右上 MISS! 气泡尾线沿右边缘朝外，画内只有听者，声音的来向明确。',
  },
  'sound-bridge': {
    file: 'v5-sound-bridge.webp',
    caption: '檐下铃旁的 DING 与窗边女孩头顶的 DING 形状相同，铃在中间摆动，声音跨到室内。',
  },
  'silent-beat': {
    file: 'v5-silent-beat.webp',
    caption:
      '女孩看向车上的男孩，随后举起手，男孩也举手微笑；同一机位和两条视线保持，双方手指和表情可读。',
  },
  'sound-graphic': {
    file: 'v5-sound-graphic.webp',
    caption: '握住卷帘的手接到落地瞬间的透视画面，黑色 CLANG 与放射线同框，接触点和字均清楚。',
  },
  'balloon-tangency': {
    file: 'v5-balloon-tangency.webp',
    caption: '小白气泡处在宽黑墙中，泡身和发梢、窗框隔开，尾线在女孩开口前停住，人物剪影清晰。',
  },
  'scroll-reveal': {
    file: 'v5-scroll-reveal.webp',
    caption: '顶格女孩俯向门边侧耳，底格才出现以爪抓门的小猫，二者相隔大段空白，位置适合滚动揭示。',
  },
  'dutch-angle': {
    file: 'v5-dutch-angle.webp',
    caption:
      '外侧格框保持平正，走廊里的门柱却一起向右倾斜。用格框的竖边作参照，就能看清女孩身后的空间歪了多少。',
  },
  'one-point-perspective': {
    file: 'v5-one-point-perspective.webp',
    caption:
      '沿着地砖接缝、墙脚和天花板的边线往里看，视线会收向走廊尽头的黑门。两侧门框保持直立，门上的白色圆窗点出终点。',
  },
  'parallel-speed-lines': {
    file: 'v5-parallel-speed-lines.webp',
    caption:
      '女孩向右跑，马尾向左甩。长短不同的水平线从身后掠过，在脸前收住，给她跑去的方向留出白地。',
  },
  'radial-focus-lines': {
    file: 'v5-radial-focus-lines.webp',
    caption:
      '格边的细线从四面聚向钥匙，在钥匙周围留出一圈白。沿任意一束线往里看，都能找到这件静止的小物。',
  },
  'silhouette-staging': {
    file: 'v5-silhouette-staging.webp',
    caption:
      '女孩伸直一只手臂，把三角旗举到身体右侧。手臂下方和旗面周围的白地让动作轮廓清楚，缩成小图也能认出她正举旗。',
  },
  'deep-staging': {
    file: 'v5-deep-staging.webp',
    caption:
      '近处敞着的空猫笼先交代了问题，女孩蹲在笼旁查看，远处窗台上的黑猫给出了答案。笼门、人脸和猫的侧影都能同时看清。',
  },
}
