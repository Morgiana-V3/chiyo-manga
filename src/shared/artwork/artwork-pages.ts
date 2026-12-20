/** 按作者指定的素材顺序和纸张尺寸规划批量插页，核对空白页复用条件与书稿容量。 */
import { maxBookPages, maxPageVersions, type Page, type Project } from '@/shared/schema/project'
import { UserIssue } from '@/shared/outcome'
import { isReference } from '@/shared/script/draft-studio'
import { adoptedPages, isBlankPage, makeLayer, type Action } from '@/shared/model'

/**
 * 按素材顺序和插入位置规划画稿页面，检查插入锚点是否仍然有效。
 * @example artworkPages({ project, anchorId, orderedIds, paper, isBlankPageUsed })
 */
export const artworkPages = ({
  project,
  anchorId,
  orderedIds,
  paper,
  isBlankPageUsed,
}: {
  project: Project
  anchorId: string
  orderedIds: string[]
  paper: 'source' | 'page'
  isBlankPageUsed: boolean
}): Extract<Action, { type: 'pages.insert' }> => {
  const anchor = project.pages.find((p) => p.id === anchorId)
  if (!anchor || (isBlankPageUsed && !isBlankPage(anchor))) {
    throw new UserIssue('当前页已变化，请重新选择插入位置', 'PROJECT_CHANGED')
  }
  if (!orderedIds.length) {
    throw new UserIssue('请选择画稿')
  }
  if (orderedIds.length + project.pages.length - Number(isBlankPageUsed) > maxPageVersions) {
    throw new UserIssue(`工程最多保留 ${maxPageVersions} 个页面版本`)
  }
  if (orderedIds.length + adoptedPages(project).length - Number(isBlankPageUsed) > maxBookPages) {
    throw new UserIssue('工程最多容纳 100 页', 'INVALID_INPUT')
  }
  const pages = orderedIds.map((id, index): Page => {
    const asset = project.assets.find((a) => a.id === id)
    if (!asset || isReference(project, asset)) {
      throw new UserIssue('所选画稿已移出制作记录')
    }
    const isNative = paper === 'source'
    const width = isNative ? Math.max(256, asset.width) : anchor.width
    const height = isNative ? Math.max(256, asset.height) : anchor.height
    if (width > 6000 || height > 6000) {
      throw new UserIssue('原图超过页面 6000 px 上限，请选择沿用当前纸张')
    }
    const scale = Math.min(1, width / asset.width, height / asset.height)
    const w = asset.width * scale
    const h = asset.height * scale
    if (w < 8 || h < 8) {
      throw new UserIssue('等比放置后的画稿过窄，请调整纸张或源图')
    }
    return {
      id: isBlankPageUsed && index === 0 ? anchor.id : crypto.randomUUID(),
      name: asset.name,
      width,
      height,
      dpi: anchor.dpi,
      margin: isNative ? 0 : anchor.margin,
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
    anchor: { id: anchor.id, side: isBlankPageUsed ? 'use-blank' : 'after' },
  }
}
