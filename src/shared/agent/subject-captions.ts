/** 根据各角色的参考锚点和位置描述组装图像生成使用的独立角色提示。 */
import type { GenerationSubject } from '@/shared/schema/project'

// V5 坐标开关作用于整张画面。只要有人物指定位置，其余自动定位的角色也要提供中心点。
/**
 * 取得角色中心位置，未指定时根据角色序号和总数排布。
 * @example subjectCenter(subject, index, count)
 */
export const subjectCenter = (
  subject: Pick<GenerationSubject, 'center' | 'position'>,
  index: number,
  count: number,
): [number, number] => {
  if (subject.center) return subject.center
  if (subject.position) {
    const [column, row] = subject.position
    return [(column * 2 - 1) / 10, (row * 2 - 1) / 10]
  }
  const col = Math.min(4, Math.floor(((index + 0.5) * 5) / Math.max(count, 1)))
  return [(col * 2 + 1) / 10, 0.5]
}

/**
 * 将多位角色的描述整理为分角色提示词。
 * @example subjectCaptions(subjects)
 */
export const subjectCaptions = (subjects: GenerationSubject[] = []) => {
  const hasCoordinates = subjects.some((subject) => !!subject.position || !!subject.center)
  const centers = subjects.map((subject, index) => {
    const [x, y] = subjectCenter(subject, index, subjects.length)
    return { x, y }
  })
  const positive = (subject: GenerationSubject) => {
    const action = subject.action?.trim()
    if (!action) return subject.prompt
    // 末尾的 Text 文本块属于对应说话人，必须保留在最后。
    const marker = /(?:^|[,|.!?。！？\n])\s*(?=Text:(?!:))/i.exec(subject.prompt)
    if (!marker) return [subject.prompt, action].join(', ')
    const at = marker.index + marker[0].length
    const prefix = subject.prompt.slice(0, at).trim().replace(/[,|]$/, '').trim()
    return [prefix, action, subject.prompt.slice(at)].filter(Boolean).join(', ')
  }
  const captions = (field: 'prompt' | 'negative') =>
    subjects.map((subject, index) => ({
      char_caption: field === 'prompt' ? positive(subject) : subject.negative,
      centers: [centers[index]],
    }))
  return { useCoords: hasCoordinates, positive: captions('prompt'), negative: captions('negative') }
}
