/** 为叙事和声音技法提供分步场景、道具与字形落点。 */

const ink = '#383735'
const grey = '#98968e'
const wash = '#e5e3de'
const paper = '#fff'

const line = (d: string, stroke = ink, width = 1.45) => {
  return { d, stroke, width, fill: 'none' }
}
const shape = (d: string, fill = paper, width = 1.45) => {
  return { d, fill, width, stroke: ink }
}

// 每个图形独立使用局部坐标，让同一道具出现在远景、手中和回忆场景时保持轮廓一致。
const drawings = {
  tabletop: [line('M0 48h100M6 54h24m34-1h22', grey, 0.85)],
  mug: [
    shape('M-12-10h20l-1 16q-2 4-8 4h-4q-5-1-6-5z', wash),
    shape('M8-8q13-3 11 5Q18 3 8 4l1-3q6-1 7-5 0-3-7-1z'),
    line('M-10-8H7M-8 5l1 2', grey, 0.9),
  ],
  kettle: [
    shape('M-10-7q-3-16 7-17 10-1 12 15l-3 1q-2-14-8-13-7 0-5 13z', ink),
    shape('M-12-8q10-7 22 0l4 5 9-5 1 3-10 12Q11 14 5 15H-6q-9-1-9-9z', wash),
    shape('M-9-9q3-5 7-5v-3h3v3q5 1 7 5z'),
    line('M-11-1q-3 7 0 11M-7 12h9', grey, 0.9),
  ],
  pour: [line('M0 0q5 3 5 11m-3-8q3 5 2 9', grey, 1.6)],
  steam: [line('M-5 0q-4-4-1-8 3-3 1-7m7 12q4-3 2-6t1-6', grey, 1.4)],
  hand: [
    shape('M-24 2h10l6-3 7-2 9-2q3 1 0 3l-6 3 9-2q3 1 0 3L2 10l-12 2-14 2z'),
    shape('M-24 1h6l1 13-7 2z', ink),
    line('M1 5l6-2', grey, 0.85),
  ],
  attic: [
    line('M2 26 25 6h36l20 20M13 24V12m22 13V9h19v16H35m10-15v15M5 39h92', grey, 1.1),
    line('M70 8a4 4 0 1 0 8 0 4 4 0 1 0-8 0m4-7v2m5 1 2-1', grey, 0.9),
  ],
  cabin: [
    shape('M11 22a11 11 0 1 0 22 0 11 11 0 1 0-22 0z', wash),
    shape('M14 22a8 8 0 1 0 16 0 8 8 0 1 0-16 0z'),
    line('M15 24q4-3 8 0l6-1M3 41h91M56 13h27m-18 5h22', grey, 1),
  ],
  stationery: [shape('m-17-7 25-2 8 13-28 3z'), line('M-9-3 3-4m-10 6L8 0', grey, 1)],
  pen: [shape('m-12 6 3-6L8-17l3 3L-6 4z', ink), line('m-11 5 3-4 1 2', paper, 0.8)],
  envelope: [
    shape('M-16-9h32V10h-32z'),
    line('m-15-8 15 11L15-8m-30 17 10-9m20 9L5 0', ink, 1.1),
    shape('M8-7h5v5H8z', grey, 0.6),
  ],
  trainDoors: [
    shape('M-30 20v-39q0-3 4-3h52q4 0 4 3v39z', wash),
    shape('M-21 17v-34h42v34z', ink),
    line('M-32 22h64m-68 5h72', grey, 1.2),
  ],
  leftDoor: [shape('M0-16h14v34H0z'), shape('M3-13h8V-1H3z', grey, 0.9)],
  clock: [
    shape('M-9 0a9 9 0 1 0 18 0 9 9 0 1 0-18 0z'),
    line('M0-7v1m7 6H6M0 7V6m-7-6h1', grey, 1),
  ],
  minuteEarly: [line('M0-1l-3-4m3 5 5 2', ink, 1.6)],
  minuteLate: [line('M0-1v-5m0 6 5 2', ink, 1.6)],
  stairs: [
    line('M-3 59h17v-6h15v-6h15v-6h15v-6h15v-6h16v-6h13M0 42 91 7m-72 27v9m54-30v8', grey, 1.35),
  ],
  runner: [
    shape('M-1-22q-2-6 3-8 5-1 7 4l2 2-2 1q-1 3-4 2l-2-1z'),
    shape('M0-24q-2-5 3-7 5-1 6 3l-5-1-1 3z', ink),
    shape('M-3-20 4-21l4 8-7 6-10-3z', wash),
    shape('M-6-19q-7-4-9 6l4 3 6-3z', ink),
    line('M3-17l8 4 5-6m-17 5-7 6-6-2M0-8l11 1 3 8m-19-11-5 9-10 2', ink, 2),
  ],
  waiting: [
    shape('M-5-25q0-5 5-5 6 0 6 5l2 3-2 1q-2 4-6 2z'),
    shape('M-6-25q0-8 9-6l4 4-9-1-1 4z', ink),
    shape('M-5-18q4-3 8 0l3 12H-6z', wash),
    shape('M-7-18q-6-1-6 5l1 6 5-2z', ink),
    line('m-1-6-1 9h-4m9-9 2 9h4M2-15l6 7', ink, 1.6),
  ],
  departing: [
    shape('M0-17h32q5 0 6 7L40 4q0 5-7 5H0z', wash),
    shape('M3-13h10v9H3zm14 0h10v9H17z', grey, 0.9),
    line('M1 6h36M3 13h32m-30 5h35', grey, 1.1),
  ],
  bowl: [
    shape('M-22-6q1 16 17 20l1 3H5l1-3Q21 10 22-6z', wash),
    shape('M-22-6q3-6 22-6t22 6q-2 6-22 6t-22-6z'),
    line('M-15 3q6 7 15 8', grey, 1),
  ],
  fullBowl: [
    shape('M-18-6q-1-5 4-6 0-5 6-5 2-6 8-3 5-3 9 3 6-1 6 5 4 1 5 6-18 8-38 0z'),
    line('m-12-10 3-2m6-2 3 2m5-4 3 2m-8 4 4-1m7-1 3 1', grey, 1.1),
  ],
  crumbs: [line('m-6-6 2-1m4 2 2-1m4-1h2', ink, 1.5)],
  bench: [
    shape('M-26-14h51v5h-51zm-1 11h54v4h-54z', wash),
    line('M-21-14V9m41-23V9M-21 3l-2 11m42-11 3 11', ink, 1.6),
  ],
  crane: [
    shape('m-15-2 7 1-3-9L0-2 10-8 6 0l8-3-6 6-8 4-9-3z'),
    line('M-9 3 0-2l1 8m0-1 5-6', grey, 1),
  ],
  breeze: [line('M-20 1q10-7 23-4t22-2M-10 8Q5 3 14 5', grey, 1)],
  ripple: [line('M-20 0q8 6 20 5t21-5m-33 7q10 3 19 1', grey, 1.1)],
  personA: [
    shape(
      'M-16 18q1-8 9-12l3-3-2-5q-4-3-4-9 0-9 8-10 10-1 12 9l3 5-4 1q-1 6-6 6l-1 4 11 6 3 8z',
      wash,
    ),
    shape('M-10-5q-6-11 1-17 11-6 17 4l1 4-7-3q0 5-6 9l-2 5z', ink),
    line('M2-10l5-1M5-7h1m-3 7 3-1m-13 7q5 5 11 1', ink, 1),
  ],
  personB: [
    shape('M-16 18q0-9 11-14l2-5-3-4q-7-10-3-18 5-8 15-4 8 4 7 15l3 4-3 1q-1 5-6 7l1 4q8 3 12 14z'),
    shape('M-11 2q-5-9-3-20 1-11 12-12 12 0 15 11l-7-4 2 5-5-2q-1 11-12 14l2 8z', grey),
    line('M4-13h6M7-10h1m-1 8 2-1m-10 6 4 6 4-6', ink, 1),
  ],
  star: [shape('m0-7 2 5 6 .3-4.5 3.5 1.6 5.5L0 4l-5 3 1.7-5.3L-8-2l6-.1z', wash, 1.2)],
  kite: [
    shape('M0-13 10-1 0 13-10-1z'),
    line('M0-12v24m-9-13h18M0 13q1 7 7 8t4 9m-8-11 3 2-4 1', grey, 1),
  ],
  memory: [
    line(
      'M4 48q-6-5 0-10-5-4-1-9-2-5 4-8 0-7 8-6 3-8 11-5 8-5 13-1m25-3q5-5 11 0 8-4 12 3 6-1 8 5 6 4 2 10m-2 18q7 5 0 11-3 7-13 5',
      grey,
      1.1,
    ),
  ],
  burden: [
    shape('M-12-11q-2-14 13-16 10-2 16 8l-3 10-15 7z', grey),
    shape('M3-7q-2-6 2-9 6-3 10 1l3 3-2 2q0 4-5 4z'),
    shape('m-3-5 7-3 7 8-9 4-8-1z', wash),
    line('M4 4 7 10l7 4m-17-11-5 9-5 2M5-2l8 5 5-1', ink, 1.8),
  ],
  bentPlant: [
    line('M-11 17q-1-33 9-37 14-6 21 10', ink, 1.8),
    shape('M-9 4q-9-13-17-10 3 11 17 10z', wash),
    shape('M6-21q11-10 18-4-1 11-12 11z', wash),
    shape('M18-16q-10 11-4 15t8-1q2-4-4-14z'),
    line('M-24 19h21m-14 3h7', grey),
  ],
  starCup: [
    shape('M-14-11h21V6q-3 6-11 6t-10-6z', wash),
    line('M-12-9H5', grey, 0.9),
    shape('m-3-5 1.4 3.1 3.6.3L-.7.7l.9 3.4L-3 2.2l-3.1 1.9.9-3.4-2.7-2.3 3.6-.3z', ink, 0.5),
  ],
  handle: [shape('M0-6q12-3 11 5Q10 6 0 6V3q7 0 8-5 0-4-8-1z')],
  flower: [
    line('M0 14q2-9 1-16', ink, 1.3),
    shape('M1 7q-8-7-9-3 2 5 9 3z', grey, 0.8),
    shape('M0-4q-7 3-7-2 0-3 4-4-2-5 2-5 3-1 4 4 5-3 6 1 1 3-3 4 3 4-1 5-3 1-5-3z'),
    shape('M-1-7a2 2 0 1 0 4 0 2 2 0 1 0-4 0z', grey, 0.6),
  ],
  speech: [
    shape('M-15-11q-9 3-7 12t19 11l-2 6 8-6q16 0 19-8 3-12-8-15-16-4-29 0z'),
    line('M-12-3H10m-17 6H6', grey, 1.3),
  ],
  edgeSpeech: [
    shape('M-15-9q-8 3-7 11t17 9q17 2 21-3l17 7-11-11q2-10-6-13-15-5-31 0z'),
    line('M-12-2h21M-8 3H6', grey, 1.3),
  ],
  listen: [line('M0-4 1-9m3 7 5-5m-2 9 6-1', ink, 1.4)],
  door: [
    shape('M0 55V2h34v53h-4V6H4v49z', wash),
    shape('M4 7 16 12v36L4 53z', wash),
    line('M12 30h2', ink, 1.3),
  ],
  schoolWindow: [line('M4 4h41v27H4zM7 7h35v21H7zM25 6v23M7 18h35M3 34h44m10 15h38', grey, 1.1)],
  bell: [
    shape('M-3-18v-5h6v5q11 1 11 19 0 4 5 7h-38q6-3 6-8 0-16 10-18z', wash),
    shape('M-5 8q1 9 10 0z'),
    line('M-11 4h22M-9-1q-1-9 4-12M-22-6l-6-4m7 9-8-2m50-4 5-4m-4 8 7-1', ink, 1.2),
  ],
  ball: [
    shape('M-13 0a13 13 0 1 0 26 0 13 13 0 1 0-26 0z', wash),
    line('M-13 0h26M0-13v26m-9-22Q4 0-9 9M9-9Q-4 0 9 9', ink, 1.2),
  ],
}
type Drawing = keyof typeof drawings
type Part = { drawing: Drawing; transform: string }
const at = ({
  drawing,
  x = 0,
  y = 0,
  scale = 1,
  angle = 0,
  isFlipped = false,
}: {
  drawing: Drawing
  x?: number
  y?: number
  scale?: number
  angle?: number
  isFlipped?: boolean
}): Part => {
  return {
    drawing,
    transform: `translate(${x} ${y}) rotate(${angle}) scale(${isFlipped ? -scale : scale} ${scale})`,
  }
}
type Letter = {
  /** 示意图上显示的字符。 */
  text: string
  /** 字符在示意图坐标系中的横坐标。 */
  x: number
  /** 字符在示意图坐标系中的纵坐标。 */
  y: number
  /** 示意图坐标系中的字号。 */
  size: number
  /** 文字旋转角度，单位为度，默认不旋转。 */
  angle?: number
}
type Scene = {
  description: string
  parts: Part[]
  letters?: Letter[]
}
const timeScenes: Record<string, Scene[]> = {
  'continuous-montage': [
    {
      description: '空杯在桌上，水壶就在手边。',
      parts: [
        at({ drawing: 'tabletop' }),
        at({ drawing: 'kettle', x: 31, y: 33, scale: 0.9 }),
        at({ drawing: 'mug', x: 74, y: 40, scale: 0.77 }),
      ],
    },
    {
      description: '壶嘴靠近杯口，水流接上。',
      parts: [
        at({ drawing: 'tabletop' }),
        at({ drawing: 'kettle', x: 40, y: 21, scale: 0.94, angle: 32 }),
        at({ drawing: 'pour', x: 62, y: 28, scale: 0.96 }),
        at({ drawing: 'mug', x: 69, y: 44, scale: 0.91 }),
      ],
    },
    {
      description: '端起盛满热水的杯子。',
      parts: [
        at({ drawing: 'tabletop' }),
        at({ drawing: 'hand', x: 30, y: 46, scale: 1.2 }),
        at({ drawing: 'mug', x: 52, y: 40, scale: 1.24 }),
        at({ drawing: 'steam', x: 49, y: 24 }),
      ],
    },
  ],
  'parallel-montage': [
    {
      description: '屋顶下的人动笔写信。',
      parts: [
        at({ drawing: 'attic' }),
        at({ drawing: 'stationery', x: 44, y: 43, scale: 1.4 }),
        at({ drawing: 'pen', x: 56, y: 36 }),
      ],
    },
    {
      description: '船舱里，另一人也在写信。',
      parts: [
        at({ drawing: 'cabin' }),
        at({ drawing: 'stationery', x: 57, y: 45, scale: 1.4 }),
        at({ drawing: 'pen', x: 64, y: 36, scale: 1, angle: 19 }),
      ],
    },
    {
      description: '屋顶的日光下，写好的信装进信封。',
      parts: [
        at({ drawing: 'attic' }),
        at({ drawing: 'envelope', x: 46, y: 44, scale: 1.2 }),
        at({ drawing: 'pen', x: 82, y: 48, scale: 0.6, angle: 50 }),
      ],
    },
    {
      description: '舷窗前，另一封信也封好了。',
      parts: [
        at({ drawing: 'cabin' }),
        at({ drawing: 'envelope', x: 57, y: 45, scale: 1.2, angle: -8 }),
        at({ drawing: 'pen', x: 81, y: 38, scale: 0.6, angle: 20 }),
      ],
    },
  ],
  crosscut: [
    {
      description: '站台上车门开着，钟指向发车时刻。',
      parts: [
        at({ drawing: 'trainDoors', x: 50, y: 32 }),
        at({ drawing: 'leftDoor', x: 30, y: 32, scale: 0.64 }),
        at({ drawing: 'leftDoor', x: 70, y: 32, scale: 0.64, angle: 0, isFlipped: true }),
        at({ drawing: 'clock', x: 86, y: 12 }),
        at({ drawing: 'minuteEarly', x: 86, y: 12 }),
      ],
    },
    {
      description: '背包的人正奔上站台阶梯。',
      parts: [
        at({ drawing: 'stairs' }),
        at({ drawing: 'runner', x: 52, y: 39, scale: 0.97, angle: -9 }),
      ],
    },
    {
      description: '分针向前，车门只剩一道缝。',
      parts: [
        at({ drawing: 'trainDoors', x: 50, y: 32 }),
        at({ drawing: 'leftDoor', x: 30, y: 32, scale: 1.26 }),
        at({ drawing: 'leftDoor', x: 70, y: 32, scale: 1.26, angle: 0, isFlipped: true }),
        at({ drawing: 'clock', x: 86, y: 12 }),
        at({ drawing: 'minuteLate', x: 86, y: 12 }),
      ],
    },
    {
      description: '背包的人赶到轨旁，列车已驶出视野。',
      parts: [
        at({ drawing: 'departing', x: 66, y: 27, scale: 0.88 }),
        at({ drawing: 'waiting', x: 38, y: 53, scale: 1.12 }),
        at({ drawing: 'breeze', x: 73, y: 47, scale: 0.45 }),
      ],
    },
  ],
  'contrast-montage': [
    {
      description: '同一角度的碗，饭食堆过碗沿。',
      parts: [
        at({ drawing: 'tabletop' }),
        at({ drawing: 'bowl', x: 50, y: 33, scale: 1.38 }),
        at({ drawing: 'fullBowl', x: 50, y: 33, scale: 1.38 }),
      ],
    },
    {
      description: '在相同位置的碗，只剩几粒饭。',
      parts: [
        at({ drawing: 'tabletop' }),
        at({ drawing: 'bowl', x: 50, y: 33, scale: 1.38 }),
        at({ drawing: 'crumbs', x: 50, y: 33, scale: 1.38 }),
      ],
    },
  ],
  'lyrical-montage': [
    {
      description: '人离开了长椅，椅面还留着一只纸鹤。',
      parts: [
        at({ drawing: 'bench', x: 43, y: 37, scale: 1.16 }),
        at({ drawing: 'crane', x: 50, y: 29, scale: 0.66 }),
      ],
    },
    {
      description: '一阵风托起纸鹤。',
      parts: [
        at({ drawing: 'breeze', x: 23, y: 40, scale: 0.95, angle: -15 }),
        at({ drawing: 'crane', x: 58, y: 27, scale: 1.34, angle: -18 }),
        at({ drawing: 'breeze', x: 77, y: 21, scale: 0.45, angle: -10 }),
      ],
    },
    {
      description: '纸鹤最终落在水面的涟漪里。',
      parts: [
        at({ drawing: 'ripple', x: 48, y: 42, scale: 1.55 }),
        at({ drawing: 'ripple', x: 48, y: 42, scale: 0.9 }),
        at({ drawing: 'crane', x: 49, y: 35, scale: 1.1 }),
      ],
    },
  ],
  'subjective-montage': [
    {
      description: '人物望着掌中的星形挂件。',
      parts: [
        at({ drawing: 'personA', x: 24, y: 40, scale: 1.02, angle: 8 }),
        at({ drawing: 'hand', x: 60, y: 44, scale: 0.94 }),
        at({ drawing: 'star', x: 63, y: 39, scale: 0.78 }),
      ],
    },
    {
      description: '星形变成记忆中迎风的风筝图案。',
      parts: [
        at({ drawing: 'memory' }),
        at({ drawing: 'kite', x: 57, y: 26, scale: 1.42, angle: 14 }),
        at({ drawing: 'star', x: 57, y: 26, scale: 0.61, angle: 14 }),
        at({ drawing: 'breeze', x: 29, y: 37, scale: 0.55, angle: -20 }),
      ],
    },
    {
      description: '回到现实，人物把星形挂件收回胸前。',
      parts: [
        at({ drawing: 'personA', x: 47, y: 38, scale: 1.13, angle: 8 }),
        at({ drawing: 'hand', x: 47, y: 47, scale: 0.7, angle: -12 }),
        at({ drawing: 'star', x: 50, y: 40, scale: 0.56 }),
      ],
    },
  ],
  'visual-metaphor': [
    {
      description: '负着重物的人低头弯腰。',
      parts: [at({ drawing: 'burden', x: 51, y: 41, scale: 1.42, angle: 6 })],
    },
    {
      description: '相近的弧线上，一滴水压弯嫩芽。',
      parts: [at({ drawing: 'bentPlant', x: 51, y: 35, scale: 1.14 })],
    },
  ],
  'recurring-motif': [
    {
      description: '桌边是一只有星形标志的杯子。',
      parts: [
        at({ drawing: 'tabletop' }),
        at({ drawing: 'starCup', x: 52, y: 33, scale: 1.25 }),
        at({ drawing: 'handle', x: 61, y: 31, scale: 1.25 }),
      ],
    },
    {
      description: '同一个星形图案，断开的杯把掉在旁边。',
      parts: [
        at({ drawing: 'tabletop' }),
        at({ drawing: 'starCup', x: 52, y: 33, scale: 1.25 }),
        at({ drawing: 'handle', x: 76, y: 44, scale: 1.1, angle: 62 }),
      ],
    },
    {
      description: '断了把的星形杯里，重新插上了花。',
      parts: [
        at({ drawing: 'tabletop' }),
        at({ drawing: 'flower', x: 49, y: 18, scale: 1.02, angle: -12 }),
        at({ drawing: 'starCup', x: 52, y: 33, scale: 1.25 }),
      ],
    },
  ],
}
const soundScenes: Record<string, Scene[]> = {
  'balloon-flow': [
    {
      description: '第一只气泡的尾巴指向先开口的人，另一人侧身听。',
      parts: [
        at({ drawing: 'personA', x: 25, y: 47, scale: 0.68 }),
        at({ drawing: 'personB', x: 77, y: 46, scale: 0.62, angle: 0, isFlipped: true }),
        at({ drawing: 'speech', x: 25, y: 17, scale: 0.84 }),
      ],
    },
    {
      description: '同一位置的听者作答，气泡落到读向的下一侧。',
      parts: [
        at({ drawing: 'personA', x: 25, y: 47, scale: 0.66 }),
        at({ drawing: 'personB', x: 77, y: 46, scale: 0.69, angle: 0, isFlipped: true }),
        at({ drawing: 'speech', x: 73, y: 16, scale: 0.82, angle: 0, isFlipped: true }),
      ],
    },
  ],
  'offscreen-voice': [
    {
      description: '人听见门外的声音，气泡尾尖指向画格外。',
      parts: [
        at({ drawing: 'personA', x: 32, y: 41, scale: 1, angle: -8 }),
        at({ drawing: 'listen', x: 48, y: 25, scale: 0.8 }),
        at({ drawing: 'edgeSpeech', x: 73, y: 19, scale: 0.94 }),
      ],
    },
    {
      description: '换一个机位，门边的说话人终于入画。',
      parts: [
        at({ drawing: 'door', x: 52, y: 8, scale: 0.9 }),
        at({ drawing: 'personB', x: 65, y: 47, scale: 0.73, angle: 0, isFlipped: true }),
        at({ drawing: 'speech', x: 53, y: 16, scale: 0.72, angle: 0, isFlipped: true }),
      ],
    },
  ],
  'sound-bridge': [
    {
      description: '教室里的人先听见一声钟响。',
      parts: [
        at({ drawing: 'schoolWindow' }),
        at({ drawing: 'personA', x: 51, y: 45, scale: 0.86, angle: -7 }),
        at({ drawing: 'listen', x: 67, y: 35, scale: 0.6 }),
      ],
      letters: [{ text: '当…', x: 78, y: 24, size: 15, angle: -8 }],
    },
    {
      description: '同样的钟声延续到下一格，露出真正的声源。',
      parts: [at({ drawing: 'bell', x: 48, y: 35, scale: 1.15, angle: -12 })],
      letters: [{ text: '当…', x: 78, y: 24, size: 15, angle: -8 }],
    },
  ],
  'silent-beat': [
    {
      description: '人物把花藏在身旁，指尖停住。',
      parts: [
        at({ drawing: 'personA', x: 40, y: 38, scale: 0.98, angle: 6 }),
        at({ drawing: 'hand', x: 27, y: 47, scale: 0.63, angle: 17 }),
        at({ drawing: 'flower', x: 27, y: 42, scale: 0.69, angle: -24 }),
      ],
    },
    {
      description: '两只手伸向同一朵花，送花的选择落在动作上。',
      parts: [
        at({ drawing: 'hand', x: 25, y: 43, scale: 0.98, angle: -12 }),
        at({ drawing: 'hand', x: 80, y: 39, scale: 1, angle: 9, isFlipped: true }),
        at({ drawing: 'flower', x: 53, y: 32, scale: 1.12, angle: 16 }),
      ],
    },
    {
      description: '对方收下花，低头把花举到面前。',
      parts: [
        at({ drawing: 'personB', x: 60, y: 37, scale: 0.98, angle: -4, isFlipped: true }),
        at({ drawing: 'hand', x: 59, y: 49, scale: 0.69, angle: 7, isFlipped: true }),
        at({ drawing: 'flower', x: 43, y: 38, scale: 0.82, angle: -12 }),
      ],
    },
  ],
  'sound-graphic': [
    {
      description: '球碰到地面的接触点旁，拟声字沿反弹方向扬起。',
      parts: [
        at({ drawing: 'tabletop' }),
        at({ drawing: 'ball', x: 33, y: 34, scale: 1.02 }),
        at({ drawing: 'listen', x: 42, y: 47, scale: 0.87, angle: 45 }),
      ],
      letters: [{ text: '砰', x: 66, y: 31, size: 25, angle: -17 }],
    },
  ],
}
const narrativeScenes = { ...timeScenes, ...soundScenes }

/**
 * 按技法标识和从一开始的步骤号读取叙事示意场景，无对应步骤时返回 undefined。
 * @example sceneFor(id, step)
 */
const sceneFor = (id: string, step: number): Scene | undefined => {
  return Object.hasOwn(narrativeScenes, id) ? narrativeScenes[id][step - 1] : undefined
}

/**
 * 判断当前技法步骤是否有叙事示意图。
 * @example hasStoryboardNarrativeDiagram(id, step)
 */
const hasStoryboardNarrativeDiagram = (id: string, step: number): boolean => {
  return sceneFor(id, step) !== undefined
}

export { drawings, sceneFor, ink, paper, hasStoryboardNarrativeDiagram }
export type { Letter }
