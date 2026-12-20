/** 按技法和步骤组合镜头示例的矢量部件，保留跨格运动的阅读方向。 */

import { hasStoryboardNarrativeDiagram } from '@/renderer/src/view/library/StoryboardNarrativeDiagram'

type Line = {
  d: string
  fill?: string
  stroke?: string
  weight?: number
  dash?: string
}

const paper = '#fff'
const ink = '#383735'
const grey = '#a9a7a1'
const wash = '#e5e3de'

// 各图形独立设置原点，人物和家具以落地点为原点。
const drawings = {
  room: [
    {
      d: 'M1 47H99M6 47V8H27V47M9 46V11H24V46M20 29h2M47 11h25v18H47zM59 11v18M47 21h25',
      stroke: grey,
      weight: 0.9,
    },
    { d: 'M1 61l26-14m46 0 18 14M3 52h94', stroke: grey, weight: 0.6 },
  ],
  door: [{ d: 'M1 61V3h29v58M5 61V7h21v54M22 34h2M30 53h24', stroke: grey }],
  doorway: [
    { d: 'M2 60V3h21v57zM2 4l15 5v48L2 60z', fill: wash },
    { d: 'M13 32h2M24 60V5M84 3h14v58H84z', fill: wash },
  ],
  window: [
    { d: 'M1 48h97M16 34V5h38v29zM18 32V7h34v25zM35 7v25M18 19h34M12 35h45', stroke: grey },
    { d: 'M25 48 4 62m60-14 24 14', stroke: grey, weight: 0.75 },
  ],
  stool: [
    { d: 'M-7-12H7v3H-7z', fill: wash },
    { d: 'M-5-9-7 0m12-9 2 9', weight: 1.3 },
  ],
  plant: [
    { d: 'M-5-10H5L3 0h-6z', fill: wash },
    { d: 'M0-10q2-10 0-17m1 12q-9-1-9-8 7 1 9 8m0-5q7-9 12-7-2 7-12 7' },
  ],
  figure: [
    { d: 'M-3-34q-1-5 4-6 5-1 6 4l1 4-2 1q-1 4-4 3l-3-2z', fill: paper },
    { d: 'M-4-33q-3-7 3-9 6-1 8 5l-6-1-1 4-4 3z', fill: ink },
    { d: 'M0-28q-5 1-6 7l-1 9 4 1 2-7-1 8h8l-2-14-2-3z', fill: wash },
    { d: 'M-2-10-3-1h-3m9-9 4 10h3M4-23l3 7 6 1', weight: 1.7 },
  ],
  stride: [
    { d: 'M0-27q-1-7 4-8 6 0 6 5l1 3-3 1q-2 4-5 2z', fill: paper },
    { d: 'M-1-29q-2-6 4-8 5-1 8 5l-6-1-1 4z', fill: ink },
    { d: 'M0-24 6-23 3-13-4-9-9-13z', fill: wash },
    { d: 'M2-21l6 5 7-4m-16 1-8 6-6-3M-3-10l10 5 5 6M-5-11-9-2l-9 1', weight: 2.1 },
  ],
  faceA: [
    {
      d: 'M-17 24q1-10 10-14l2-4-2-5q-5-1-5-6l3-2q-2-10 8-12 11-2 13 9l4 7-4 1q0 7-7 7l-1 4 8 5q4 3 6 8',
      fill: paper,
    },
    { d: 'M-10-4q-5-13 4-17 12-5 17 7-7-1-12-5 0 6-4 8l-2 6-3 2z', fill: ink },
    { d: 'M3-8q4-2 7 0M7-6h1M8 1h3M-8 11q4 5 13 2m-20 10 3-5', weight: 1 },
  ],
  faceB: [
    {
      d: 'M-17 23q2-9 10-13l2-4-3-4q-5-2-5-8l4-3q0-11 10-12 9 0 11 10l3 6-4 1q0 8-6 8l-1 4 8 5q4 3 6 10',
      fill: paper,
    },
    { d: 'M-13 6q-5-14 0-23 7-10 18-4 6 3 6 9l-6-4 1 6-6-5q0 7-7 12l1 13z', fill: grey },
    { d: 'M3-8q4-1 6 0M7-6h1M7 2l3-1M-6 10l4 7 6-7', weight: 1 },
  ],
  shoulderA: [
    {
      d: 'M-21 27q1-14 16-20l2-4q-6-4-7-15-1-12 10-13 12 0 12 12 0 9-5 14l2 5q12 5 14 21z',
      fill: ink,
    },
    { d: 'M-7 9q8 7 17 1', stroke: grey, weight: 0.9 },
  ],
  shoulderB: [
    {
      d: 'M-21 27q1-12 14-20-6-3-6-15-1-15 12-17 14-1 15 15 1 10 4 17l-8 1q10 7 11 19z',
      fill: grey,
    },
    { d: 'M-8 9q7 5 12 0M-7-18q-4 9-1 20', weight: 1 },
  ],
  gaze: [
    { d: 'M0 0h23', stroke: grey, weight: 1, dash: '2.5 3' },
    { d: 'm20-3 4 3-4 3', stroke: grey, weight: 1 },
  ],
  key: [
    { d: 'M-10-3q-3 0-3 4t6 4q4 0 5-4l13-1V-3H8v2H5v-2H-2q-3-4-8 0z', fill: wash },
    { d: 'M-9 0a1.5 1.5 0 1 0 .1 0', weight: 0.9 },
  ],
  plate: [
    { d: 'M-7-11h9v23h-9z', fill: wash },
    { d: 'M-3 5v3', weight: 1.2 },
  ],
  lever: [{ d: 'M-3-2q1-2 3-2h18q3 2 0 4H1q-5 2-4-2z', fill: paper }],
  hand: [
    { d: 'm-19 3 7-1 5-4 5-2 4-1 9-1q3 1 0 3l-8 3 9-2q4 0 1 3l-10 5-10 2-11 1z', fill: paper },
    { d: 'm-17 3 1 7m15-9 5-1', weight: 0.9 },
  ],
  cup: [
    { d: 'M-6-8H6l-1 9H-4z', fill: paper },
    { d: 'M6-7q7-1 3 4l-4 1M-8 2H8', weight: 1 },
  ],
  ping: [{ d: 'M0-3-2-8m6 6L7-8m1 9 6-3', weight: 1.3 }],
  arc: [
    { d: 'M-7 4Q0-7 12-5', stroke: grey, dash: '2 2' },
    { d: 'm8-8 5 3-4 3', stroke: grey },
  ],
  glint: [{ d: 'M-4 0H4M0-4V4', weight: 1 }],
  upperFloor: [
    { d: 'M0 36 35 15l62 10M0 44 35 22l62 10M30 18v13m56-7v12M19 60l26-21 50 9', stroke: grey },
  ],
  railBelow: [{ d: 'M1 31 94 6M2 38 97 14M15 33v14m28-23v14m27-21v15M2 48l96-28', stroke: grey }],
  station: [
    { d: 'M1 8h92M12 9v44M3 54h88M60 53V34h33v19M68 34v19M83 34v19M13 12l12 7', stroke: grey },
  ],
  clock: [
    { d: 'M-11 0a11 11 0 1 0 22 0 11 11 0 1 0-22 0z', fill: paper, weight: 1.7 },
    { d: 'M0-8v8l4 3M-8 0h1m14 0h1M0 7v1' },
  ],
  wheel: [
    { d: 'M-11 0a11 11 0 1 0 22 0 11 11 0 1 0-22 0z', fill: wash, weight: 2 },
    { d: 'M0-8v16m-7-12 14 8M-7 4l14-8M-2 0a2 2 0 1 0 4 0 2 2 0 1 0-4 0z' },
  ],
  train: [
    { d: 'M0 9h98v22H75l-7 6H17l-7-6H0z', fill: paper },
    { d: 'M0 53H99m-84 4 8-4m19 4 8-4m18 4 8-4', stroke: grey },
  ],
  toaster: [
    { d: 'M-19-5q0-7 7-8h23q8 0 9 7l2 18h-44z', fill: wash },
    { d: 'M-10-10H11M18-6h6v3h-6M-17 13v3m32-3v3', weight: 1.5 },
  ],
  toast: [
    { d: 'M-8-6q-6-2-3-7 3-4 11-4t11 4q2 5-3 7v13H-8z', fill: paper },
    { d: 'M-5-7q6-3 11 0M-4-2h.5m7 2h.5', stroke: grey, weight: 1 },
  ],
  dash: [{ d: 'M-21-6-4-3m-21 6 23-2m-15 9 12-4', stroke: grey }],
  bounce: [{ d: 'M-23-17q9 18 23 19', stroke: grey, dash: '3 3' }],
  ball: [
    { d: 'M-8 0a8 8 0 1 0 16 0 8 8 0 1 0-16 0z', fill: paper },
    { d: 'M-6-4q7 1 9 10m-4-14q-2 6-6 10' },
  ],
  ledges: [
    { d: 'M0 10h30v5H0m70 13h30v5H70M5 54h90M11 57h72', stroke: grey },
    { d: 'M12 15v10m9-10v7m59 11v9m7-9v6', stroke: grey, weight: 0.8 },
  ],
  ladder: [{ d: 'M-10 0 2-45m5 45 7-45m-21 36H8m-12-12H9m-9-12h13', weight: 1.7 }],
  bulb: [
    { d: 'M-3-15H3v7H-3z', fill: wash },
    { d: 'M0-21v6m-2 7q0 3-3 5-4 8 5 9 8 0 6-7-1-2-4-7z', fill: paper },
    { d: 'M-2-1 0 2l3-4', weight: 0.8 },
  ],
  glow: [{ d: 'M-10 0h-6m8 6-4 4M0 9v6m8-10 5 4m-3-10h5', weight: 1.1 }],
  town: [
    {
      d: 'M-4 46q13-4 23-1 17-12 31-11l8-5 13 4q12-8 31-8M-3 52q35-10 56-10 26 0 50-12',
      stroke: grey,
    },
    { d: 'M20 39v-9h9v7m5-3V23h6v10m37-7v-9h6v6', stroke: grey, weight: 0.8 },
  ],
  signpost: [
    { d: 'M-8-22H4l6 4-6 4H-8z', fill: paper },
    { d: 'M-1-14V0m-2 0h6', weight: 1.3 },
  ],
  mountain: [
    { d: 'M-10 50 16 27l9 7L56 3l11 14 7-6 36 37', fill: wash },
    { d: 'm27 34 7 3L56 3l-6 22 7-4 6 6m3-10 7 7', stroke: grey, weight: 1 },
    { d: 'M-4 59q27-21 47-14 25 6 59-9', fill: paper },
  ],
  skyline: [
    { d: 'M-4 40V18H7v15h8V7h16v20h7V-3h16v29h8V11h14v18h8V4h20v62H-4z', fill: wash },
    {
      d: 'M-4 50h109M6 54h32m8 0h28M19 12v4m6-4v4m17-11v4m5-4v4m0 4v4m18-4h6m18-7v5m5-5v5',
      stroke: grey,
    },
  ],
  interruptedFrame: [
    { d: 'M73 19V5H5v50h68V40m5-20V5h15m-15 35v15h15', stroke: grey, weight: 1.25 },
  ],
  plane: [
    { d: 'M-15-4 17-7 4 8l-3-5-5 4 1-8z', fill: paper },
    { d: 'M-3-1 17-7 1 3m-5 4 5-4', weight: 0.9 },
  ],
  planeTrail: [{ d: 'M-30 3q6 8 14 3 6-4 4-6-3-2-4 1 0 4 12 0', stroke: grey, dash: '2.5 2.5' }],
  roundTable: [
    { d: 'M-17-3q0-4 17-4t17 4q0 4-17 4t-17-4z', fill: paper },
    { d: 'M-13 0l-2 12M13 0l2 12', stroke: grey, weight: 1.2 },
  ],
  overhead: [
    { d: 'M-13 0a13 8 0 1 0 26 0 13 8 0 1 0-26 0z', fill: wash },
    { d: 'm-29 0 4-4 4 4-4 4z', fill: ink },
    { d: 'm21 0 4-4 4 4-4 4z', fill: grey },
    { d: 'M-34 0h68M0-16q-26-3-35 13-7 20 31 20m-1-3 4 3-4 3', stroke: grey, dash: '2 2' },
    { d: 'M-2-19h8v5h-8zM-6-18l4 1v2l-4 2z', fill: ink },
  ],
  cat: [
    {
      d: 'M-10 1q-5-7-10-6-4 1 0 4 6 1 6 6 3 3 9 2l7-1 7 2 4-2-7-3q4-2 5-6l1-9-5 3-5-4-2 9q-6-2-10 2z',
      fill: wash,
    },
    { d: 'M4-5h1m5 1h1M-5 6l-2 4m9-4-1 3', weight: 0.9 },
  ],
  tickets: [
    { d: 'm-8-7 17 1-1 10-18-1 1-3 2-2-2-2z', fill: wash },
    { d: 'm-11-5 18-2 2 10L-8 6l1-3-2-2 1-2z', fill: paper },
    { d: 'm2-4 1 6m-11-2 6-1', stroke: grey, weight: 0.8 },
  ],
  shutter: [
    { d: 'M0 40V5h52v35z', fill: wash },
    { d: 'M3 12h46M3 17h46M3 22h46M3 27h46M3 32h46M19 35h15', stroke: grey },
  ],
  letter: [
    { d: 'M-13-7H13V8h-26z', fill: paper },
    { d: 'm-13-7 13 9 13-9m-26 15 8-7m18 7-8-7', stroke: grey },
  ],
  pen: [
    { d: 'm-11 5 17-17 3 3L-8 8l-5 2z', fill: wash },
    { d: 'm-10 4 3 3m12-17 2 2', weight: 0.8 },
  ],
  parcel: [
    { d: 'M-16-4 0 0l16-4v16L0 18l-16-5z', fill: wash },
    { d: 'M0 0v16m-7-22V1m16-5-8 4', stroke: grey },
  ],
  lid: [{ d: 'm-18-5 17-6 19 4v4L1 3l-19-5z', fill: paper }],
} satisfies Record<string, Line[]>

type Drawing = keyof typeof drawings
type Part = {
  shape: Drawing
  transform: string
  opacity?: number
}
const place = ({
  shape,
  x = 0,
  y = 0,
  scale = 1,
  isMirrored = false,
  angle = 0,
}: {
  shape: Drawing
  x?: number
  y?: number
  scale?: number
  isMirrored?: boolean
  angle?: number
}): Part => {
  return {
    shape,
    transform: `translate(${x} ${y}) rotate(${angle}) scale(${isMirrored ? -scale : scale} ${scale})`,
  }
}
const muted = (part: Part): Part => {
  return { ...part, opacity: 0.32 }
}

const scenes = {
  roomWide: [
    place({ shape: 'room' }),
    place({ shape: 'stool', x: 72, y: 51 }),
    place({ shape: 'figure', x: 27, y: 51, scale: 0.66 }),
    place({ shape: 'key', x: 72, y: 41, scale: 0.45 }),
  ],
  roomMedium: [
    place({ shape: 'door', x: 5, y: 0, scale: 1.14 }),
    place({ shape: 'figure', x: 41, y: 75, scale: 1.46 }),
    place({ shape: 'key', x: 64, y: 49, scale: 0.7 }),
  ],
  keyClose: [
    place({ shape: 'hand', x: 40, y: 38, scale: 1.6 }),
    place({ shape: 'key', x: 62, y: 30, scale: 1.75 }),
    place({ shape: 'glint', x: 74, y: 15 }),
  ],
  keyOnStool: [
    place({ shape: 'stool', x: 50, y: 80, scale: 3.1 }),
    place({ shape: 'key', x: 50, y: 35, scale: 1.9 }),
  ],
  overA: [
    place({ shape: 'faceB', x: 64, y: 32, scale: 1.05, isMirrored: true }),
    place({ shape: 'shoulderA', x: 13, y: 40, scale: 1.2 }),
  ],
  overB: [
    place({ shape: 'faceA', x: 35, y: 33, scale: 1.05 }),
    place({ shape: 'shoulderB', x: 86, y: 40, scale: 1.2, isMirrored: true }),
  ],
  singleA: [place({ shape: 'faceA', x: 37, y: 33, scale: 1.2 })],
  singleB: [place({ shape: 'faceB', x: 64, y: 33, scale: 1.2, isMirrored: true })],
  look: [
    place({ shape: 'faceA', x: 30, y: 34, scale: 1.1 }),
    place({ shape: 'gaze', x: 48, y: 26, scale: 1.1, isMirrored: false, angle: 8 }),
  ],
  seeKey: [
    place({ shape: 'stool', x: 55, y: 57, scale: 1.8 }),
    place({ shape: 'key', x: 55, y: 32 }),
    place({ shape: 'glint', x: 65, y: 24, scale: 0.65 }),
  ],
  reaction: [
    place({ shape: 'faceA', x: 54, y: 35, scale: 1.33 }),
    place({ shape: 'ping', x: 74, y: 19, scale: 1.2 }),
  ],
  occupied: [
    place({ shape: 'window' }),
    place({ shape: 'stool', x: 76, y: 53 }),
    place({ shape: 'cup', x: 77, y: 39, scale: 0.7 }),
    place({ shape: 'figure', x: 39, y: 50, scale: 0.78 }),
  ],
  empty: [
    place({ shape: 'window' }),
    place({ shape: 'stool', x: 76, y: 53 }),
    place({ shape: 'cup', x: 77, y: 39, scale: 0.7 }),
  ],
  focusPerson: [
    place({ shape: 'window' }),
    muted(place({ shape: 'stool', x: 76, y: 53 })),
    muted(place({ shape: 'cup', x: 77, y: 39, scale: 0.85 })),
    place({ shape: 'figure', x: 39, y: 50, scale: 0.85 }),
  ],
  focusCup: [
    place({ shape: 'window' }),
    place({ shape: 'stool', x: 76, y: 53 }),
    place({ shape: 'cup', x: 77, y: 39, scale: 0.85 }),
    muted(place({ shape: 'figure', x: 39, y: 50, scale: 0.85 })),
    place({ shape: 'glint', x: 84, y: 29, scale: 0.65 }),
  ],
  sprout: [
    place({ shape: 'window' }),
    place({ shape: 'plant', x: 32, y: 32, scale: 0.35 }),
    place({ shape: 'stool', x: 76, y: 53 }),
  ],
  growing: [
    place({ shape: 'window' }),
    place({ shape: 'plant', x: 32, y: 32, scale: 0.7 }),
    place({ shape: 'stool', x: 76, y: 53 }),
  ],
  grown: [
    place({ shape: 'window' }),
    place({ shape: 'plant', x: 32, y: 32, scale: 1 }),
    place({ shape: 'stool', x: 76, y: 53 }),
    place({ shape: 'cup', x: 77, y: 39, scale: 0.7 }),
  ],
  framed: [
    place({ shape: 'room' }),
    place({ shape: 'figure', x: 60, y: 54, scale: 0.9 }),
    place({ shape: 'doorway' }),
  ],
  highAngle: [
    place({ shape: 'upperFloor' }),
    place({ shape: 'figure', x: 58, y: 44, scale: 0.56, isMirrored: true }),
    place({ shape: 'shoulderA', x: 13, y: 62, scale: 1.15, isMirrored: false, angle: 10 }),
  ],
  lowAngle: [
    place({ shape: 'faceA', x: 65, y: 18, scale: 0.73, isMirrored: true }),
    place({ shape: 'railBelow' }),
    place({ shape: 'shoulderB', x: 19, y: 65, scale: 1.22 }),
  ],
  beforeTouch: [
    place({ shape: 'plate', x: 59, y: 32, scale: 1.7 }),
    place({ shape: 'lever', x: 59, y: 32, scale: 1.7 }),
    place({ shape: 'hand', x: 30, y: 40, scale: 1.15 }),
  ],
  onHandle: [
    place({ shape: 'plate', x: 47, y: 31, scale: 1.6 }),
    place({ shape: 'lever', x: 47, y: 31, scale: 1.6 }),
    place({ shape: 'hand', x: 61, y: 29, scale: 1.55, isMirrored: true }),
  ],
  turned: [
    place({ shape: 'plate', x: 47, y: 31, scale: 1.6 }),
    place({ shape: 'lever', x: 47, y: 31, scale: 1.6, isMirrored: false, angle: 22 }),
    place({ shape: 'hand', x: 68, y: 37, scale: 1.55, isMirrored: true, angle: 16 }),
    place({ shape: 'arc', x: 71, y: 17 }),
  ],
  creak: [
    place({ shape: 'plate', x: 45, y: 34, scale: 1.6 }),
    place({ shape: 'lever', x: 45, y: 34, scale: 1.6 }),
    place({ shape: 'ping', x: 76, y: 28 }),
  ],
  doorOpens: [
    place({ shape: 'doorway' }),
    place({ shape: 'figure', x: 61, y: 55, scale: 0.87, isMirrored: true }),
  ],
  runOut: [
    place({ shape: 'door', x: 2, y: 4, scale: 0.81 }),
    place({ shape: 'stride', x: 77, y: 51, scale: 0.91 }),
  ],
  runIn: [place({ shape: 'window' }), place({ shape: 'stride', x: 26, y: 52, scale: 0.91 })],
  poised: [
    place({ shape: 'stool', x: 65, y: 62, scale: 1.8 }),
    place({ shape: 'hand', x: 27, y: 33, scale: 1.2 }),
    place({ shape: 'cup', x: 65, y: 38, scale: 1.4 }),
  ],
  reaching: [
    place({ shape: 'stool', x: 65, y: 62, scale: 1.8 }),
    place({ shape: 'hand', x: 46, y: 34, scale: 1.2 }),
    place({ shape: 'cup', x: 65, y: 38, scale: 1.4 }),
    place({ shape: 'ping', x: 56, y: 28, scale: 0.65 }),
  ],
  after: [
    place({ shape: 'stool', x: 65, y: 62, scale: 1.8 }),
    place({ shape: 'hand', x: 51, y: 34, scale: 1.2 }),
    place({ shape: 'cup', x: 80, y: 44, scale: 1.25, isMirrored: false, angle: 55 }),
    place({ shape: 'arc', x: 82, y: 32, scale: 0.7, isMirrored: false, angle: 65 }),
  ],
  stationClock: [place({ shape: 'station' }), place({ shape: 'clock', x: 32, y: 36, scale: 1.12 })],
  trainWheel: [
    place({ shape: 'train' }),
    place({ shape: 'wheel', x: 32, y: 36, scale: 1.12 }),
    place({ shape: 'wheel', x: 78, y: 36, scale: 1.12 }),
  ],
  breadIn: [
    place({ shape: 'toast', x: 50, y: 32, scale: 0.88 }),
    place({ shape: 'toaster', x: 50, y: 42 }),
    place({ shape: 'hand', x: 78, y: 20, scale: 0.76, isMirrored: true }),
  ],
  leverDown: [
    place({ shape: 'toaster', x: 50, y: 42 }),
    place({ shape: 'hand', x: 82, y: 31, scale: 0.76, isMirrored: true }),
    place({ shape: 'ping', x: 73, y: 38, scale: 0.7 }),
  ],
  breadFlies: [
    place({ shape: 'toaster', x: 49, y: 48, scale: 0.9 }),
    place({ shape: 'dash', x: 53, y: 24, scale: 0.75, isMirrored: false, angle: -77 }),
    place({ shape: 'toast', x: 57, y: 14, scale: 0.8, isMirrored: false, angle: 12 }),
  ],
  breadLands: [
    place({ shape: 'faceA', x: 48, y: 41, scale: 0.95 }),
    place({ shape: 'toast', x: 45, y: 17, scale: 0.83, isMirrored: false, angle: 83 }),
    place({ shape: 'ping', x: 64, y: 23, scale: 0.75 }),
  ],
  kickBall: [
    place({ shape: 'stride', x: 46, y: 50, scale: 1.1 }),
    place({ shape: 'dash', x: 54, y: 46, scale: 0.65 }),
    place({ shape: 'ball', x: 69, y: 43, scale: 0.95 }),
  ],
  stopBall: [
    place({ shape: 'dash', x: 48, y: 29, scale: 1.15 }),
    place({ shape: 'hand', x: 79, y: 34, scale: 1.2, isMirrored: true }),
    place({ shape: 'ball', x: 57, y: 31, scale: 1.12 }),
    place({ shape: 'ping', x: 67, y: 20, scale: 0.7 }),
  ],
  keySlip: [
    place({ shape: 'ledges' }),
    place({ shape: 'hand', x: 20, y: 8, scale: 0.67 }),
    place({ shape: 'key', x: 37, y: 12, scale: 0.64, isMirrored: false, angle: 14 }),
  ],
  keyFalls: [
    place({ shape: 'ledges' }),
    place({ shape: 'dash', x: 47, y: 26, scale: 0.62, isMirrored: false, angle: 66 }),
    place({ shape: 'key', x: 49, y: 35, scale: 0.69, isMirrored: false, angle: 78 }),
  ],
  keyLands: [
    place({ shape: 'ledges' }),
    place({ shape: 'key', x: 58, y: 51, scale: 0.72 }),
    place({ shape: 'ping', x: 71, y: 51, scale: 0.7 }),
  ],
  ladderWide: [
    place({ shape: 'window' }),
    place({ shape: 'ladder', x: 45, y: 57, scale: 1.04 }),
    place({ shape: 'figure', x: 49, y: 37, scale: 0.55 }),
    place({ shape: 'bulb', x: 57, y: 11, scale: 0.72 }),
  ],
  darkBulb: [
    place({ shape: 'bulb', x: 54, y: 25, scale: 1.2 }),
    place({ shape: 'hand', x: 40, y: 39, scale: 0.9 }),
  ],
  brightBulb: [
    place({ shape: 'bulb', x: 54, y: 25, scale: 1.2 }),
    place({ shape: 'glow', x: 54, y: 27, scale: 1.25 }),
    place({ shape: 'hand', x: 35, y: 46, scale: 0.75 }),
  ],
  journeyStart: [
    place({ shape: 'town' }),
    place({ shape: 'signpost', x: 23, y: 48, scale: 0.97 }),
    place({ shape: 'figure', x: 41, y: 49, scale: 0.58 }),
  ],
  journeyRoad: [
    place({ shape: 'town', x: -13, y: 1, scale: 1.16 }),
    place({ shape: 'stride', x: 49, y: 48, scale: 0.66 }),
    place({ shape: 'plant', x: 76, y: 38, scale: 0.53 }),
  ],
  journeyEnd: [
    place({ shape: 'station' }),
    place({ shape: 'clock', x: 29, y: 23, scale: 0.67 }),
    place({ shape: 'figure', x: 67, y: 53, scale: 0.69 }),
  ],
  openPortrait: [
    place({ shape: 'hand', x: 39, y: 38, scale: 1.5 }),
    place({ shape: 'key', x: 55, y: 34, scale: 1.45 }),
    place({ shape: 'glint', x: 71, y: 25, scale: 0.75 }),
  ],
  cityToEdge: [
    place({ shape: 'skyline' }),
    place({ shape: 'stride', x: 42, y: 58, scale: 0.93 }),
    place({ shape: 'dash', x: 24, y: 47, scale: 1.23, isMirrored: false, angle: -8 }),
  ],
  mountainSplash: [
    place({ shape: 'mountain' }),
    place({ shape: 'figure', x: 53, y: 51, scale: 0.29 }),
  ],
  breakLaunch: [
    place({ shape: 'interruptedFrame' }),
    place({ shape: 'hand', x: 46, y: 35, scale: 1.1 }),
    place({ shape: 'plane', x: 76, y: 31, scale: 0.98 }),
  ],
  breakArrival: [
    place({ shape: 'plane', x: 18, y: 30, scale: 0.85 }),
    place({ shape: 'planeTrail', x: 4, y: 33, scale: 0.7 }),
    place({ shape: 'faceB', x: 75, y: 37, scale: 0.87, isMirrored: true }),
  ],
  foldingPlane: [
    place({ shape: 'hand', x: 33, y: 40, scale: 1.06 }),
    place({ shape: 'plane', x: 53, y: 34, scale: 0.85 }),
    place({ shape: 'hand', x: 72, y: 31, scale: 0.71, isMirrored: true }),
  ],
  planeAway: [
    place({ shape: 'hand', x: 31, y: 42, scale: 1.03 }),
    place({ shape: 'dash', x: 56, y: 32, scale: 0.75, isMirrored: false, angle: -14 }),
    place({ shape: 'plane', x: 74, y: 21, scale: 0.82 }),
  ],
  planeTurns: [
    place({ shape: 'window' }),
    place({ shape: 'planeTrail', x: 58, y: 24, scale: 1 }),
    place({ shape: 'plane', x: 70, y: 20, scale: 0.62 }),
  ],
  planeCaught: [
    place({ shape: 'faceB', x: 72, y: 33, scale: 0.8, isMirrored: true }),
    place({ shape: 'hand', x: 50, y: 42, scale: 0.87, isMirrored: true }),
    place({ shape: 'plane', x: 39, y: 36, scale: 0.66 }),
  ],
  axisNear: [
    place({ shape: 'bulb', x: 21, y: 12, scale: 0.62 }),
    place({ shape: 'faceA', x: 24, y: 34, scale: 0.68 }),
    place({ shape: 'faceB', x: 75, y: 34, scale: 0.68, isMirrored: true }),
    place({ shape: 'roundTable', x: 49, y: 47, scale: 0.85 }),
  ],
  axisCross: [place({ shape: 'overhead', x: 52, y: 31, scale: 1.14 })],
  axisFar: [
    place({ shape: 'bulb', x: 79, y: 12, scale: 0.62 }),
    place({ shape: 'faceB', x: 24, y: 34, scale: 0.68 }),
    place({ shape: 'faceA', x: 75, y: 34, scale: 0.68, isMirrored: true }),
    place({ shape: 'roundTable', x: 49, y: 47, scale: 0.85 }),
  ],
  ballFirst: [
    place({ shape: 'room' }),
    place({ shape: 'bounce', x: 40, y: 45, scale: 0.83 }),
    place({ shape: 'ball', x: 41, y: 44, scale: 0.8 }),
  ],
  ballSecond: [
    place({ shape: 'room' }),
    place({ shape: 'bounce', x: 62, y: 45, scale: 0.83 }),
    place({ shape: 'ball', x: 63, y: 44, scale: 0.8 }),
  ],
  catPounces: [
    place({ shape: 'dash', x: 29, y: 28, scale: 0.9, isMirrored: false, angle: 20 }),
    place({ shape: 'cat', x: 55, y: 35, scale: 1.5, isMirrored: false, angle: 20 }),
    place({ shape: 'ball', x: 70, y: 50, scale: 1.02 }),
    place({ shape: 'ping', x: 80, y: 36, scale: 0.65 }),
  ],
  ticketsReady: [
    place({ shape: 'faceA', x: 38, y: 33, scale: 0.96 }),
    place({ shape: 'hand', x: 61, y: 46, scale: 0.8 }),
    place({ shape: 'tickets', x: 71, y: 39, scale: 0.85 }),
    place({ shape: 'glint', x: 80, y: 29, scale: 0.6 }),
  ],
  soldOut: [
    place({ shape: 'shutter', x: 42, y: 4, scale: 0.98 }),
    place({ shape: 'figure', x: 24, y: 56, scale: 0.79, isMirrored: false, angle: -9 }),
    place({ shape: 'tickets', x: 35, y: 47, scale: 0.47, isMirrored: false, angle: 63 }),
  ],
  beginLetters: [
    place({ shape: 'letter', x: 52, y: 39, scale: 1.55 }),
    place({ shape: 'pen', x: 75, y: 21, scale: 1.1 }),
    place({ shape: 'hand', x: 87, y: 17, scale: 0.72, isMirrored: true }),
  ],
  finishedLetters: [
    place({ shape: 'letter', x: 46, y: 48, scale: 1.1 }),
    place({ shape: 'letter', x: 48, y: 42, scale: 1.1, isMirrored: false, angle: -5 }),
    place({ shape: 'letter', x: 45, y: 37, scale: 1.1, isMirrored: false, angle: 3 }),
    place({ shape: 'letter', x: 48, y: 30, scale: 1.13 }),
    place({ shape: 'pen', x: 79, y: 49, scale: 0.65, isMirrored: false, angle: 46 }),
  ],
  unaware: [
    place({ shape: 'room' }),
    place({ shape: 'stool', x: 78, y: 52, scale: 0.86 }),
    place({ shape: 'cup', x: 78, y: 40, scale: 0.64 }),
    place({ shape: 'figure', x: 56, y: 52, scale: 0.79 }),
  ],
  hidingCat: [
    place({ shape: 'room' }),
    place({ shape: 'cat', x: 25, y: 46, scale: 0.88 }),
    place({ shape: 'parcel', x: 40, y: 39, scale: 0.72 }),
    place({ shape: 'lid', x: 40, y: 40, scale: 0.72 }),
  ],
  creepingCat: [
    place({ shape: 'room' }),
    place({ shape: 'cat', x: 40, y: 47, scale: 0.76 }),
    place({ shape: 'figure', x: 65, y: 52, scale: 0.79 }),
    place({ shape: 'cup', x: 77, y: 37, scale: 0.71 }),
  ],
  parcelStirs: [
    place({ shape: 'parcel', x: 48, y: 33, scale: 1.35 }),
    place({ shape: 'lid', x: 48, y: 34, scale: 1.35 }),
    place({ shape: 'ping', x: 75, y: 31, scale: 0.92 }),
  ],
  lidRaised: [
    place({ shape: 'parcel', x: 48, y: 35, scale: 1.4 }),
    place({ shape: 'lid', x: 47, y: 32, scale: 1.42, isMirrored: false, angle: -8 }),
    place({ shape: 'hand', x: 71, y: 23, scale: 0.81, isMirrored: true }),
  ],
}

type Scene = keyof typeof scenes
const techniqueScenes: Record<string, Scene[]> = {
  emphasis: ['beforeTouch', 'onHandle', 'doorOpens'],
  'four-beat': ['breadIn', 'leverDown', 'breadFlies', 'breadLands'],
  'diagonal-impact': ['kickBall', 'stopBall'],
  'vertical-drop': ['keySlip', 'keyFalls', 'keyLands'],
  'spanning-panel': ['ladderWide', 'darkBulb', 'brightBulb'],
  'horizontal-bands': ['journeyStart', 'journeyRoad', 'journeyEnd'],
  'open-border': ['openPortrait'],
  'edge-bleed': ['cityToEdge'],
  'splash-page': ['mountainSplash'],
  'break-frame': ['breakLaunch', 'breakArrival'],
  'staggered-rows': ['foldingPlane', 'planeAway', 'planeTurns', 'planeCaught'],
  'establish-space': ['roomWide', 'roomMedium'],
  'distance-change': ['roomWide', 'roomMedium', 'keyClose'],
  'over-shoulder': ['overA', 'overB'],
  'clean-reverse': ['singleA', 'singleB'],
  'subjective-view': ['look', 'seeKey', 'reaction'],
  'high-low-angle': ['highAngle', 'lowAngle'],
  'fixed-focus-shift': ['focusPerson', 'focusCup'],
  'foreground-framing': ['framed'],
  'eyeline-match': ['look', 'seeKey'],
  'axis-change': ['axisNear', 'axisCross', 'axisFar'],
  'action-match': ['onHandle', 'turned'],
  'screen-direction': ['runOut', 'runIn'],
  'motion-phases': ['poised', 'reaching', 'after'],
  'environment-cutaway': ['occupied', 'empty'],
  'tempo-shift': ['ballFirst', 'ballSecond', 'catPounces'],
  'anticipation-reaction': ['creak', 'doorOpens', 'reaction'],
  'emotion-reversal': ['ticketsReady', 'soldOut'],
  'identical-hold': ['singleB', 'singleB'],
  'time-ellipsis': ['beginLetters', 'finishedLetters'],
  'dramatic-irony': ['unaware', 'hidingCat', 'creepingCat'],
  'page-turn-hook': ['parcelStirs', 'lidRaised'],
  'same-place-time': ['sprout', 'growing', 'grown'],
  'inset-detail': ['roomWide', 'keyOnStool'],
  'graphic-match': ['stationClock', 'trainWheel'],
}

// 这些示例的动作需要沿着读向跨越格缝，延续到下一格。
const followingPageFlow = new Set([
  'break-frame',
  'diagonal-impact',
  'staggered-rows',
  'horizontal-bands',
])

const storyboardShotScene = (techniqueId: string, step: number): Scene | undefined => {
  return Object.hasOwn(techniqueScenes, techniqueId)
    ? techniqueScenes[techniqueId][step - 1]
    : undefined
}

/**
 * 判断当前技法步骤是否有可绘制的镜头示意图。
 * @example hasStoryboardShotDiagram(techniqueId, step)
 */
const hasStoryboardShotDiagram = (techniqueId: string, step: number): boolean => {
  return (
    storyboardShotScene(techniqueId, step) !== undefined ||
    hasStoryboardNarrativeDiagram(techniqueId, step)
  )
}

/**
 * 读取指定步骤的镜头示意元素，未配置时返回 undefined。
 * @example getShotParts(techniqueId, step)
 */
const getShotParts = (techniqueId: string, step: number) => {
  const scene = storyboardShotScene(techniqueId, step)
  return scene ? scenes[scene] : undefined
}

/**
 * 根据示意图形生成所需的线条数据。
 * @example getShotLines(shape)
 */
const getShotLines = (shape: Drawing): Line[] => drawings[shape]
export { getShotParts, getShotLines, ink, followingPageFlow, hasStoryboardShotDiagram }
