import { isReference } from './draft-studio'
import {
  adoptedPages,
  isBlankPage,
  makeLayer,
  maxBookPages,
  maxPageVersions,
  type Action,
  type Page,
  type Project,
} from './model'

export function artworkPages(
  project: Project,
  anchorId: string,
  orderedIds: string[],
  paper: 'source' | 'page',
  useBlank: boolean,
): Extract<Action, { type: 'pages.insert' }> {
  const anchor = project.pages.find((p) => p.id === anchorId)
  if (!anchor || (useBlank && !isBlankPage(anchor)))
    throw new Error('当前页已变化，请重新选择插入位置')
  if (!orderedIds.length) throw new Error('请选择画稿')
  if (orderedIds.length + project.pages.length - Number(useBlank) > maxPageVersions)
    throw new Error(`工程最多保留 ${maxPageVersions} 个页面版本`)
  if (orderedIds.length + adoptedPages(project).length - Number(useBlank) > maxBookPages)
    throw new Error('工程最多容纳 100 页')
  const pages = orderedIds.map((id, index): Page => {
    const asset = project.assets.find((a) => a.id === id)
    if (!asset || isReference(project, asset)) throw new Error('所选画稿已移出制作记录')
    const native = paper === 'source'
    const width = native ? Math.max(256, asset.width) : anchor.width
    const height = native ? Math.max(256, asset.height) : anchor.height
    if (width > 6000 || height > 6000)
      throw new Error('原图超过页面 6000 px 上限，请选择沿用当前纸张')
    const scale = Math.min(1, width / asset.width, height / asset.height)
    const w = asset.width * scale
    const h = asset.height * scale
    if (w < 8 || h < 8) throw new Error('等比放置后的画稿过窄，请调整纸张或源图')
    return {
      id: useBlank && index === 0 ? anchor.id : crypto.randomUUID(),
      name: asset.name,
      width,
      height,
      dpi: anchor.dpi,
      margin: native ? 0 : anchor.margin,
      printRenderer: 'software-v1',
      layers: [
        makeLayer('image', {
          name: asset.name,
          assetId: id,
          x: (width - w) / 2,
          y: (height - h) / 2,
          width: w,
          height: h,
          strokeWidth: 0,
          locked: true,
        }),
      ],
    }
  })
  return {
    type: 'pages.insert',
    pageBoards: true,
    pages,
    anchor: { id: anchor.id, side: useBlank ? 'use-blank' : 'after' },
  }
}
