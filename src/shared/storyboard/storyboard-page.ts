/** 创建分镜稿页面，按输出要求生成保留气泡的无字参考副本。 */
import type { Page } from '@/shared/schema/project'
import { UserIssue } from '@/shared/outcome'
import { makeLayer } from '@/shared/model'
import { visiblePrintLayers } from '@/shared/layer/layers'

// 保留气泡几何，排字留到生成画面之后。
/**
 * 生成去掉文字的分镜页副本，保留空白气泡的位置。
 * @example const reference = withoutStoryboardText(page)
 */
export const withoutStoryboardText = (page: Page): Page => {
  return {
    ...page,
    layers: page.layers
      .filter((l) => l.kind !== 'text')
      .map((l) => {
        if (l.kind === 'balloon')
          return { ...l, text: '', lobes: l.lobes?.map((b) => ({ ...b, text: '' })) }
        return l.surfaceText ? { ...l, surfaceText: null } : l
      }),
  }
}

// 只把版式带入独立草稿，避免把原稿、台词、镜头绑定、验收状态和作者备注一并复制。
/**
 * 新建分镜稿页面，可沿用来源页的可见画格和指定标识。
 * @example const draft = newStoryboardPage(sourcePage)
 */
export const newStoryboardPage = (
  source?: Page,
  ids?: { pageId: string; panelIds: string[] },
): Page => {
  const panels = source ? visiblePrintLayers(source).filter((l) => l.kind === 'panel') : []
  if (ids && ids.panelIds.length !== panels.length) {
    throw new UserIssue('分镜稿的格位 ID 数量与来源不一致')
  }
  return {
    id: ids?.pageId ?? crypto.randomUUID(),
    name: source ? source.name.slice(0, 190) + ' · 分镜稿' : '分镜稿',
    storyboard: true,
    width: source?.width ?? 1200,
    height: source?.height ?? 1800,
    dpi: source?.dpi ?? 300,
    margin: source?.margin ?? 60,
    spread: source?.spread,
    printRenderer: 'software-v1',
    layers: panels.map((p, index) =>
      makeLayer('panel', {
        ...(ids && { id: ids.panelIds[index] }),
        name: p.name,
        x: p.x,
        y: p.y,
        width: p.width,
        height: p.height,
        rotation: p.rotation,
        shape: p.shape,
        vertices: p.vertices,
        readingOrder: p.readingOrder,
        fill: '#ffffff',
        stroke: p.stroke,
        strokeWidth: p.strokeWidth,
      }),
    ),
  }
}
