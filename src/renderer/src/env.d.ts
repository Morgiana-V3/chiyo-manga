/** 声明桌面预加载接口、页面渲染、画布定位和视图控制的窗口契约。 */
import type { Outcome } from '@/shared/outcome'
import type { ViewOptions } from '@/shared/desktop/view'
import type { ChiyoApi } from '@/shared/model'

declare global {
  interface Window {
    chiyoCanvasPoints: (points: [number, number][]) => { x: number; y: number }[]
    chiyoFrontendError: () => string
    chiyoCanvasFocus: () => import('@/shared/agent/workspace-agent').CanvasFocus | undefined
    chiyoSetView: (options: ViewOptions) => Outcome<ViewOptions>
    chiyoRenderPage: (
      pageId?: string,
      panelId?: string,
      view?: import('@/shared/layer/layers').ArtworkView | 'edit-ink' | 'storyboard-no-text',
    ) => Promise<string>
    chiyo: ChiyoApi
  }
}
