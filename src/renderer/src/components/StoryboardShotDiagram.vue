<script lang="ts">
import StoryboardNarrativeDiagram, {
  hasStoryboardNarrativeDiagram,
} from './StoryboardNarrativeDiagram.vue'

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

// Each drawing has a local origin. The figure and furniture origins lie on the floor.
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
interface Part {
  shape: Drawing
  transform: string
  opacity?: number
}
function place(shape: Drawing, x = 0, y = 0, scale = 1, mirror = false, angle = 0): Part {
  return {
    shape,
    transform: `translate(${x} ${y}) rotate(${angle}) scale(${mirror ? -scale : scale} ${scale})`,
  }
}
function muted(part: Part): Part {
  return { ...part, opacity: 0.32 }
}

const scenes = {
  roomWide: [
    place('room'),
    place('stool', 72, 51),
    place('figure', 27, 51, 0.66),
    place('key', 72, 41, 0.45),
  ],
  roomMedium: [place('door', 5, 0, 1.14), place('figure', 41, 75, 1.46), place('key', 64, 49, 0.7)],
  keyClose: [place('hand', 40, 38, 1.6), place('key', 62, 30, 1.75), place('glint', 74, 15)],
  keyOnStool: [place('stool', 50, 80, 3.1), place('key', 50, 35, 1.9)],
  overA: [place('faceB', 64, 32, 1.05, true), place('shoulderA', 13, 40, 1.2)],
  overB: [place('faceA', 35, 33, 1.05), place('shoulderB', 86, 40, 1.2, true)],
  singleA: [place('faceA', 37, 33, 1.2)],
  singleB: [place('faceB', 64, 33, 1.2, true)],
  look: [place('faceA', 30, 34, 1.1), place('gaze', 48, 26, 1.1, false, 8)],
  seeKey: [place('stool', 55, 57, 1.8), place('key', 55, 32), place('glint', 65, 24, 0.65)],
  reaction: [place('faceA', 54, 35, 1.33), place('ping', 74, 19, 1.2)],
  occupied: [
    place('window'),
    place('stool', 76, 53),
    place('cup', 77, 39, 0.7),
    place('figure', 39, 50, 0.78),
  ],
  empty: [place('window'), place('stool', 76, 53), place('cup', 77, 39, 0.7)],
  focusPerson: [
    place('window'),
    muted(place('stool', 76, 53)),
    muted(place('cup', 77, 39, 0.85)),
    place('figure', 39, 50, 0.85),
  ],
  focusCup: [
    place('window'),
    place('stool', 76, 53),
    place('cup', 77, 39, 0.85),
    muted(place('figure', 39, 50, 0.85)),
    place('glint', 84, 29, 0.65),
  ],
  sprout: [place('window'), place('plant', 32, 32, 0.35), place('stool', 76, 53)],
  growing: [place('window'), place('plant', 32, 32, 0.7), place('stool', 76, 53)],
  grown: [
    place('window'),
    place('plant', 32, 32, 1),
    place('stool', 76, 53),
    place('cup', 77, 39, 0.7),
  ],
  framed: [place('room'), place('figure', 60, 54, 0.9), place('doorway')],
  highAngle: [
    place('upperFloor'),
    place('figure', 58, 44, 0.56, true),
    place('shoulderA', 13, 62, 1.15, false, 10),
  ],
  lowAngle: [
    place('faceA', 65, 18, 0.73, true),
    place('railBelow'),
    place('shoulderB', 19, 65, 1.22),
  ],
  beforeTouch: [
    place('plate', 59, 32, 1.7),
    place('lever', 59, 32, 1.7),
    place('hand', 30, 40, 1.15),
  ],
  onHandle: [
    place('plate', 47, 31, 1.6),
    place('lever', 47, 31, 1.6),
    place('hand', 61, 29, 1.55, true),
  ],
  turned: [
    place('plate', 47, 31, 1.6),
    place('lever', 47, 31, 1.6, false, 22),
    place('hand', 68, 37, 1.55, true, 16),
    place('arc', 71, 17),
  ],
  creak: [place('plate', 45, 34, 1.6), place('lever', 45, 34, 1.6), place('ping', 76, 28)],
  doorOpens: [place('doorway'), place('figure', 61, 55, 0.87, true)],
  runOut: [place('door', 2, 4, 0.81), place('stride', 77, 51, 0.91)],
  runIn: [place('window'), place('stride', 26, 52, 0.91)],
  poised: [place('stool', 65, 62, 1.8), place('hand', 27, 33, 1.2), place('cup', 65, 38, 1.4)],
  reaching: [
    place('stool', 65, 62, 1.8),
    place('hand', 46, 34, 1.2),
    place('cup', 65, 38, 1.4),
    place('ping', 56, 28, 0.65),
  ],
  after: [
    place('stool', 65, 62, 1.8),
    place('hand', 51, 34, 1.2),
    place('cup', 80, 44, 1.25, false, 55),
    place('arc', 82, 32, 0.7, false, 65),
  ],
  stationClock: [place('station'), place('clock', 32, 36, 1.12)],
  trainWheel: [place('train'), place('wheel', 32, 36, 1.12), place('wheel', 78, 36, 1.12)],
  breadIn: [
    place('toast', 50, 32, 0.88),
    place('toaster', 50, 42),
    place('hand', 78, 20, 0.76, true),
  ],
  leverDown: [
    place('toaster', 50, 42),
    place('hand', 82, 31, 0.76, true),
    place('ping', 73, 38, 0.7),
  ],
  breadFlies: [
    place('toaster', 49, 48, 0.9),
    place('dash', 53, 24, 0.75, false, -77),
    place('toast', 57, 14, 0.8, false, 12),
  ],
  breadLands: [
    place('faceA', 48, 41, 0.95),
    place('toast', 45, 17, 0.83, false, 83),
    place('ping', 64, 23, 0.75),
  ],
  kickBall: [
    place('stride', 46, 50, 1.1),
    place('dash', 54, 46, 0.65),
    place('ball', 69, 43, 0.95),
  ],
  stopBall: [
    place('dash', 48, 29, 1.15),
    place('hand', 79, 34, 1.2, true),
    place('ball', 57, 31, 1.12),
    place('ping', 67, 20, 0.7),
  ],
  keySlip: [place('ledges'), place('hand', 20, 8, 0.67), place('key', 37, 12, 0.64, false, 14)],
  keyFalls: [
    place('ledges'),
    place('dash', 47, 26, 0.62, false, 66),
    place('key', 49, 35, 0.69, false, 78),
  ],
  keyLands: [place('ledges'), place('key', 58, 51, 0.72), place('ping', 71, 51, 0.7)],
  ladderWide: [
    place('window'),
    place('ladder', 45, 57, 1.04),
    place('figure', 49, 37, 0.55),
    place('bulb', 57, 11, 0.72),
  ],
  darkBulb: [place('bulb', 54, 25, 1.2), place('hand', 40, 39, 0.9)],
  brightBulb: [
    place('bulb', 54, 25, 1.2),
    place('glow', 54, 27, 1.25),
    place('hand', 35, 46, 0.75),
  ],
  journeyStart: [place('town'), place('signpost', 23, 48, 0.97), place('figure', 41, 49, 0.58)],
  journeyRoad: [
    place('town', -13, 1, 1.16),
    place('stride', 49, 48, 0.66),
    place('plant', 76, 38, 0.53),
  ],
  journeyEnd: [place('station'), place('clock', 29, 23, 0.67), place('figure', 67, 53, 0.69)],
  openPortrait: [
    place('hand', 39, 38, 1.5),
    place('key', 55, 34, 1.45),
    place('glint', 71, 25, 0.75),
  ],
  cityToEdge: [
    place('skyline'),
    place('stride', 42, 58, 0.93),
    place('dash', 24, 47, 1.23, false, -8),
  ],
  mountainSplash: [place('mountain'), place('figure', 53, 51, 0.29)],
  breakLaunch: [
    place('interruptedFrame'),
    place('hand', 46, 35, 1.1),
    place('plane', 76, 31, 0.98),
  ],
  breakArrival: [
    place('plane', 18, 30, 0.85),
    place('planeTrail', 4, 33, 0.7),
    place('faceB', 75, 37, 0.87, true),
  ],
  foldingPlane: [
    place('hand', 33, 40, 1.06),
    place('plane', 53, 34, 0.85),
    place('hand', 72, 31, 0.71, true),
  ],
  planeAway: [
    place('hand', 31, 42, 1.03),
    place('dash', 56, 32, 0.75, false, -14),
    place('plane', 74, 21, 0.82),
  ],
  planeTurns: [place('window'), place('planeTrail', 58, 24, 1), place('plane', 70, 20, 0.62)],
  planeCaught: [
    place('faceB', 72, 33, 0.8, true),
    place('hand', 50, 42, 0.87, true),
    place('plane', 39, 36, 0.66),
  ],
  axisNear: [
    place('bulb', 21, 12, 0.62),
    place('faceA', 24, 34, 0.68),
    place('faceB', 75, 34, 0.68, true),
    place('roundTable', 49, 47, 0.85),
  ],
  axisCross: [place('overhead', 52, 31, 1.14)],
  axisFar: [
    place('bulb', 79, 12, 0.62),
    place('faceB', 24, 34, 0.68),
    place('faceA', 75, 34, 0.68, true),
    place('roundTable', 49, 47, 0.85),
  ],
  ballFirst: [place('room'), place('bounce', 40, 45, 0.83), place('ball', 41, 44, 0.8)],
  ballSecond: [place('room'), place('bounce', 62, 45, 0.83), place('ball', 63, 44, 0.8)],
  catPounces: [
    place('dash', 29, 28, 0.9, false, 20),
    place('cat', 55, 35, 1.5, false, 20),
    place('ball', 70, 50, 1.02),
    place('ping', 80, 36, 0.65),
  ],
  ticketsReady: [
    place('faceA', 38, 33, 0.96),
    place('hand', 61, 46, 0.8),
    place('tickets', 71, 39, 0.85),
    place('glint', 80, 29, 0.6),
  ],
  soldOut: [
    place('shutter', 42, 4, 0.98),
    place('figure', 24, 56, 0.79, false, -9),
    place('tickets', 35, 47, 0.47, false, 63),
  ],
  beginLetters: [
    place('letter', 52, 39, 1.55),
    place('pen', 75, 21, 1.1),
    place('hand', 87, 17, 0.72, true),
  ],
  finishedLetters: [
    place('letter', 46, 48, 1.1),
    place('letter', 48, 42, 1.1, false, -5),
    place('letter', 45, 37, 1.1, false, 3),
    place('letter', 48, 30, 1.13),
    place('pen', 79, 49, 0.65, false, 46),
  ],
  unaware: [
    place('room'),
    place('stool', 78, 52, 0.86),
    place('cup', 78, 40, 0.64),
    place('figure', 56, 52, 0.79),
  ],
  hidingCat: [
    place('room'),
    place('cat', 25, 46, 0.88),
    place('parcel', 40, 39, 0.72),
    place('lid', 40, 40, 0.72),
  ],
  creepingCat: [
    place('room'),
    place('cat', 40, 47, 0.76),
    place('figure', 65, 52, 0.79),
    place('cup', 77, 37, 0.71),
  ],
  parcelStirs: [
    place('parcel', 48, 33, 1.35),
    place('lid', 48, 34, 1.35),
    place('ping', 75, 31, 0.92),
  ],
  lidRaised: [
    place('parcel', 48, 35, 1.4),
    place('lid', 47, 32, 1.42, false, -8),
    place('hand', 71, 23, 0.81, true),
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

// These examples send the action across a gutter into the next panel.
const followingPageFlow = new Set([
  'break-frame',
  'diagonal-impact',
  'staggered-rows',
  'horizontal-bands',
])

function storyboardShotScene(techniqueId: string, step: number): Scene | undefined {
  return Object.hasOwn(techniqueScenes, techniqueId)
    ? techniqueScenes[techniqueId][step - 1]
    : undefined
}
export function hasStoryboardShotDiagram(techniqueId: string, step: number): boolean {
  return (
    storyboardShotScene(techniqueId, step) !== undefined ||
    hasStoryboardNarrativeDiagram(techniqueId, step)
  )
}
</script>

<script setup lang="ts">
import { computed } from 'vue'
const props = defineProps<{ techniqueId: string; step: number; direction?: 'ltr' | 'rtl' }>()
const parts = computed(() => {
  const scene = storyboardShotScene(props.techniqueId, props.step)
  return scene ? scenes[scene] : undefined
})
function lines(shape: Drawing): Line[] {
  return drawings[shape]
}
</script>

<template>
  <svg
    v-if="parts"
    viewBox="0 0 100 64"
    preserveAspectRatio="xMidYMid meet"
    aria-hidden="true"
    focusable="false"
    pointer-events="none"
    overflow="hidden"
    fill="none"
    :stroke="ink"
    stroke-width="1.25"
    stroke-linejoin="round"
    stroke-linecap="round"
  >
    <g
      :transform="
        direction !== 'ltr' && followingPageFlow.has(techniqueId)
          ? 'translate(100 0) scale(-1 1)'
          : undefined
      "
    >
      <g
        v-for="(part, index) in parts"
        :key="index"
        :transform="part.transform"
        :opacity="part.opacity"
      >
        <path
          v-for="(line, lineIndex) in lines(part.shape)"
          :key="lineIndex"
          :d="line.d"
          :fill="line.fill"
          :stroke="line.stroke"
          :stroke-width="line.weight"
          :stroke-dasharray="line.dash"
        />
      </g>
    </g>
  </svg>
  <StoryboardNarrativeDiagram
    v-else-if="hasStoryboardNarrativeDiagram(techniqueId, step)"
    :technique-id="techniqueId"
    :step="step"
    :direction="direction"
  />
</template>
