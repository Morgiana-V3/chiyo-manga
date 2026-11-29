import { reactive, type InjectionKey } from 'vue'

export type CompositionTool =
  'select' | 'panel' | 'knife' | 'nodes' | 'balloon' | 'text' | 'annotate' | 'pen' | 'white'
interface CompositionContext {
  boardId?: string
  itemId?: string
  pageId?: string
  tool: CompositionTool
  focusMode: boolean
  showGuides: boolean
  splitGap: number
}

export const composition = reactive<CompositionContext>({
  tool: 'select',
  focusMode: false,
  showGuides: false,
  splitGap: 20,
})
export function setComposition(boardId?: string, itemId?: string, pageId?: string) {
  Object.assign(composition, {
    boardId,
    itemId,
    pageId,
    tool: 'select',
    focusMode: false,
    showGuides: false,
    splitGap: 20,
  })
}

export const openCompositionEditor: InjectionKey<(id: string) => Promise<void>> =
  Symbol('open-composition-editor')
