import type { GenerationSubject } from './model'

export function subjectCaptions(subjects: GenerationSubject[] = []) {
  const useCoords = subjects.some((subject) => !!subject.position || !!subject.center)
  const centers = subjects.map((subject, index) => {
    if (subject.center) return { x: subject.center[0], y: subject.center[1] }
    const pos = subject.position
    if (pos) return { x: (pos[0] * 2 - 1) / 10, y: (pos[1] * 2 - 1) / 10 }
    const col = Math.min(4, Math.floor(((index + 0.5) * 5) / subjects.length))
    return { x: (col * 2 + 1) / 10, y: 0.5 }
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
