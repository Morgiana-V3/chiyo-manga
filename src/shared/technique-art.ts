import type { TechniqueLayout } from './storyboard-techniques'
import { studyArt } from './technique-studies'

// Step numbers refer to the original catalogue. Shorter trials omit pauses
// without destroying the text the author typed for the six-panel version.
export type TechniqueTrial = { layout: TechniqueLayout; steps?: number[] }
export interface TechniqueArt {
  file: string
  caption: string
  steps?: string[]
  compare?: {
    width: number
    height: number
    question: string
    variants: {
      label: string
      rect: [number, number, number, number]
      note: string
      trial?: TechniqueTrial
    }[]
  }
}

export const techniqueArt: Record<string, TechniqueArt> = {
  ...studyArt,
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
  'joined-balloons': {
    file: 'v5-joined-balloons.webp',
    caption: '女孩回头说自己找到了，下一句才说东西在包里。两段上下相连，腰部不断气。',
  },
  'interrupting-balloons': {
    file: 'v5-interrupting-balloons.webp',
    caption: '两人面对面，后一人探身打断，第二个气泡压在第一个上面，两条尾巴各有所指。',
  },
  'shared-balloon': {
    file: 'v5-shared-balloon.webp',
    caption: '左右两人同时愣住，短促的问句居中落下，一根尾巴指向一张嘴。',
  },
  'thought-balloon': {
    file: 'v5-thought-balloon.webp',
    caption: '让女孩低头翻包，圆点从头侧一路变大，接到心里的那句话。',
  },
  'uni-flash': {
    file: 'v5-uni-flash.webp',
    caption:
      '白色心声从黑场里突然冒出来，放射线向四边扩散。向下切到车票和女孩僵硬的表情，让她继续闭着嘴。',
  },
  'monologue-caption': {
    file: 'v5-monologue-caption.webp',
    caption:
      '车站里的人朝轨道看，第一人称方框放在视线所及的地方。同一机位拍空站台，第二只方框接完当年的误会。',
  },
  'balloon-connectors': {
    file: 'v5-balloon-connectors.webp',
    caption: '把呼唤和追问分进两个圆泡，中间以一条细带相连，末端收向女孩。',
  },
  'burst-balloon': {
    file: 'v5-burst-balloon.webp',
    caption: '奔跑的女孩占右侧，喊声刺破左侧成片黑色的车身。',
  },
  'wavy-balloon': {
    file: 'v5-wavy-balloon.webp',
    caption: '身体伏向前，手按在胸前，几乎说不出的词躲在一只小颤泡里。',
  },
  'butted-balloon': {
    file: 'v5-butted-balloon.webp',
    caption:
      '用屋顶和铁轨标出地点，留一小段无声的空白。女孩看向画外，提问的气泡被左边界切齐，问句留在格内。',
  },
  'ellipsis-balloon': {
    file: 'v5-ellipsis-balloon.webp',
    caption:
      '同伴转头问车票的下落，给出明确的视线。切到被问的人，目光滑开，留一只只排省略号的气泡。',
  },
  'pictorial-balloon': {
    file: 'v5-pictorial-balloon.webp',
    caption: '座位上的女孩摸着包，圆点尾气泡里单独浮起那张票。',
  },
  'traveled-path': {
    file: 'v5-traveled-path.webp',
    caption: '先给纸飞机一个清楚的朝向，断续的弧线在机尾后方绕回身后。',
  },
  'future-path': {
    file: 'v5-future-path.webp',
    caption: '桌球在左下静止，对角的袋口是目标，直线向前走到袋口旁。',
  },
  'vibration-lines': {
    file: 'v5-vibration-lines.webp',
    caption: '手机搁在桌上，屏幕保持纯黑，几圈很短的薄线贴着外壳震起来。',
  },
  'partial-afterimage': {
    file: 'v5-partial-afterimage.webp',
    caption: '肩膀没有动，脸停在正中，头发和轮廓在两侧各留一道残影。',
  },
  'suppletion-lines': {
    file: 'v5-suppletion-lines.webp',
    caption: '球的前半圈和弧形球缝是实线，后半圈散成水平拖线。',
  },
  'impact-star': {
    file: 'v5-impact-star.webp',
    caption: '篮球压向地面，一小片白色爆星只出现在下沿和投影相接处。',
  },
  'parallel-hatching': {
    file: 'v5-parallel-hatching.webp',
    caption: '杯身亮侧留白，暗侧排一组方向稳定的线，桌面投影逐渐加密。',
  },
  'cross-hatching': {
    file: 'v5-cross-hatching.webp',
    caption: '先保留杯身轮廓，再让第二组线落在杯底与桌面接缝处。',
  },
  'pallor-lines': {
    file: 'v5-pallor-lines.webp',
    caption: '纸页遮住胸口，女孩嘴角还带着笑意。纸和脸的位置不动，眉上落下密密的竖线，眼神僵住。',
  },
  'contour-hatching': {
    file: 'v5-contour-hatching.webp',
    caption: '弧线沿着杯身从亮部转向暗部，靠近杯耳时让线条更密一些。',
  },
  'stippled-glow': {
    file: 'v5-stippled-glow.webp',
    caption: '路灯中心留白，白点由密转疏，到远处回到一整片黑。',
  },
  'glossy-black-hair': {
    file: 'v5-glossy-black-hair.webp',
    caption: '侧低头的女孩靠近白背景，发顶与马尾各有一处断开的白色反光。',
  },
  'chibi-shift': {
    file: 'v5-chibi-shift.webp',
    caption:
      '女孩保持普通比例，在书架前发现一本想看的书。书架隐去，抱书的女孩缩成小小一团，高兴得踮起脚。',
  },
  'emotional-floral-background': {
    file: 'v5-emotional-floral-background.webp',
    caption: '抬头的人物旁还能看见吊环。她的动作几乎没变，周围的吊环换成大朵的花。',
  },
  'lost-edge': {
    file: 'v5-lost-edge.webp',
    caption: '先看到细长的门缝，再从连成一片的墨色里认出猫耳和眼睛。',
  },
  'white-keyline': {
    file: 'v5-white-keyline.webp',
    caption: '猫藏在黑墙前，耳尖、脸颊和胡须用断续白边从背景浮出来。',
  },
  'rain-line-reversal': {
    file: 'v5-rain-line-reversal.webp',
    caption: '浅天里的黑斜线越过屋檐后转成白线，水珠从瓦边滴下。',
  },
  'blind-shadows': {
    file: 'v5-blind-shadows.webp',
    caption: '侧面的女孩看向窗外，亮暗条带随头发、脸和肩膀转折。',
  },
  'eyes-in-shadow': {
    file: 'v5-eyes-in-shadow.webp',
    caption:
      '女孩低头读纸上的内容，眼睛和嘴角都清晰可见。同一张脸，眼周沉进黑块里，只留下弯起的一点嘴角。',
  },
  'negative-panel': {
    file: 'v5-negative-panel.webp',
    caption:
      '白底上的人物抬起头，黑发和衣领构成剪影。黑底上的同一轮廓换成白发和亮领子，停在意外传来的那一刻。',
  },
  'dialogue-angles': {
    compare: {
      width: 1708,
      height: 1792,
      question: '人物站着不动，怎样避免同页反复出现相似的脸？',
      variants: [
        {
          label: '原稿',
          rect: [14, 14, 846, 888],
          note: '相近的两张侧脸在同一列里很醒目。若要让人察觉细微的表情变化，保留这样的对照就有意义。',
        },
        {
          label: '平移取景',
          rect: [862, 14, 1694, 888],
          note: '改变脸和气泡在格内的位置，仍保留原本的朝向。适合轮廓挤在同一边、又不想放弃表情时。',
        },
        {
          label: '门口俯拍',
          rect: [14, 904, 846, 1778],
          note: '用俯视全景先交代站姿和门槛。读者看清人在何处以后，再把近景留给语气发生变化的一刻。',
        },
        {
          label: '过肩镜头',
          rect: [862, 904, 1694, 1778],
          note: '从一人肩后看向另一人，能在同一格里保留听者和两人之间的距离。需要看清细小表情时，留意远处的脸是否够大。',
        },
      ],
    },
    file: 'v5-dialogue-angles.webp',
    caption:
      '先遮住对白看整页。脸的大小、朝向和气泡位置都相似时，隔着一格也可能显得重复。比较不同取景，决定哪一刻最值得看清表情。',
  },
  'wide-panel-placement': {
    compare: {
      width: 2556,
      height: 1303,
      question: '一整排应该留给地点、转折，还是事后的反应？',
      variants: [
        {
          label: '开头宽格',
          trial: { layout: 'wide-first' },
          rect: [14, 14, 846, 1289],
          note: '地点刚换，先让人物和环境同框。前一页已经交代过站位时，可以把面积留给后面的变化。',
        },
        {
          label: '中间宽格',
          trial: { layout: 'wide-middle' },
          rect: [862, 14, 1694, 1289],
          note: '把改变局势的消息放在独立的一排，读者换排再看对方的反应。适合需要先听清一句话的场面。',
        },
        {
          label: '结尾宽格',
          trial: { layout: 'wide-last' },
          rect: [1710, 14, 2542, 1289],
          note: '在结尾拉远，让人物之间空出的地方显现出来。若收尾靠嘴角的一点变化，近景会更清楚。',
        },
      ],
    },
    file: 'v5-wide-panel-placement.webp',
    caption:
      '用同一组镜头分别强调开场、转折和收尾。看宽格前后各一格，观察在哪儿换排，最容易让人记住故事的重点。',
  },
  'dialogue-pauses': {
    compare: {
      width: 1708,
      height: 1303,
      question: '哪一句话需要停顿，停顿应该画谁？',
      variants: [
        {
          label: '四格版',
          trial: { layout: 'grid', steps: [1, 2, 5, 6] },
          rect: [14, 14, 846, 1289],
          note: '把连续的解释放在同一格，下一格立即给出回答。适合抢话、追问，或已经有过一次长停顿的对白。',
        },
        {
          label: '六格版',
          trial: { layout: 'grid' },
          rect: [862, 14, 1694, 1289],
          note: '让手上的动作接住没说完的话，再让听者完成一个动作才开口。适合双方都有迟疑、又不愿明说的场景。',
        },
      ],
    },
    file: 'v5-dialogue-pauses.webp',
    caption:
      '对照直接接话和插入动作的读法。先看动作属于谁，再试着盖住动作格，听一听迟疑、打断或脱口而出的语气有没有变化。',
  },
}
