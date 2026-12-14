import { guideById } from './comic-guides'
import { workflowReference } from './production-workflows'
import stylePreset from './manga-style-preset.json'
import { techniqueById } from './storyboard-techniques'
export { stylePreset }
export const styleTemplate = `[Prompt]
${stylePreset.prompt}

[Undesired Content]
${stylePreset.undesiredContent}`
export function libraryReferenceName(id: string) {
  return id === stylePreset.id
    ? stylePreset.name
    : (workflowReference(id)?.name ?? guideById.get(id)?.name ?? techniqueById.get(id)?.name)
}
export const techniqueDragType = 'application/x-chiyo-storyboard-technique'
export const techniqueImageDragType = 'application/x-chiyo-technique-image'
export const techniqueReferenceLimit = 4
