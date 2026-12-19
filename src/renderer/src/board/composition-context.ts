import { reactive, type InjectionKey } from 'vue'

import type { TemplateChoice } from '../../../shared/panel-templates'
import type { RegionTool } from './art-region'

export type CompositionTool =
  | RegionTool
  | 'breakout'
  | 'select'
  | 'panel'
  | 'knife'
  | 'layout'
  | 'nodes'
  | 'balloon'
  | 'text'
  | 'annotate'
  | 'tone-mask'
interface CompositionContext {
  boardId?: string
  itemId?: string
  pageId?: string
  tool: CompositionTool
  pickingBreakoutTargets?: boolean
  settingsPage?: string
  inspectPage?: string
  openTechniques?: boolean
  orderingPanels?: boolean
  framingId?: string
  activeGesture?: boolean
  inspectorFocus?: { kind: 'text' | 'annotation'; id: string }
  transforming: boolean
  templatePreview?: {
    pageId: string
    templateId: TemplateChoice
    mode: 'overlay' | 'remap'
    gutterH?: number
    gutterV?: number
  }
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
    openTechniques: false,
    orderingPanels: false,
    framingId: undefined,
    activeGesture: false,
    focusMode: false,
    showGuides: false,
    splitGap: 20,
  })
}

export const openCompositionEditor: InjectionKey<(id: string) => Promise<void>> =
  Symbol('open-composition-editor')

export const revealPaperArea: InjectionKey<(bounds: DOMRect) => void> = Symbol('reveal-paper-area')
