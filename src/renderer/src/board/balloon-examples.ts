import { guideById, guideFile } from '../../../shared/comic-guides'
import type { EmptyBalloon } from '../../../shared/empty-balloon'
import { techniqueArt } from '../../../shared/technique-art'

function guideExample(id: string) {
  const guide = guideById.get(id)!
  return { file: guideFile(guide, 'after'), caption: guide.after }
}

// Share finished artwork with the library. The shape prompt comes from the V5 preset.
export const balloonExamples: Record<
  EmptyBalloon['kind'],
  { file: string; caption: string; tip: string }
> = {
  oval: {
    ...guideExample('guide-speaker'),
    tip: '两个人同框时，先让尾尖指向说话的人，再把字排进椭圆的宽处。',
  },
  round: {
    ...guideExample('guide-fit'),
    tip: '短答只占一两列。先收紧气泡上下的留白，字号和前一句保持一致。',
  },
  whisper: {
    ...techniqueArt['whisper-balloon'],
    tip: '用断开的虚线压低音量。缩到手机阅读大小，仍要看得清字和线段之间的间隔。',
  },
  cloud: {
    ...techniqueArt['thought-balloon'],
    tip: '人物闭着嘴，让一串圆点从云边渐小，落向正在想这件事的人。',
  },
  shout: {
    ...techniqueArt['burst-balloon'],
    tip: '给最急的一句留出整片空间。排字时看内圈，决定与脸、手的距离时看最长的尖刺。',
  },
  shiver: {
    ...techniqueArt['wavy-balloon'],
    tip: '短促的颤边配合蜷起的姿势。字保持平稳，读者也能听出声音在抖。',
  },
  double: {
    ...techniqueArt['joined-balloons'],
    tip: '同一个人接着往下说，在换气处收腰。上半句和下半句各自居中。',
  },
  broadcast: {
    ...techniqueArt['radio-balloon'],
    tip: '让折线尾指向发声的设备。听众的表情可以留到下一格。',
  },
  black: {
    ...guideExample('guide-contrast'),
    tip: '图中用黑底托住白字。将这种对比缩进气泡时，在深色背景上沿泡边留一圈白。',
  },
  aside: {
    ...techniqueArt['monologue-caption'],
    tip: '用无尾的矩形承接旁白。连续两格保持相近的框宽和边距，读者就能接着读下去。',
  },
  flash: {
    ...techniqueArt['uni-flash'],
    tip: '把突然冒出的念头放在放射线中央。留出眼睛和触发这个念头的细节。',
  },
  haze: {
    ...techniqueArt['ellipsis-balloon'],
    tip: '这里用移开的视线和停顿表现迟疑。要让尾音也飘远，可以把泡边拉成舒缓的波浪。',
  },
}
