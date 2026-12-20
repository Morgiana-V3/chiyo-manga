/** 复制、指定和采用页面备选，维护正稿与版本之间的关联。 */
import { sha256 } from '@noble/hashes/sha256'
import { bytesToHex } from '@noble/hashes/utils'

import type { Page, Project } from '@/shared/schema/project'
import { UserIssue } from '@/shared/outcome'
import { isAdoptedPage, pageVariants } from '@/shared/model'
import { remapTailAnchors } from '@/shared/lettering/tail-anchor'

const copyVariant = ({
  project,
  source,
  newPageId,
  name,
}: {
  project: Project
  source: Page
  newPageId: string
  name?: string
}): Page => {
  const occupied = new Set(project.assets.map((asset) => asset.id))
  for (const page of project.pages) {
    occupied.add(page.id)
    if (page.variantGroupId) {
      occupied.add(page.variantGroupId)
    }
    for (const item of [
      ...page.layers,
      ...(page.annotations ?? []),
      ...(page.storyLinks ?? []),
      ...(page.proofs ?? []),
    ]) {
      occupied.add(item.id)
    }
    for (const layer of page.layers) {
      for (const region of layer.regions ?? []) {
        occupied.add(region.id)
      }
    }
  }
  if (occupied.has(newPageId)) {
    throw new UserIssue('新方案页编号已被使用')
  }
  occupied.add(newPageId)
  // 动作携带编号命名空间，重放时可以创建相同的标识。
  let sequence = 0
  const allocateId = (): string => {
    let id: string
    do {
      const bytes = sha256(newPageId + '/' + sequence++).slice(0, 16)
      bytes[6] = (bytes[6] & 0x0f) | 0x80
      bytes[8] = (bytes[8] & 0x3f) | 0x80
      const hex = bytesToHex(bytes)
      id = [
        hex.slice(0, 8),
        hex.slice(8, 12),
        hex.slice(12, 16),
        hex.slice(16, 20),
        hex.slice(20),
      ].join('-')
    } while (occupied.has(id))
    occupied.add(id)
    return id
  }

  const page = structuredClone(source)
  page.id = newPageId
  page.name = name ?? source.name.slice(0, 195) + ' · 备选'
  page.adopted = false
  const layerIds = new Map<string, string>()
  const layerId = (original: string) => {
    // 历史关联可能指向已删除的图层，这类引用也应保持断开。
    if (!layerIds.has(original)) {
      layerIds.set(original, allocateId())
    }
    return layerIds.get(original)!
  }
  for (const layer of page.layers) {
    delete layer.panelStatus
    layer.id = layerId(layer.id)
    if (layer.folderId) {
      layer.folderId = layerId(layer.folderId)
    }
    if (layer.parentId) {
      layer.parentId = layerId(layer.parentId)
    }
    if (layer.patchSourceId) {
      layer.patchSourceId = layerId(layer.patchSourceId)
    }
    if (layer.draftFrame) {
      layer.draftFrame.imageId = layerId(layer.draftFrame.imageId)
    }
    if (layer.breakoutMask?.abovePanelIds) {
      layer.breakoutMask.abovePanelIds = layer.breakoutMask.abovePanelIds.map(layerId)
    }
    remapTailAnchors(layer, layerId)
    for (const region of layer.regions ?? []) {
      region.id = allocateId()
    }
    const review = layer.continuityReview
    if (review?.sourcePageId === source.id) {
      review.sourcePageId = page.id
      review.sourceId = layerId(review.sourceId)
    }
  }
  for (const annotation of page.annotations ?? []) {
    annotation.id = allocateId()
    if (annotation.panelId) {
      annotation.panelId = layerId(annotation.panelId)
    }
    delete annotation.latestJobId
    if (annotation.status === 'queued' || annotation.status === 'running') {
      annotation.status = annotation.candidateAssetIds.length ? 'ready' : 'draft'
    }
  }
  for (const link of page.storyLinks ?? []) {
    link.id = allocateId()
    link.targetId = layerId(link.targetId)
  }
  for (const proof of page.proofs ?? []) {
    proof.id = allocateId()
    if (proof.feature?.panelId) {
      proof.feature.panelId = layerId(proof.feature.panelId)
    }
  }
  return page
}

/**
 * 以指定标识和名称复制备选构图，重建内部关联。
 * @example duplicateVariant({ project, source, newPageId, name: '构图备选' })
 */
export const duplicateVariant = ({
  project,
  source,
  newPageId,
  name,
}: {
  project: Project
  source: Page
  newPageId: string
  name?: string
}) => {
  if (!source.variantGroupId && isAdoptedPage(source)) {
    source.variantGroupId = source.id
    source.adopted = true
  }
  const page = copyVariant({ project, source, newPageId, name })
  const last = pageVariants(project, source).at(-1)!
  project.pages.splice(project.pages.indexOf(last) + 1, 0, page)
  project.activePageId = page.id
  project.selectedId = null
  return page
}

/**
 * 将目标构图设为该页正稿并校验封面和跨页限制。
 * @example adoptVariant(project, page)
 */
export const adoptVariant = (project: Project, page: Page) => {
  const previous = pageVariants(project, page).find(isAdoptedPage)
  if (previous && previous !== page) {
    // 章节边界属于书稿中的页位，后续改名也要保持。
    if (previous.chapter === 'cover' && page.spread) {
      throw new UserIssue('封面不能换成跨页')
    }
    page.chapter = previous.chapter
    delete previous.chapter
    const oldIndex = project.pages.indexOf(previous)
    const newIndex = project.pages.indexOf(page)
    project.pages[oldIndex] = page
    project.pages[newIndex] = previous
    previous.adopted = false
  }
  page.adopted = true
}

/**
 * 将目标页面标记为指定来源的备选构图。
 * @example makeCandidate(project, candidate, sourceId)
 */
export const makeCandidate = (project: Project, candidate: Page, sourceId: string) => {
  delete candidate.chapter
  delete candidate.variantGroupId
  candidate.adopted = false
  if (sourceId === 'standalone') return
  const source = project.pages.find((p) => p.id === sourceId)
  if (!source) {
    throw new UserIssue('要替换的页面已移除')
  }
  const slot = pageVariants(project, source).find(isAdoptedPage)
  if (!slot) {
    throw new UserIssue('这份草稿尚未加入书稿')
  }
  slot.variantGroupId ??= slot.id
  candidate.variantGroupId = slot.variantGroupId
}

/**
 * 把备选构图关联到指定正稿页位。
 * @example assignCandidate(project, page, slotId)
 */
export const assignCandidate = (project: Project, page: Page, slotId: string) => {
  const slot = project.pages.find((p) => p.id === slotId)
  if (!slot || !isAdoptedPage(slot)) {
    throw new UserIssue('正式页已变更，请重新选择', 'PROJECT_CHANGED')
  }
  if (isAdoptedPage(page)) {
    throw new UserIssue('请选择未入选的页面版本')
  }
  if (page.variantGroupId && page.variantGroupId !== slot.variantGroupId) {
    throw new UserIssue('该方案属于其他正式页')
  }
  makeCandidate(project, page, slotId)
  adoptVariant(project, page)
}

// 独立备选只在重新配对或采用后才归入版本组。
/**
 * 将正稿撤出书稿并处理同一页位的其他版本。
 * @example withdrawPage(project, page)
 */
export const withdrawPage = (project: Project, page: Page) => {
  if (!isAdoptedPage(page)) return
  const replacement = pageVariants(project, page).find((entry) => entry !== page)
  if (replacement) {
    adoptVariant(project, replacement)
  } else {
    if (!project.pages.some((entry) => entry !== page && isAdoptedPage(entry))) {
      throw new UserIssue('工程至少需要一个正式采用页')
    }
    delete page.variantGroupId
    page.adopted = false
  }
}

/**
 * 删除页面并更新活动页和关联关系。
 * @example removePage(project, page)
 */
export const removePage = (project: Project, page: Page) => {
  withdrawPage(project, page)
  project.pages.splice(project.pages.indexOf(page), 1)
  const siblings = page.variantGroupId ? pageVariants(project, page) : []
  if (siblings.length === 1) {
    delete siblings[0].variantGroupId
  }
  if (project.activePageId === page.id) {
    project.activePageId = (siblings.find(isAdoptedPage) ?? project.pages.find(isAdoptedPage))!.id
    project.selectedId = null
  }
}
