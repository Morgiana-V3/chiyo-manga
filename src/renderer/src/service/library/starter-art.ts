/** 从起步示例中挑选画幅并组合为预览条，保留图片来源和裁切范围。 */
import { techniqueArt } from '@/shared/library/technique-art'
import { techniqueById } from '@/shared/library/storyboard-techniques'
import { stylePreset } from '@/shared/library/technique-reference'

// 坐标取自示例原图或对应步骤图。宽图放入方框时围绕焦点裁去两侧。
type Crop = readonly [x: number, y: number, width: number, height: number, step?: number]
export type Frame = {
  /** 示例所属技法标识。 */
  id: string
  /** 按原图像素表示的左、上、宽和高，可附带从一开始的步骤号。 */
  crop: Crop
}
export type Starter = Frame & {
  /** 开场示例显示的标题。 */
  title: string
}

/**
 * 根据案例和裁图步骤选择示例原图或分步图。
 * @example frameFile({ id, crop })
 */
export const frameFile = ({ id, crop }: Frame) => {
  const step = crop[4]
  const art = techniqueArt[id]
  return step ? art.steps![step - 1] : art.file
}

const shot = (id: string, title: string, ...crop: Crop): Starter => {
  return { id, title, crop }
}

// 首张卡片需要横向的长裁片。
const wide = [
  shot('turn-back', '让折返的方向看得清', 938, 571, 644, 348),
  shot('script-choice', '让选择的动因提前出现', 936, 91, 463, 388),
  shot('action-outcome', '画出动作成败的证据', 940, 422, 821, 453),
  shot('monologue-caption', '安排第一人称独白', 72, 74, 691, 380),
  shot('burst-balloon', '突出一句喊话', 43, 241, 756, 465),
  shot('butted-balloon', '给窄格对白腾位置', 37, 324, 754, 523),
  shot('ellipsis-balloon', '留住一次无言的回应', 57, 599, 717, 525),
  shot('partial-afterimage', '表现快速摇头', 64, 236, 715, 573),
  shot('suppletion-lines', '让速度线接管轮廓', 102, 301, 649, 492),
  shot('pallor-lines', '表现笑容突然僵住', 42, 605, 765, 504),
  shot('chibi-shift', '用小人反应收一个笑点', 26, 631, 766, 519),
  shot('emotional-floral-background', '把心情带进背景', 18, 622, 776, 509),
  shot('eyes-in-shadow', '藏起眼神只留下嘴角', 23, 612, 776, 540),
  shot('negative-panel', '用黑白反转做心理重音', 52, 611, 731, 541),
  shot('wide-panel-placement', '安排五格页的宽格', 900, 371, 755, 371),
  shot('dialogue-pauses', '用动作隔开问答', 905, 114, 743, 386),
  shot('four-beat', '构思四格分镜', 4, 8, 790, 251, 3),
  shot('horizontal-bands', '用横格串起一段旅程', 4, 0, 704, 245, 2),
  shot('vertical-drop', '拆解腾空与落地', 8, 1, 692, 272, 2),
  shot('double-spread', '构思跨页大场景', 10, 12, 1196, 498),
  shot('ensemble-reestablish', '交代人物换位', 3, 3, 766, 371, 2),
  shot('establish-space', '设计开场远景', 0, 236, 781, 264),
  shot('same-place-time', '画出时间的流逝', 48, 490, 733, 265),
  shot('splash-page', '设计整页大场面', 14, 235, 805, 371),
  shot('cooperative-blocking', '安排多人同框', 30, 89, 1150, 553),
  shot('manscape', '设计人群中的主角', 44, 140, 1128, 538),
  shot('parallel-strands-merge', '让两条故事线相遇', 57, 834, 710, 265),
  shot('action-match', '用动作衔接镜头', 80, 0, 752, 448),
  shot('screen-direction', '保持运动方向', 106, 23, 700, 405),
  shot('axis-change', '让越轴自然过渡', 5, 3, 720, 265, 3),
  shot('motion-phases', '拆解关键动作', 0, 390, 832, 369),
  shot('time-ellipsis', '用跳切省略时间', 72, 70, 684, 504),
  shot('lyrical-montage', '串起一组意象', 43, 799, 746, 354),
  shot('sound-bridge', '让声音带出下一幕', 45, 440, 748, 303),
  shot('serpentine', '规划蛇形读序', 31, 445, 1154, 355),
  shot('metonymic-framing', '用局部暗示全貌', 44, 902, 744, 271),
  shot('parallel-diagonal-play', '让动作穿过斜格', 0, 350, 832, 370),
  shot('contrast-montage', '用对比切换情绪', 42, 626, 746, 409),
  shot('divisional-panels', '让全景贯穿多格', 0, 250, 1067, 580),
  shot('one-point-perspective', '用透视引导视线', 95, 198, 642, 635),
  shot('silent-beat', '留一格安静', 75, 63, 680, 234),
]

// 人物、反应和视线方向。
const portraits = [
  shot('character-knowledge', '检查人物什么时候知道', 1238, 1062, 489, 309),
  shot('script-misread', '让读者看懂一次误会', 1165, 796, 465, 450),
  shot('script-contrast', '用画面揭穿一句话', 1192, 463, 367, 349),
  shot('joined-balloons', '一口气说完两层意思', 352, 22, 448, 597),
  shot('interrupting-balloons', '打断一句话', 50, 349, 726, 493),
  shot('shared-balloon', '画出两人异口同声', 52, 32, 735, 692),
  shot('thought-balloon', '标出心里话', 312, 83, 474, 581),
  shot('wavy-balloon', '表现发颤的声音', 192, 39, 634, 579),
  shot('pictorial-balloon', '让气泡里出现物件', 282, 48, 508, 618),
  shot('parallel-hatching', '用排线区分明暗', 94, 152, 657, 692),
  shot('cross-hatching', '给背光面加深一层', 88, 174, 658, 717),
  shot('contour-hatching', '用线条塑造弧面', 86, 237, 684, 695),
  shot('glossy-black-hair', '保留黑发的光泽', 117, 66, 554, 750),
  shot('lost-edge', '把轮廓藏在黑暗里', 126, 231, 596, 683),
  shot('white-keyline', '分开相邻的黑色', 116, 255, 602, 655),
  shot('blind-shadows', '用窗影给画面加一层空间', 118, 45, 559, 601),
  shot('dialogue-angles', '变换同页的人物机位', 847, 1050, 723, 627),
  shot('eyeline-match', '衔接前后镜头', 10, 70, 807, 535),
  shot('emphasis', '让主格更突出', 9, 5, 432, 240, 2),
  shot('spanning-panel', '用长格贯穿两排', 0, 66, 333, 330, 3),
  shot('open-border', '用留白承接独白', 280, 241, 421, 353),
  shot('edge-bleed', '构思满版出血', 95, 38, 680, 589),
  shot('break-frame', '让人物跳出画框', 241, 239, 351, 299),
  shot('staggered-rows', '错开上下排格缝', 0, 26, 434, 364, 3),
  shot('over-shoulder', '安排过肩对话', 29, 647, 774, 500),
  shot('clean-reverse', '画出对话的来回', 90, 29, 690, 516),
  shot('subjective-view', '切换到角色视角', 24, 10, 769, 256),
  shot('high-low-angle', '改变镜头高度', 74, 107, 685, 458),
  shot('foreground-framing', '用前景框住人物', 206, 192, 459, 489),
  shot('tempo-shift', '控制分格节奏', 211, 414, 621, 379),
  shot('environment-cutaway', '穿插环境空镜', 61, 404, 707, 345),
  shot('anticipation-reaction', '捕捉反应瞬间', 65, 765, 697, 395),
  shot('emotion-reversal', '设计表情反差', 241, 639, 525, 345),
  shot('crosscut', '交替两处场景', 36, 636, 360, 415),
  shot('subjective-montage', '画出内心活动', 264, 662, 536, 424),
  shot('visual-metaphor', '设计视觉隐喻', 42, 47, 745, 606),
  shot('offscreen-voice', '安排画外对白', 80, 158, 663, 658),
  shot('dutch-angle', '倾斜镜头制造不安', 171, 172, 544, 520),
  shot('three-way-dialogue', '安排三人对白', 5, 6, 576, 535, 2),
  shot('three-person-handoff', '衔接传递动作', 53, 450, 720, 348),
  shot('overlap-panels', '叠放两个画格', 12, 48, 453, 432, 2),
  shot('radio-balloon', '表现电波声音', 319, 693, 460, 422),
]

// 道具、特效、排字与图形点缀。
const accents = [
  shot('script-depth', '用远近交代物件去向', 939, 91, 352, 497),
  shot('identity-clue', '为特写保留辨认线索', 1105, 800, 489, 422),
  shot('uni-flash', '画出突然的领悟', 81, 513, 676, 664),
  shot('balloon-connectors', '让一句话喘口气', 269, 131, 534, 674),
  shot('traveled-path', '让读者看清刚走过的路径', 240, 364, 488, 535),
  shot('future-path', '预告下一次移动', 82, 123, 652, 909),
  shot('vibration-lines', '让静物颤动起来', 108, 121, 588, 859),
  shot('impact-star', '突出撞上的一瞬', 80, 378, 664, 689),
  shot('stippled-glow', '为暗夜留一盏灯', 124, 160, 575, 613),
  shot('rain-line-reversal', '让雨丝穿过明暗交界', 51, 70, 749, 716),
  shot('style-ga', '编写画风提示词', 562, 425, 251, 206),
  shot('inset-detail', '放大关键细节', 0, 62, 248, 191, 2),
  shot('diagonal-impact', '用斜格强化冲击', 284, 9, 548, 525),
  shot('distance-change', '从远景推到特写', 62, 903, 708, 298),
  shot('fixed-focus-shift', '用光线转移焦点', 47, 648, 740, 528),
  shot('identical-hold', '设计停顿镜头', 95, 57, 639, 293),
  shot('dramatic-irony', '让读者先发现秘密', 6, 403, 818, 307),
  shot('page-turn-hook', '埋下翻页悬念', 49, 835, 734, 348),
  shot('continuous-montage', '串联连续变化', 120, 846, 598, 286),
  shot('parallel-montage', '对照两条故事线', 430, 9, 389, 330),
  shot('recurring-motif', '设计重复意象', 43, 468, 752, 286),
  shot('graphic-match', '用相似形状转场', 87, 51, 663, 321),
  shot('balloon-flow', '引导气泡读序', 245, 151, 584, 520),
  shot('sound-graphic', '设计画面拟声字', 65, 486, 706, 552),
  shot('balloon-tangency', '调整气泡位置', 140, 466, 632, 431),
  shot('scroll-reveal', '为条漫留出悬念', 36, 24, 760, 277),
  shot('parallel-speed-lines', '给动作加速', 56, 123, 725, 600),
  shot('radial-focus-lines', '集中视线到道具', 75, 330, 683, 624),
  shot('silhouette-staging', '用剪影表现姿态', 116, 586, 716, 534),
  shot('deep-staging', '拉开前后景层次', 24, 405, 554, 302),
  shot('single-panel-sequence', '一格画出连续动作', 202, 365, 537, 542),
  shot('action-star', '用星格表现冲击', 56, 434, 717, 327),
  shot('whisper-balloon', '画出耳语声', 70, 337, 641, 536),
  shot('paired-reactions-grid', '并排展示动作与反应', 416, 839, 416, 364),
  shot('onomatopoeic-substitution', '用声音暗示动作', 61, 441, 710, 327),
  shot('poof-cloud', '画出突然的变化', 40, 451, 746, 305),
]

export const starterGroups = [wide, portraits, accents]

// 宽镜头的中心可能落在格缝或两人之间。
const listCrops: Record<string, Crop> = {
  'script-contrast': [1167, 463, 310, 349],
  'turn-back': [1045, 570, 489, 349],
  'action-outcome': [1043, 429, 525, 440],
  'script-choice': [956, 102, 445, 371],
  'splash-page': [103, 275, 630, 544],
  'four-beat': [399, 3, 369, 260, 3],
  'establish-space': [524, 68, 260, 322],
  'screen-direction': [471, 12, 352, 430],
  'axis-change': [28, 13, 337, 243, 3],
  serpentine: [677, 453, 466, 326],
  'same-place-time': [342, 460, 448, 317],
  'deep-staging': [4, 349, 316, 248],
  'fixed-focus-shift': [364, 726, 383, 434],
}

/**
 * 取得指定开场示例所用的参考画面。
 * @example listFrame(starter)
 */
export const listFrame = (starter: Starter): Frame => {
  return { id: starter.id, crop: listCrops[starter.id] ?? starter.crop }
}

const cut = (id: string, ...crop: Crop): Frame => {
  return { id, crop }
}
const byId = new Map(starterGroups.flat().map((entry) => [entry.id, entry]))
const frame = (id: string): Frame => {
  return byId.get(id)!
}

// 条幅的三段画面要连贯。斜边最多裁去两侧的 23%，细节位置与侧栏卡片分开取景。
export const canvasStrips: Frame[][] = [
  [frame('script-choice'), frame('turn-back'), frame('script-depth')],
  [frame('character-knowledge'), frame('identity-clue'), frame('script-misread')],
  [cut('thought-balloon', 315, 51, 492, 554), frame('ellipsis-balloon'), frame('chibi-shift')],
  [frame('vibration-lines'), frame('pallor-lines'), frame('partial-afterimage')],
  [cut('glossy-black-hair', 130, 72, 512, 463), frame('blind-shadows'), frame('eyes-in-shadow')],
  [frame('lost-edge'), frame('white-keyline'), frame('negative-panel')],
  [frame('traveled-path'), frame('suppletion-lines'), frame('impact-star')],
  [
    cut('action-match', 2, 74, 828, 547),
    frame('spanning-panel'),
    cut('action-match', 108, 789, 505, 419),
  ],
  [cut('splash-page', 0, 235, 832, 693), frame('eyeline-match'), frame('inset-detail')],
  [
    cut('vertical-drop', 146, 6, 478, 316, 1),
    frame('distance-change'),
    cut('vertical-drop', 117, 4, 402, 311, 2),
  ],
  [cut('horizontal-bands', 100, 8, 521, 344, 2), frame('open-border'), frame('sound-bridge')],
  [
    cut('staggered-rows', 0, 30, 435, 419, 2),
    frame('staggered-rows'),
    cut('staggered-rows', 1, 216, 227, 225, 4),
  ],
  [frame('edge-bleed'), frame('diagonal-impact'), cut('same-place-time', 356, 460, 433, 286)],
  [cut('double-spread', 0, 0, 1024, 529), frame('clean-reverse'), frame('continuous-montage')],
  [cut('four-beat', 36, 7, 358, 249, 3), frame('emphasis'), cut('emphasis', 1, 22, 265, 298, 1)],
  [frame('one-point-perspective'), frame('anticipation-reaction'), frame('radial-focus-lines')],
  [frame('high-low-angle'), frame('subjective-view'), cut('lyrical-montage', 134, 827, 555, 313)],
  [
    frame('parallel-speed-lines'),
    frame('ensemble-reestablish'),
    cut('motion-phases', 212, 451, 344, 285),
  ],
  [
    frame('cooperative-blocking'),
    frame('three-way-dialogue'),
    cut('paired-reactions-grid', 416, 824, 416, 300),
  ],
]

const pick = <T>(options: T[]) => {
  return options[Math.floor(Math.random() * options.length)]
}

/**
 * 避开指定条目并优先从最近未展示的条漫案例中抽取一项。
 * @example drawStrip(exclude, history)
 */
export const drawStrip = (exclude: Frame[], history: Frame[] = []) => {
  const used = new Set(exclude.map(({ id }) => id))
  const candidates = canvasStrips.filter((strip) => strip.every(({ id }) => !used.has(id)))
  const previous = new Set(history.map(({ id }) => id))
  const fresh = candidates.filter((strip) => strip.every(({ id }) => !previous.has(id)))
  return pick(fresh.length ? fresh : candidates)
}

/**
 * 从各组中抽取开场案例并跳过排除项。
 * @example drawStarters(exclude)
 */
export const drawStarters = (exclude: Frame[]) => {
  const used = new Set(exclude.map(({ id }) => id))
  return starterGroups.map((pool) => pick(pool.filter(({ id }) => !used.has(id))))
}

/**
 * 将案例标题和标识整理为可直接使用的提问。
 * @example starterQuestion({ id, title, crop })
 */
export const starterQuestion = ({ id, title }: Starter) => {
  if (id === 'style-ga') {
    return {
      technique: stylePreset.id,
      detail: '生成黑白漫画的正向与负向词',
      prompt: '请结合当前画布和黑白漫画基础画风，写一组适合 NovelAI V5 的正向与负向提示词。',
    }
  }
  const technique = techniqueById.get(id)!
  let prompt =
    '请参考「' +
    technique.name +
    '」的示例，结合当前画布，帮我' +
    title +
    '。给出一个具体的分镜方案，说明画面内容、构图和读者的视线走向。'
  if (id === 'four-beat') {
    prompt = '请参考四格漫画的起承转合，为当前画布构思一段四格分镜。每格写出景别、动作和节奏。'
  } else if (id === 'eyeline-match') {
    prompt =
      '请参考视线匹配的画法，为当前场景设计两个相连的镜头，说明人物看向哪里，以及下一格让读者看到什么。'
  }
  return { technique: id, detail: technique.use, prompt }
}
