import { sha256 } from '@noble/hashes/sha256'
import { bytesToHex } from '@noble/hashes/utils'
import { isAdoptedPage, pageVariants, type Page, type Project } from './model'
import { remapTailAnchors } from './tail-anchor'

function copyVariant(project: Project, source: Page, newPageId: string, name?: string): Page {
  const occupied = new Set(project.assets.map((asset) => asset.id))
  for (const page of project.pages) {
    occupied.add(page.id)
    if (page.variantGroupId) occupied.add(page.variantGroupId)
    for (const item of [
      ...page.layers,
      ...(page.annotations ?? []),
      ...(page.storyLinks ?? []),
      ...(page.proofs ?? []),
    ])
      occupied.add(item.id)
    for (const layer of page.layers)
      for (const region of layer.regions ?? []) occupied.add(region.id)
  }
  if (occupied.has(newPageId)) throw new Error('新方案页编号已被使用')
  occupied.add(newPageId)
  // The action supplies the namespace. Replaying it allocates the same UUIDs.
  let sequence = 0
  function allocateId(): string {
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
  function layerId(original: string) {
    // Historical links can refer to removed layers. Keep those references detached too.
    if (!layerIds.has(original)) layerIds.set(original, allocateId())
    return layerIds.get(original)!
  }
  for (const layer of page.layers) {
    delete layer.panelStatus
    layer.id = layerId(layer.id)
    if (layer.folderId) layer.folderId = layerId(layer.folderId)
    if (layer.parentId) layer.parentId = layerId(layer.parentId)
    if (layer.patchSourceId) layer.patchSourceId = layerId(layer.patchSourceId)
    if (layer.draftFrame) layer.draftFrame.imageId = layerId(layer.draftFrame.imageId)
    if (layer.breakoutMask?.abovePanelIds)
      layer.breakoutMask.abovePanelIds = layer.breakoutMask.abovePanelIds.map(layerId)
    remapTailAnchors(layer, layerId)
    for (const region of layer.regions ?? []) region.id = allocateId()
    const review = layer.continuityReview
    if (review?.sourcePageId === source.id) {
      review.sourcePageId = page.id
      review.sourceId = layerId(review.sourceId)
    }
  }
  for (const annotation of page.annotations ?? []) {
    annotation.id = allocateId()
    if (annotation.panelId) annotation.panelId = layerId(annotation.panelId)
    delete annotation.latestJobId
    if (annotation.status === 'queued' || annotation.status === 'running')
      annotation.status = annotation.candidateAssetIds.length ? 'ready' : 'draft'
  }
  for (const link of page.storyLinks ?? []) {
    link.id = allocateId()
    link.targetId = layerId(link.targetId)
  }
  for (const proof of page.proofs ?? []) {
    proof.id = allocateId()
    if (proof.feature?.panelId) proof.feature.panelId = layerId(proof.feature.panelId)
  }
  return page
}

export function duplicateVariant(project: Project, source: Page, newPageId: string, name?: string) {
  if (!source.variantGroupId && isAdoptedPage(source)) {
    source.variantGroupId = source.id
    source.adopted = true
  }
  const page = copyVariant(project, source, newPageId, name)
  const last = pageVariants(project, source).at(-1)!
  project.pages.splice(project.pages.indexOf(last) + 1, 0, page)
  project.activePageId = page.id
  project.selectedId = null
  return page
}

export function adoptVariant(project: Project, page: Page) {
  const previous = pageVariants(project, page).find(isAdoptedPage)
  if (previous && previous !== page) {
    // Chapter boundaries belong to the manuscript slot, including after a later rename.
    if (previous.chapter === 'cover' && page.spread) throw new Error('封面不能换成跨页')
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

export function makeCandidate(project: Project, candidate: Page, sourceId: string) {
  delete candidate.chapter
  delete candidate.variantGroupId
  candidate.adopted = false
  if (sourceId === 'standalone') return
  const source = project.pages.find((p) => p.id === sourceId)
  if (!source) throw new Error('要替换的页面已移除')
  const slot = pageVariants(project, source).find(isAdoptedPage)
  if (!slot) throw new Error('这份草稿尚未加入书稿')
  slot.variantGroupId ??= slot.id
  candidate.variantGroupId = slot.variantGroupId
}

export function assignCandidate(project: Project, page: Page, slotId: string) {
  const slot = project.pages.find((p) => p.id === slotId)
  if (!slot || !isAdoptedPage(slot)) throw new Error('正式页已变更，请重新选择')
  if (isAdoptedPage(page)) throw new Error('请选择未入选的页面版本')
  if (page.variantGroupId && page.variantGroupId !== slot.variantGroupId)
    throw new Error('该方案属于其他正式页')
  makeCandidate(project, page, slotId)
  adoptVariant(project, page)
}

// A detached alternate has no group until it is adopted or paired again.
export function withdrawPage(project: Project, page: Page) {
  if (!isAdoptedPage(page)) return
  const replacement = pageVariants(project, page).find((entry) => entry !== page)
  if (replacement) adoptVariant(project, replacement)
  else {
    if (!project.pages.some((entry) => entry !== page && isAdoptedPage(entry)))
      throw new Error('工程至少需要一个正式采用页')
    delete page.variantGroupId
    page.adopted = false
  }
}

export function removePage(project: Project, page: Page) {
  withdrawPage(project, page)
  project.pages.splice(project.pages.indexOf(page), 1)
  const siblings = page.variantGroupId ? pageVariants(project, page) : []
  if (siblings.length === 1) delete siblings[0].variantGroupId
  if (project.activePageId === page.id) {
    project.activePageId = (siblings.find(isAdoptedPage) ?? project.pages.find(isAdoptedPage))!.id
    project.selectedId = null
  }
}
