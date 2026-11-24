import { panelLayers, editContext, isReference } from './draft-studio'
import { storyLinkIssue } from './story-links'
import { featureIssue, featureTargets, featureKey, visiblePrintLayers } from './design-features'
import { alignShots } from './continuity'
import { anchoredLayer, remapTailAnchors } from './tail-anchor'
import { letteringParts, speakerDesign, speakerName } from './lettering'
import { applyImageAction } from './region-actions'
import { applyPanelSplit } from './panel-actions'
import {
  activePage,
  isBlankPage,
  makeLayer,
  validateProject,
  type Project,
  type Action,
} from './model'
import {
  childrenOf,
  insertPanelArtwork,
  isLayerLocked,
  moveLayer,
  orderedLayers,
  subtreeIds,
} from './layers'

export function applyAction(input: Project, action: Action): Project {
  const project: Project = structuredClone(input)
  const page = activePage(project)
  if (
    action.type === 'region.to-panel' ||
    action.type === 'region.set' ||
    action.type === 'region.remove' ||
    action.type === 'layer.extract' ||
    action.type === 'image.patch' ||
    action.type === 'image.replace'
  ) {
    applyImageAction(project, action)
  } else if (action.type === 'panel.bind-design') {
    const targetPage = project.pages.find((p) => p.id === action.pageId)
    const panel =
      targetPage &&
      visiblePrintLayers(targetPage).find((l) => l.kind === 'panel' && l.id === action.panelId)
    const reference = project.assets.find((a) => a.id === action.referenceId)
    if (!targetPage || !panel || isLayerLocked(targetPage.layers, panel))
      throw new Error('请选择可编辑的出稿画格')
    if (
      !reference ||
      reference.kind === 'artwork' ||
      !reference.referenceViews?.some((v) => v.requirement)
    )
      throw new Error('请选择有必核特征的设计稿')
    if (!featureTargets(targetPage, [reference]).some((t) => t.panel?.id === panel.id)) {
      if (panel.referenceIds.length >= 30) throw new Error('本格设计稿引用已满')
      panel.referenceIds.push(reference.id)
    }
  } else if (action.type === 'draft.confirm') {
    const a = project.assets.find((a) => a.id === action.assetId)
    const style = project.assets.find((a) => a.id === action.styleId)
    if (
      !a ||
      (action.styleId && (!style || style.kind !== 'style' || !isReference(project, style)))
    )
      throw new Error('底稿或画风参考不存在')
    if (a.draftRejected) throw new Error('请先将退回底稿恢复为待审')
    const height = Math.round((action.width * a.height) / a.width)
    if (height < 256 || height > 6000)
      throw new Error('按底稿比例换算后的页面高度须为 256 至 6000 px')
    const blank = isBlankPage(page)
    const approved = {
      assetId: a.id,
      sha256: a.sha256,
      confirmedAt: action.confirmedAt,
      styleId: action.styleId,
      toneLpi: action.toneLpi,
    }
    const next = {
      ...page,
      id: blank ? page.id : action.pageId,
      name: action.name,
      width: action.width,
      height,
      dpi: page.dpi,
      margin: 0,
      printRenderer: 'software-v1' as const,
      approvedDraft: approved,
      layers: [
        makeLayer('image', {
          name: '已锚定整页底稿',
          assetId: a.id,
          locked: true,
          x: 0,
          y: 0,
          width: action.width,
          height,
          strokeWidth: 0,
        }),
      ],
      proofs: [],
      storyLinks: [],
      story: '',
    }
    if (!blank && project.pages.length >= 100) throw new Error('工程最多容纳 100 页')
    project.pages.splice(project.pages.indexOf(page) + (blank ? 0 : 1), blank ? 1 : 0, next)
    project.activePageId = next.id
    project.selectedId = null
  } else if (action.type === 'draft.cut') {
    const a = project.assets.find((a) => a.id === page.approvedDraft?.assetId)
    if (page.id !== action.pageId || !a || a.sha256 !== page.approvedDraft?.sha256)
      throw new Error('请先确认本页整页底稿')
    const order =
      1 +
      Math.max(0, ...page.layers.filter((l) => l.kind === 'panel').map((l) => l.readingOrder ?? 0))
    page.layers.push(...panelLayers(a, action.frame, action.panelId, order, page))
    project.selectedId = action.panelId
  } else if (action.type === 'draft.adopt') {
    const a = project.assets.find((a) => a.id === action.assetId)
    if (!a?.panelEdit) throw new Error('请选择本格的替换候选')
    const ctx = editContext(project, a.panelEdit)
    if (ctx.page.id !== page.id) throw new Error('请回到候选所属画页')
    if (a.width < Math.ceil(ctx.panel.width) || a.height < Math.ceil(ctx.panel.height))
      throw new Error('返图像素低于格框输出尺寸，请按目标尺寸重新编辑')
    if (ctx.source === 'canvas') {
      const { x, y, width, height, rotation, folderId, id } = ctx.panel
      const image = makeLayer('image', {
        x,
        y,
        width,
        height,
        rotation,
        folderId,
        parentId: id,
        name: 'GPT 单格修订',
        assetId: a.id,
        strokeWidth: 0,
        referenceIds: [...a.panelEdit.referenceIds],
      })
      page.layers.splice(page.layers.findIndex((l) => l.id === ctx.afterId) + 1, 0, image)
      project.selectedId = ctx.panel.id
    } else {
      const im = ctx.page.layers.find(
        (l) => l.id === ctx.frame.imageId && l.kind === 'image' && l.parentId === ctx.panel.id,
      )
      if (!im || isLayerLocked(page.layers, im)) throw new Error('原画稿图层已移除或锁定')
      im.assetId = a.id
      delete im.sourceCrop
      im.name = '已采用 · GPT 单格修订'
      im.referenceIds = [...a.panelEdit.referenceIds]
      project.selectedId = im.id
    }
  } else if (action.type === 'panel.split') {
    applyPanelSplit(page, action)
    project.selectedId = action.newPanelId
  } else if (action.type === 'layer.paste') {
    if (action.sourceProjectId !== project.id) {
      throw new Error('图层剪贴板属于其他工程，请在当前工程重新复制')
    }
    if (!action.layers.some((layer) => layer.id === action.selectedId)) {
      throw new Error('粘贴的选中对象不在图层集合中')
    }
    for (const layer of action.layers) {
      const folder = page.layers.find((entry) => entry.id === layer.folderId)
      if (folder && isLayerLocked(page.layers, folder)) {
        throw new Error('目标文件夹已锁定')
      }
    }
    page.layers.push(...action.layers)
    project.selectedId = action.selectedId
  } else if (action.type === 'layer.add') {
    const folder = page.layers.find((entry) => entry.id === action.layer.folderId)
    if (folder && isLayerLocked(page.layers, folder)) {
      throw new Error('目标文件夹已锁定')
    }
    if (action.placeInPanel) {
      const panel = page.layers.find((l) => l.kind === 'panel' && l.id === action.layer.parentId)
      if (
        !panel ||
        action.layer.kind !== 'image' ||
        isLayerLocked(page.layers, panel) ||
        (action.layer.folderId ?? null) !== (panel.folderId ?? null)
      )
        throw new Error('目标格框不可编辑')
      insertPanelArtwork(page.layers, panel, action.layer)
    } else page.layers.push(action.layer)
    project.selectedId = action.layer.id
  } else if (action.type === 'layer.update') {
    const layer = page.layers.find((entry) => entry.id === action.id)
    if (!layer) {
      throw new Error('图层不存在')
    }
    if (
      isLayerLocked(page.layers, layer) &&
      Object.keys(action.patch).some((key) => key !== 'locked' && key !== 'visible')
    ) {
      throw new Error('请先解锁图层')
    }
    const parent = page.layers.find((entry) => entry.id === layer.folderId)
    if (parent && isLayerLocked(page.layers, parent)) {
      throw new Error('请先解锁所属文件夹')
    }
    Object.assign(layer, action.patch)
  } else if (action.type === 'layer.remove') {
    const layer = page.layers.find((entry) => entry.id === action.id)
    if (!layer || isLayerLocked(page.layers, layer)) {
      throw new Error('图层不存在或已锁定')
    }
    const removedIds = subtreeIds(page.layers, action.id)
    if (page.layers.some((entry) => removedIds.has(entry.id) && entry.locked)) {
      throw new Error('文件夹包含锁定对象，请先解锁')
    }
    page.layers = page.layers.filter((entry) => !removedIds.has(entry.id))
    for (const child of page.layers) {
      remapTailAnchors(child, (id) => (removedIds.has(id) ? undefined : id))
      if (child.parentId && removedIds.has(child.parentId)) {
        delete child.parentId
      }
    }
    project.selectedId = null
  } else if (action.type === 'layer.order') {
    const layer = page.layers.find((entry) => entry.id === action.id)
    if (!layer || isLayerLocked(page.layers, layer)) {
      throw new Error('图层不存在或已锁定')
    }
    const siblings = childrenOf(page.layers, layer.folderId ?? null)
    const index = siblings.findIndex((entry) => entry.id === action.id)
    const target = siblings[index + (action.direction === 'up' ? 1 : -1)]
    if (target) {
      page.layers = moveLayer(
        page.layers,
        layer.id,
        target.id,
        action.direction === 'up' ? 'above' : 'below',
      )
    }
  } else if (action.type === 'layer.move') {
    page.layers = moveLayer(page.layers, action.id, action.targetId, action.placement)
  } else if (action.type === 'layer.ungroup') {
    const group = page.layers.find((entry) => entry.id === action.id && entry.kind === 'group')
    if (!group || isLayerLocked(page.layers, group)) {
      throw new Error('文件夹不存在或已锁定')
    }
    page.layers = orderedLayers(page.layers)
    for (const child of childrenOf(page.layers, group.id)) {
      child.folderId = group.folderId ?? null
      child.visible = group.visible && child.visible
      if (group.draft) child.draft = true
      child.opacity *= group.opacity
    }
    page.layers = page.layers.filter((entry) => entry.id !== group.id)
    project.selectedId = null
  } else if (action.type === 'selection.set') {
    project.selectedId = action.id
  } else if (
    action.type === 'page.add' ||
    action.type === 'page.move' ||
    action.type === 'pages.insert'
  ) {
    let entries: Project['pages']
    if (action.type === 'page.move') {
      const entry = project.pages.find((p) => p.id === action.id)
      if (!entry) throw new Error('要移动的页面不存在')
      if (entry.id === action.anchor.id) throw new Error('不能以自身作为移页目标')
      project.pages.splice(project.pages.indexOf(entry), 1)
      entries = [entry]
    } else {
      entries = action.type === 'page.add' ? [action.page] : action.pages
      project.activePageId = entries[0].id
      project.selectedId = null
    }
    let index = project.pages.length
    if (action.anchor) {
      const anchorId = action.anchor.id
      index = project.pages.findIndex((p) => p.id === anchorId)
      if (index < 0) throw new Error('目标页面不存在')
      if (action.anchor.side === 'use-blank') {
        if (!isBlankPage(project.pages[index]) || entries[0].id !== anchorId)
          throw new Error('只能从原来的空白页开始，请重新选择插入位置')
        project.pages.splice(index, 1)
      }
      if (action.anchor.side === 'after') index += 1
    }
    if (entries.length + project.pages.length > 100) throw new Error('工程最多容纳 100 页')
    project.pages.splice(index, 0, ...entries)
  } else if (action.type === 'page.select') {
    project.activePageId = action.id
    project.selectedId = action.layerId ?? null
  } else if (action.type === 'continuity.set') {
    const targetPage = project.pages.find((p) => p.id === action.pageId)
    const target = targetPage?.layers.find((l) => l.kind === 'panel' && l.id === action.id)
    if (!target || !targetPage || isLayerLocked(targetPage.layers, target))
      throw new Error('目标画格不存在或已锁定')
    const review = action.review
    if (review) {
      const source = project.pages
        .find((p) => p.id === review.sourcePageId)
        ?.layers.find((l) => l.kind === 'panel' && l.id === review.sourceId)
      if (!source || source.id === target.id) throw new Error('请选择其他画格作为接戏参考')
      if (!alignShots(review.sourcePoints, review.targetPoints, source, target))
        throw new Error('两个对齐点至少要相隔两个像素')
      target.continuityReview = review
    } else delete target.continuityReview
  } else if (action.type === 'story.link.set' || action.type === 'story.link.remove') {
    const targetPage = project.pages.find((p) => p.id === action.pageId)
    if (!targetPage) throw new Error('原文所在画页已移除')
    const id = action.type === 'story.link.set' ? action.link.id : action.id
    const links = (targetPage.storyLinks ?? []).filter((l) => l.id !== id)
    if (action.type === 'story.link.set') {
      const issue = storyLinkIssue(targetPage, action.link)
      if (issue) throw new Error(issue)
      if (action.link.mode === 'visual' && !/^[0-9a-f]{64}$/.test(action.link.snapshot))
        throw new Error('请等待实际画格预览')
      links.push(action.link)
    }
    targetPage.storyLinks = links
  } else if (action.type === 'proof.set' || action.type === 'proof.remove') {
    if (page.id !== action.pageId) throw new Error('页面已切换，请重新核对')
    const id = action.type === 'proof.set' ? action.proof.id : action.id
    const proofs = (page.proofs ?? []).filter((proof) => proof.id !== id)
    if (action.type === 'proof.set') {
      const p = action.proof
      const f = p.feature
      const issue = featureIssue(p, f ? featureTargets(page, project.assets) : [], page)
      if (issue) throw new Error(issue)
      if (
        f &&
        proofs.some(
          (other) =>
            other.referenceId === p.referenceId &&
            other.feature &&
            featureKey(other.feature.view.id, other.feature.panelId) ===
              featureKey(f.view.id, f.panelId),
        )
      )
        throw new Error('此画格已有这项特征记录，请打开原记录更新')
      proofs.push(p)
    }
    page.proofs = proofs
  } else if (action.type === 'page.update') {
    Object.assign(page, action.patch)
  } else if (action.type === 'lettering.edit') {
    const target = project.pages.find((p) => p.id === action.pageId)
    const layer = target?.layers.find((l) => l.id === action.id)
    if (!target || !layer || !['text', 'balloon'].includes(layer.kind))
      throw new Error('成页文字已移除')
    if (isLayerLocked(target.layers, layer)) throw new Error('请先解锁图层')
    const parts = letteringParts(layer)
    const previousDesign = speakerDesign(layer, project.assets)
    if (
      JSON.stringify(parts) !== JSON.stringify(action.before.parts) ||
      speakerName(layer) !== action.before.speaker ||
      (action.before.design !== undefined && previousDesign !== action.before.design) ||
      (layer.readingOrder ?? null) !== action.before.order
    )
      throw new Error('这条文字已修改，请重新读取')
    if (action.after.parts.length !== parts.length) throw new Error('气泡分瓣已变化')
    const nextDesign = action.after.design
    if (nextDesign !== undefined && nextDesign !== previousDesign) {
      if (nextDesign && !project.assets.some((a) => a.id === nextDesign && a.kind === 'character'))
        throw new Error('人物设计稿不存在')
      layer.referenceIds = layer.referenceIds.filter((id) => id !== previousDesign)
      if (nextDesign && !layer.referenceIds.includes(nextDesign))
        layer.referenceIds.push(nextDesign)
      layer.speakerDesignId = nextDesign
    }
    if (
      nextDesign &&
      layer.speakerDesignId === undefined &&
      action.after.speaker !== action.before.speaker
    )
      layer.speakerDesignId = nextDesign
    layer.text = action.after.parts[0]
    layer.lobes?.forEach((l, i) => {
      l.text = action.after.parts[i + 1]
    })
    if (action.after.speaker !== action.before.speaker) layer.speaker = action.after.speaker
    if (action.after.order !== action.before.order) layer.readingOrder = action.after.order
  } else if (action.type === 'project.binding') {
    project.binding = { ...action.binding }
  } else if (action.type === 'project.rename') {
    project.name = action.name
  } else if (action.type === 'asset.view.set' || action.type === 'asset.view.remove') {
    const asset = project.assets.find((a) => a.id === action.id)
    if (!asset) throw new Error('素材不存在')
    const id = action.type === 'asset.view.set' ? action.view.id : action.viewId
    const views = (asset.referenceViews ?? []).filter((v) => v.id !== id)
    if (action.type === 'asset.view.set') views.push(action.view)
    asset.referenceViews = views
  } else if (action.type === 'asset.update') {
    const asset = project.assets.find((entry) => entry.id === action.id)
    if (!asset) {
      throw new Error('素材不存在')
    }
    if (action.patch.adopted) {
      // Older precise inpainting results were imported as one-item families.
      // Join the recorded original only on adoption, preserving existing version sets.
      if (
        asset.familyId === asset.id &&
        !project.assets.some((a) => a.id !== asset.id && a.familyId === asset.id)
      ) {
        const sourceId = project.generations.find(
          (g) => g.status === 'succeeded' && g.resultAssetId === asset.id,
        )?.input.sourceAssetId
        const source = project.assets.find((a) => a.id === sourceId)
        if (source && source.id !== asset.id) {
          asset.familyId = source.familyId
          asset.version =
            1 +
            Math.max(
              ...project.assets
                .filter((a) => a.id !== asset.id && a.familyId === source.familyId)
                .map((a) => a.version),
            )
        }
      }
      const members = new Set(
        project.assets.filter((a) => a.familyId === asset.familyId).map((a) => a.id),
      )
      for (const p of project.pages)
        for (const l of p.layers) {
          if (l.screenPhoto?.follow && members.has(l.screenPhoto.assetId))
            l.screenPhoto.assetId = asset.id
          if (l.followArtVersion && l.assetId && members.has(l.assetId) && l.assetId !== asset.id) {
            l.imageVersions = [...new Set([...(l.imageVersions ?? []), l.assetId])]
              .filter((id) => id !== asset.id)
              .slice(-50)
            l.assetId = asset.id
          }
        }
      for (const sibling of project.assets.filter((entry) => entry.familyId === asset.familyId)) {
        sibling.adopted = false
      }
    }
    Object.assign(asset, action.patch)
  } else {
    throw new Error('历史操作由宿主管理')
  }
  validateProject(project)
  const affected =
    action.type === 'asset.update' || action.type === 'pages.insert' || action.type === 'page.add'
      ? project.pages
      : [page]
  for (const p of affected) {
    p.layers = p.layers.map((l) => anchoredLayer(p, project.assets, l))
  }
  page.layers = orderedLayers(page.layers)
  project.revision += 1
  project.updatedAt = new Date().toISOString()
  return project
}
