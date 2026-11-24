import type { ViewOptions } from '../../shared/view'
import type { ChiyoApi } from '../../shared/model'
declare global {
  interface Window {
    chiyoCanvasPoints: (points: [number, number][]) => { x: number; y: number }[]
    chiyoFrontendError: () => string
    chiyoSetView: (options: ViewOptions) => ViewOptions
    chiyoRenderPage: (
      pageId?: string,
      panelId?: string,
      view?: import('../../shared/layers').ArtworkView | 'edit-ink',
    ) => Promise<string>
    chiyo: ChiyoApi
  }
}
