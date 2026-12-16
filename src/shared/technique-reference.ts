import { skillById } from './comic-skills'
import { workflowReference } from './production-workflows'
import stylePreset from './manga-style-preset.json'
export { stylePreset }
export const styleTemplate = `[Prompt]
${stylePreset.prompt}

[Undesired Content]
${stylePreset.undesiredContent}`
export function libraryReferenceName(id: string) {
  return id === stylePreset.id
    ? stylePreset.name
    : (workflowReference(id)?.name ?? skillById.get(id)?.name)
}
export const techniqueDragType = 'application/x-chiyo-storyboard-technique'
export const techniqueImageDragType = 'application/x-chiyo-technique-image'
export const techniqueReferenceLimit = 4
