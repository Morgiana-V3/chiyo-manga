/** 定义漫画资料的主题分类和展示顺序，供目录与技能检索共用。 */
// 每个稳定编号只归属一个主题，关联阅读可以跨主题。
export const comicTopics = [
  {
    name: '分镜技法',
    description: '取景、机位、镜头节奏与蒙太奇',
    topics: [
      {
        name: '景别与机位',
        ids: [
          'establish-space',
          'distance-change',
          'high-low-angle',
          'dutch-angle',
          'subjective-view',
          'over-shoulder',
          'clean-reverse',
          'dialogue-angles',
        ],
      },
      {
        name: '构图与调度',
        ids: [
          'foreground-framing',
          'deep-staging',
          'manscape',
          'fixed-focus-shift',
          'metonymic-framing',
        ],
      },
      {
        name: '停顿与揭示',
        ids: [
          'note-closeup',
          'tempo-shift',
          'environment-cutaway',
          'anticipation-reaction',
          'silent-beat',
          'identical-hold',
          'guide-focus',
          'dialogue-pauses',
          'page-turn-hook',
          'dramatic-irony',
          'script-contrast',
        ],
      },
      {
        name: '蒙太奇与意象',
        ids: [
          'continuous-montage',
          'parallel-montage',
          'crosscut',
          'contrast-montage',
          'lyrical-montage',
          'subjective-montage',
          'visual-metaphor',
          'recurring-motif',
          'graphic-match',
        ],
      },
    ],
  },
  {
    name: '漫画格设计',
    description: '格形、排列、阅读顺序与跨页',
    topics: [
      {
        name: '格形与主次',
        ids: [
          'emphasis',
          'wide-panel-placement',
          'horizontal-bands',
          'vertical-drop',
          'spanning-panel',
          'diagonal-impact',
          'parallel-diagonal-play',
          'inset-detail',
        ],
      },
      {
        name: '排列与读序',
        ids: [
          'note-reading-path',
          'four-beat',
          'staggered-rows',
          'serpentine',
          'divisional-panels',
          'overlap-panels',
          'paired-reactions-grid',
          'parallel-strands-merge',
          'style-ga',
        ],
      },
      {
        name: '边界与跨页',
        ids: [
          'open-border',
          'break-frame',
          'edge-bleed',
          'guide-edge',
          'splash-page',
          'double-spread',
          'scroll-reveal',
        ],
      },
    ],
  },
  {
    name: '分镜连续性',
    description: '位置、因果、时间与跨格衔接',
    topics: [
      {
        name: '连读与补格',
        ids: [
          'note-first-break',
          'note-one-moment',
          'action-outcome',
          'guide-contact',
          'guide-block',
        ],
      },
      {
        name: '位置与方向',
        ids: [
          'note-space',
          'guide-route',
          'axis-change',
          'guide-axis',
          'screen-direction',
          'guide-direction',
          'turn-back',
          'ensemble-reestablish',
        ],
      },
      {
        name: '视线与知情',
        ids: [
          'note-perception',
          'eyeline-match',
          'guide-gaze',
          'guide-witness',
          'character-knowledge',
          'guide-cause',
          'guide-reaction',
          'script-choice',
          'script-misread',
        ],
      },
      {
        name: '动作与物件',
        ids: [
          'note-offscreen',
          'action-match',
          'guide-prop',
          'guide-handoff',
          'guide-exchange',
          'three-person-handoff',
          'identity-clue',
          'script-depth',
        ],
      },
      {
        name: '时间与转场',
        ids: ['note-time', 'guide-shift', 'time-ellipsis', 'same-place-time', 'sound-bridge'],
      },
    ],
  },
  {
    name: '动作与表演',
    description: '身体姿态、互动、表情与速度',
    topics: [
      {
        name: '姿势与接触',
        ids: [
          'note-weight',
          'note-inertia',
          'motion-phases',
          'guide-release',
          'cooperative-blocking',
          'single-panel-sequence',
          'silhouette-staging',
        ],
      },
      {
        name: '表情与情绪',
        ids: [
          'note-restraint',
          'emotion-reversal',
          'pallor-lines',
          'chibi-shift',
          'emotional-floral-background',
        ],
      },
      {
        name: '速度与冲击',
        ids: [
          'parallel-speed-lines',
          'radial-focus-lines',
          'traveled-path',
          'future-path',
          'vibration-lines',
          'partial-afterimage',
          'suppletion-lines',
          'impact-star',
          'action-star',
          'poof-cloud',
        ],
      },
    ],
  },
  {
    name: '对白与声音',
    description: '气泡、排字、声量与拟声字',
    topics: [
      {
        name: '话轮与说话人',
        ids: [
          'balloon-flow',
          'guide-order',
          'guide-speaker',
          'offscreen-voice',
          'three-way-dialogue',
          'guide-quiet',
          'guide-join',
          'joined-balloons',
          'balloon-connectors',
          'interrupting-balloons',
          'shared-balloon',
        ],
      },
      {
        name: '气泡与语气',
        ids: [
          'guide-voice',
          'whisper-balloon',
          'radio-balloon',
          'thought-balloon',
          'uni-flash',
          'monologue-caption',
          'burst-balloon',
          'wavy-balloon',
          'ellipsis-balloon',
          'pictorial-balloon',
        ],
      },
      {
        name: '排字与留白',
        ids: [
          'guide-space',
          'guide-breath',
          'guide-fit',
          'guide-ink',
          'guide-surface',
          'balloon-tangency',
          'butted-balloon',
        ],
      },
      {
        name: '拟声与音量',
        ids: ['note-sound', 'guide-tone', 'sound-graphic', 'onomatopoeic-substitution'],
      },
    ],
  },
  {
    name: '画面表现',
    description: '透视、排线、明暗与黑白层次',
    topics: [
      {
        name: '透视与比例',
        ids: ['one-point-perspective', 'guide-scale', 'guide-ground', 'guide-depth'],
      },
      {
        name: '线条与质感',
        ids: [
          'parallel-hatching',
          'cross-hatching',
          'contour-hatching',
          'stippled-glow',
          'glossy-black-hair',
        ],
      },
      {
        name: '黑白与光影',
        ids: [
          'guide-contrast',
          'lost-edge',
          'white-keyline',
          'rain-line-reversal',
          'blind-shadows',
          'eyes-in-shadow',
          'negative-panel',
        ],
      },
    ],
  },
] as const

export type ComicCategory = (typeof comicTopics)[number]['name']
