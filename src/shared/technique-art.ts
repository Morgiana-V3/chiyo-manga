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
    caption:
      '右边的长格从信号灯一直画到女孩脚下，左上单独取灯面，左下才切近她仰看的脸。三个画格里的视线都能找到同一盏灯。',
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
      '上方时钟和下方列车各有格框，中间坐在长椅上的女孩四周留白。目光可以从钟面经过她的侧脸，再落到离站的车上。',
  },
  'edge-bleed': {
    file: 'v5-edge-bleed.webp',
    caption: '树冠与叶片冲出纸张上沿和两边，伞和裙摆从底边延续出去。女孩的脸和握伞的位置留在画内。',
  },
  'splash-page': {
    file: 'v5-splash-page.webp',
    caption:
      '站台顶棚和地砖占满整页，女孩蹲下与猫相望。从顶棚到地面都在同一个画面里，相逢的一刻占了一整页。',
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
    caption:
      '远景把长椅上的猫、墙上的钟和右侧柱边的女生收在一起。下格切近她的脸，视线仍朝着长椅那一边。',
  },
  'distance-change': {
    file: 'v5-distance-change.webp',
    caption:
      '第一格先看清门前的石砖、门垫和整只猫，再切近猫的两只眼睛，末格只留一只眼和周围的黑色毛纹。',
  },
  'over-shoulder': {
    file: 'v5-over-shoulder.webp',
    caption:
      '上格越过女生的肩看见戴眼镜的长者回头，下格换到长者肩后，看清女生回应的笑容。前景里的背影交代了机位的交换。',
  },
  'clean-reverse': {
    file: 'v5-clean-reverse.webp',
    caption:
      '女生独自在上格朝左看，下格戴眼镜的长者朝右看。两格都拿掉对方的肩，用相向的视线维持交谈关系。',
  },
  'subjective-view': {
    file: 'v5-subjective-view.webp',
    caption:
      '女孩先低头往长椅下找，中格沿她的眼位从两根板条之间看见压着纸票的小猫，末格回到她放松下来的脸。',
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
    caption:
      '从储物柜里向外看，近处的柜边、上沿和衣物围住亮处。女生低头读膝上的信，脸和信纸都留在这片开口内。',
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
      '第一格里女孩收腿对准足球，中格切近鞋面碰球的位置，末格拉远，球已向右飞开，踢出的腿还没有收回。',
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
      '先见捏着气球绳的手，再见气球越过屋檐升远，最后才切到女孩仰起的脸。目光指出她也看到了刚发生的事。',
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
      '右上女生在列车旁翻找，左上站员在另一间屋里发现车票。右下女生在车门旁伸手，左下她拿着车票，站员也出现在身后。',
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
      '两人同站在一格里。女生身边右上的「Mine?」先入眼，站员身侧左下的「Yours.」接住问句，两个气泡之间留出了看表情的空间。',
  },
  'offscreen-voice': {
    file: 'v5-offscreen-voice.webp',
    caption:
      '女孩侧脸看向右侧门口，嘴唇闭着。右上的「MISS!」有一条指向画外的尾线，读者先看见听者，发话者仍在框外。',
  },
  'sound-bridge': {
    file: 'v5-sound-bridge.webp',
    caption: '檐下铃旁的 DING 与窗边女孩头顶的 DING 形状相同，铃在中间摆动，声音跨到室内。',
  },
  'silent-beat': {
    file: 'v5-silent-beat.webp',
    caption:
      '女生先望向车窗里的同伴，中格低头鞠躬，末格站在原地目送列车离开。姿态和逐渐空出的站台说完了这次告别。',
  },
  'sound-graphic': {
    file: 'v5-sound-graphic.webp',
    caption: '握住卷帘的手接到落地瞬间的透视画面，黑色 CLANG 与放射线同框，接触点和字均清楚。',
  },
  'balloon-tangency': {
    file: 'v5-balloon-tangency.webp',
    caption:
      '「Hi!」的白气泡落在左上方均匀的灰底上，尾尖朝向女孩。尾尖与发梢之间还能看见一段灰色空隙。',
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
      '逆光把窗边伸懒腰的猫连成一块黑形。前爪伸远、后背抬高、尾巴上弯，腿与腹部之间的亮处让姿势一眼可辨。',
  },
  'deep-staging': {
    file: 'v5-deep-staging.webp',
    caption:
      '左下的空猫笼占着近景，中景的女孩坐在凳上，后面窗台上蜷着黑猫。笼、侧脸与猫的轮廓互相错开，三层同时可读。',
  },
  'single-panel-sequence': {
    file: 'v5-single-panel-sequence.webp',
    caption:
      '黑尾白猫从右上墙头起跳，伸爪穿过半空，在左下石地落下。连续的墙面把三个姿态连成一次跳跃。',
  },
  'action-star': {
    file: 'v5-action-star.webp',
    caption: '气球贴近仙人掌，下一格黑底上只剩白色星芒。末格的球皮挂在刺上，补全了爆裂的一瞬。',
  },
  'whisper-balloon': {
    file: 'v5-whisper-balloon.webp',
    caption: '女孩靠近同伴耳边，用手拢住嘴。上方写着 Psst 的虚线气泡把这句耳语和普通对白区分开。',
  },
  'three-way-dialogue': {
    file: 'v5-three-way-dialogue.webp',
    caption: '站务员举起失物问「Yours?」，黑发女生转向身侧答「Hers.」，浅发女生笑着认领「Mine!」。',
    steps: [
      'v5-three-way-dialogue-step-1.webp',
      'v5-three-way-dialogue-step-2.webp',
      'v5-three-way-dialogue-step-3.webp',
    ],
  },
  'ensemble-reestablish': {
    file: 'v5-ensemble-reestablish.webp',
    caption:
      '先看长椅上的两人和门边的长者，再切近女生转头。回到全景时，同伴还坐着，女生已站在长者面前。',
    steps: [
      'v5-ensemble-reestablish-step-1.webp',
      'v5-ensemble-reestablish-step-2.webp',
      'v5-ensemble-reestablish-step-3.webp',
    ],
  },
  'three-person-handoff': {
    file: 'v5-three-person-handoff.webp',
    caption:
      '纸飞机先从男生手里飞出，中格由马尾女生接住，末格到了短发女生手里。同一处折角串起三次持有关系。',
  },
  'cooperative-blocking': {
    file: 'v5-cooperative-blocking.webp',
    caption: '左前方的女生举起相机，后方同伴各执横幅一端。镜头朝向横幅，两组人的动作合成一次拍照。',
  },
  'paired-reactions-grid': {
    file: 'v5-paired-reactions-grid.webp',
    caption:
      '左列男孩举起、挤压气球，最后手间只剩碎片。右列女孩依次注视、捂耳、笑起来，每行都能横向对照。',
  },
  'parallel-strands-merge': {
    file: 'v5-parallel-strands-merge.webp',
    caption:
      '左列女生端起蛋糕，右列男生带上礼物。最下方一格横跨两列，两件东西终于出现在同一张生日桌前。',
  },
  'parallel-diagonal-play': {
    file: 'v5-parallel-diagonal-play.webp',
    caption:
      '从上到下，球依次经过垫球的前臂、托球的双手和网前队员的掌边。两道同向斜缝把接力分成三拍。',
  },
  'divisional-panels': {
    file: 'v5-divisional-panels.webp',
    caption: '三道竖幅取自同一幅水族馆全景。观众分居水槽前，鳐鱼、水面和栏杆越过格沟后仍能接起来。',
    steps: [
      'v5-divisional-panels-step-1.webp',
      'v5-divisional-panels-step-2.webp',
      'v5-divisional-panels-step-3.webp',
    ],
  },
  'double-spread': {
    file: 'v5-double-spread.webp',
    caption:
      '樱树的枝冠越过中缝，连起两边的村屋和小桥。下排左格的女孩伸手接花瓣，右格收进枝头的小鸟和旁边孩子的脸。',
  },
  manscape: {
    file: 'v5-manscape.webp',
    caption: '摊主在街边递出点心，另一侧的女孩围着鱼盆。街道和棚檐把各自忙碌的人们连在一个场景里。',
  },
  'metonymic-framing': {
    file: 'v5-metonymic-framing.webp',
    caption:
      '泳者站在池沿，下一格只画水花和涟漪，最后才看见戴泳帽的脸浮在水面。水花替读者补上入水的一拍。',
  },
  'onomatopoeic-substitution': {
    file: 'v5-onomatopoeic-substitution.webp',
    caption: '女生身旁是一扇关着的门，中格只写 KNOCK!，末格门口有人出现。敲门的手始终留在画外。',
  },
  'overlap-panels': {
    file: 'v5-overlap-panels.webp',
    caption:
      '女生所在的格框在左上，祖母的格框从右下压住它的一角。两人的脸各自在交叠区外，两个画框都伸出对方。',
    steps: ['v5-overlap-panels-step-1.webp', 'v5-overlap-panels-step-2.webp'],
  },
  'style-ga': {
    file: 'v5-style-ga.webp',
    caption: '页左女生从领巾到鞋都完整可见。右侧三个小格依次画同伴递信、女生接信和读信时的笑容。',
  },
  serpentine: {
    file: 'v5-serpentine.webp',
    caption: '从左上完整的蛋读到右上的裂口，向下看右下探出身子的小鸡，再向左读到离开蛋壳的小鸡。',
  },
  'poof-cloud': {
    file: 'v5-poof-cloud.webp',
    caption:
      '圆桌上的黑猫藏进一团烟，烟散后变成白兔。桌边和窗框都没动，两种形态还戴着同一只波点领结。',
  },
  'radio-balloon': {
    file: 'v5-radio-balloon.webp',
    caption: '收音机上方的 GOOD MORNING! 带着锯齿边和闪电形尾巴，尾尖落向机身。下格女生在旁微笑。',
  },
}
