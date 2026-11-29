import { reactive, type InjectionKey } from 'vue'

import type { TemplateId } from '../../../shared/panel-templates'

export type CompositionTool =
  | 'breakout'
  | 'select'
  | 'panel'
  | 'knife'
  | 'nodes'
  | 'balloon'
  | 'text'
  | 'annotate'
  | 'pen'
  | 'white'
interface CompositionContext {
  boardId?: string
  itemId?: string
  pageId?: string
  tool: CompositionTool
  pickingBreakoutTargets?: boolean
  settingsPage?: string
  inspectPage?: string
  inspectorHidden?: boolean
  inspectorFocus?: { kind: 'text' | 'annotation'; id: string }
  transforming: boolean
  templatePreview?: { pageId: string; templateId: TemplateId; mode: 'overlay' | 'remap' }
  focusMode: boolean
  showGuides: boolean
  splitGap: number
}

export const composition = reactive<CompositionContext>({
  tool: 'select',
  transforming: false,
  templatePreview: undefined,
  focusMode: false,
  showGuides: false,
  splitGap: 20,
})
export function setComposition(boardId?: string, itemId?: string, pageId?: string) {
  Object.assign(composition, {
    boardId,
    itemId,
    pageId,
    pickingBreakoutTargets: false,
    tool: 'select',
    transforming: false,
    templatePreview: undefined,
    inspectorFocus: undefined,
    settingsPage: undefined,
    inspectPage: undefined,
    inspectorHidden: false,
    focusMode: false,
    showGuides: false,
    splitGap: 20,
  })
}

export const openCompositionEditor: InjectionKey<(id: string) => Promise<void>> =
  Symbol('open-composition-editor')
