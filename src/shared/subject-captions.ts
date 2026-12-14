import type { GenerationSubject } from './model'

// The V5 coordinate switch applies to the whole shot. Once any actor is placed,
// every other actor also needs a center, even if the user left them on Auto.
export function subjectCenter(
  subject: Pick<GenerationSubject, 'center' | 'position'>,
  index: number,
  count: number,
): [number, number] {
  if (subject.center) return subject.center
  if (subject.position) {
    const [column, row] = subject.position
    return [(column * 2 - 1) / 10, (row * 2 - 1) / 10]
  }
  const col = Math.min(4, Math.floor(((index + 0.5) * 5) / Math.max(count, 1)))
  return [(col * 2 + 1) / 10, 0.5]
}

export function subjectCaptions(subjects: GenerationSubject[] = []) {
  const useCoords = subjects.some((subject) => !!subject.position || !!subject.center)
  const centers = subjects.map((subject, index) => {
    const [x, y] = subjectCenter(subject, index, subjects.length)
    return { x, y }
  })
  function positive(subject: GenerationSubject) {
    const action = subject.action?.trim()
    if (!action) return subject.prompt
    // A trailing Text: block belongs to the speaker and must stay at the end.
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
  return { useCoords, positive: captions('prompt'), negative: captions('negative') }
}
