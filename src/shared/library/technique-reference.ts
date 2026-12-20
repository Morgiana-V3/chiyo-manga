/** 为资料库引用生成稳定的名称、提示模板和画布拖放标识。 */
import { workflowReference } from '@/shared/workflow/production-workflows'

import { skillById } from './comic-skills'
import stylePreset from './manga-style-preset.json'

export { stylePreset }
export const styleTemplate = `[Prompt]
${stylePreset.prompt}

[Undesired Content]
${stylePreset.undesiredContent}`

/**
 * 将资料库标识解析为画风、流程、技能或技法的显示名称。
 * @example libraryReferenceName(id)
 */
export const libraryReferenceName = (id: string) => {
  return id === stylePreset.id
    ? stylePreset.name
    : (workflowReference(id)?.name ?? skillById.get(id)?.name)
}
export const techniqueDragType = 'application/x-chiyo-storyboard-technique'
export const techniqueImageDragType = 'application/x-chiyo-technique-image'
export const techniqueReferenceLimit = 4
