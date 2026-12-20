/** 在工程副本上应用已经校验的编辑动作，协调画页、图层、素材和画布之间的引用关系。 */
import { boardItemPatchSchema } from '@/shared/schema/board'
import { maxPageVersions, type Project } from '@/shared/schema/project'
import type { Reviewer } from '@/shared/schema/review'
import {
  cardImageId,
  compositionSize,
  isAnnotationCard,
  allBoardItems,
  generatedCardHeight,
  allBoards,
  findCanvasBoard,
  freezeRemovedBlocking,
  isGenerationCard,
} from '@/shared/board/element'
import { newStoryboardPage, layoutDividers, moveDivider } from '@/shared/storyboard'
import { reframedMask } from '@/shared/artwork/breakout'
import { editGroup, syncBoardGroups } from '@/shared/board/board-groups'
import { syncSpeakerStyle } from '@/shared/lettering/manga-fonts'
import { insertCardLayer } from '@/shared/board/card-layer'
import { panelLayers, editContext, isReference } from '@/shared/script/draft-studio'
import {
  linkedScriptPosition,
  resolveStoryAnchor,
  storyLinkIssue,
  updateStory,
} from '@/shared/script/story-links'
import { reconcileScript } from '@/shared/script/script-reconcile'
import {
  featureIssue,
  featureTargets,
  featureKey,
  visiblePrintLayers,
} from '@/shared/asset/design-features'
import { alignShots } from '@/shared/review/continuity'
import { anchoredLayer, remapTailAnchors } from '@/shared/lettering/tail-anchor'
import {
  alignedPatches,
  childrenOf,
  insertPanelArtwork,
  isLayerLocked,
  moveLayer,
  orderedLayers,
  subtreeIds,
  translateLayers,
  translationTargets,
} from '@/shared/layer/layers'
import {
  letteringBlocks,
  letteringParts,
  speakerDesign,
  speakerName,
} from '@/shared/lettering/dialogue'
import { applyImageAction } from '@/shared/artwork/region-actions'
import { placeSpread } from '@/shared/book/book-spreads'
import { adjustGutter } from '@/shared/panel/shared-gutter'
import { mergeBalloons } from '@/shared/lettering/balloon-geometry'
import { startTransform, transformedLayers } from '@/shared/layer/free-transform'
import { applyPanelSplit, applyTemplate } from '@/shared/panel/panel-actions'
import { refreshPanelReviews } from '@/shared/review/panel-review'
import { changeReview, linkNewReviews, reviewTarget } from '@/shared/review/page-review'
import { refreshPageReviews } from '@/shared/review/review-context'
import {
  adoptVariant,
  assignCandidate,
  makeCandidate,
  duplicateVariant,
  removePage,
  withdrawPage,
} from '@/shared/book/page-variants'
import {
  bindPageHome,
  organizePageBoards,
  pageSlot,
  placeVariant,
  syncWorkspaceLinks,
} from '@/shared/book/page-workspaces'
import { checkPortalTarget } from '@/shared/board/board-portals'
import { annotationRevisionSlot } from '@/shared/board/canvas-panel'

import { UserIssue } from './outcome'
import {
  activePage,
  pageVariants,
  isBlankPage,
  makeLayer,
  validateProject,
  type Action,
} from './model'

export type BoardEditStep = Extract<Action, { type: 'board.edit' }>['actions'][number]

// 草稿由调用者持有，校验、历史和持久化由外层事务统一处理。
/**
 * 在画布草稿上应用单步编辑，并核对操作人和目标画布。
 * @example applyBoardEditStep({ draft, step, boardId, reviewer })
 */
export const applyBoardEditStep = ({
  draft,
  step,
  boardId,
  reviewer = 'human',
}: {
  draft: Project
  step: BoardEditStep
  boardId?: string
  reviewer?: Reviewer
}) => {
  const edit = structuredClone(step)
  const board = findCanvasBoard(draft, boardId)
  if (boardId && !board) {
    throw new UserIssue('画布不存在')
  }
  const items = board?.items ?? []
  if (edit.type === 'board.storyboard.add')
    return mutate({
      project: draft,
      action: { ...edit, boardId },
      updatedAt: draft.updatedAt,
      reviewer,
    })
  if (edit.type === 'board.item.add') {
    const item = edit.item
    if (
      item.kind === 'page' &&
      !items.some((entry) => entry.kind === 'page' && entry.pageId === item.pageId)
    ) {
      throw new UserIssue('无法在当前画布添加此元素')
    }
    return mutate({
      project: draft,
      action: { ...edit, boardId },
      updatedAt: draft.updatedAt,
      reviewer,
    })
  }
  if (edit.type === 'board.item.update' || edit.type === 'board.item.remove') {
    if (!items.some((item) => item.id === edit.id)) {
      throw new UserIssue('只能修改当前画布的元素')
    }
    return mutate({
      project: draft,
      action: { ...edit, boardId },
      updatedAt: draft.updatedAt,
      reviewer,
    })
  }
  if (!edit.pageId || !items.some((item) => item.kind === 'page' && item.pageId === edit.pageId)) {
    throw new UserIssue('只能修改当前画布内构图的图层')
  }
  return mutate({ project: draft, action: edit, updatedAt: draft.updatedAt })
}

const editsCamera = (action: Action): boolean => {
  if (action.type === 'board.edit') return action.actions.some(editsCamera)
  if (action.type === 'board.item.update') {
    const patch = action.patch
    return !!(patch.lens || patch.setup || patch.layout || 'blocking' in patch)
  }
  return action.type === 'board.item.remove' || action.type === 'board.remove'
}

/**
 * 校验并应用一次工程动作，生成更新后的工程内容。
 * @example const next = applyAction({ input, action, updatedAt, reviewer })
 */
export const applyAction = ({
  input,
  action,
  updatedAt = input.updatedAt,
  reviewer = 'human',
}: {
  input: Project
  action: Action
  updatedAt?: string
  reviewer?: Reviewer
}): Project => {
  const project: Project = structuredClone(input)
  const reviewPages = new Set<string>()
  if (action.type === 'board.edit') {
    const pages = new Set<Project['pages'][number]>()
    for (const edit of action.actions) {
      const page = applyBoardEditStep({
        draft: project,
        step: edit,
        boardId: action.boardId,
        reviewer,
      })
      if (!edit.type.startsWith('board.')) {
        reviewPages.add(page.id)
      }
      if (
        !edit.type.startsWith('board.') &&
        !(edit.type === 'panel.apply-template' && edit.mode !== 'remap')
      ) {
        pages.add(page)
      }
    }
    syncWorkspaceLinks(project)
    syncBoardGroups({ project, previous: input })
    validateProject(project)
    for (const page of pages) {
      page.layers = orderedLayers(page.layers.map((l) => anchoredLayer(page, project.assets, l)))
    }
  } else if (action.type === 'lettering.batch') {
    for (const edit of action.edits) {
      if (edit.type === 'lettering.edit' || edit.type === 'story.edit') {
        reviewPages.add(edit.pageId)
      }
      if (edit.type === 'story.edit') {
        const target = project.pages.find((page) => page.id === edit.pageId)
        if (!target || (target.story ?? '') !== edit.before) {
          throw new UserIssue('「' + edit.name + '」的剧本已变化，请核对草稿')
        }
        updateStory(target, edit.after)
      } else {
        mutate({ project, action: edit, updatedAt })
      }
    }
    validateProject(project)
  } else {
    let editedPage
    if (action.type === 'story.place' || action.type === 'story.place-batch') {
      const target = project.pages.find((page) => page.id === action.pageId)
      if (!target) {
        throw new UserIssue('原文所在画页已移除')
      }
      const entries = action.type === 'story.place' ? [action] : action.entries
      const source = target.story ?? ''
      const ids = new Set(target.layers.map((l) => l.id))
      const linkIds = new Set(target.storyLinks?.map((l) => l.id))
      const offsets = new Set<number>()
      for (const { layer, link } of entries) {
        const panel = target.layers.find((l) => l.id === layer.parentId && l.kind === 'panel')
        if (!panel || isLayerLocked(target.layers, panel)) {
          throw new UserIssue('请选择未锁定的漫画格')
        }
        if (
          link.targetId !== layer.id ||
          link.mode !== 'literal' ||
          !['balloon', 'text'].includes(layer.kind) ||
          linkIds.has(link.id)
        ) {
          throw new UserIssue('请重新选择剧本原句')
        }
        linkIds.add(link.id)
        const at = resolveStoryAnchor(source, link.anchor)
        if (at < 0) {
          throw new UserIssue('原文已改，请重新选择台词')
        }
        if (offsets.has(at)) {
          throw new UserIssue('同一句台词不能重复上页')
        }
        offsets.add(at)
      }
      target.storyLinks = (target.storyLinks ?? []).filter((link) => {
        if (link.mode === 'visual' || !offsets.has(linkedScriptPosition(target, link))) return true
        if (ids.has(link.targetId)) {
          throw new UserIssue('这段原文已上页')
        }
        return false
      })
      for (const { layer, link } of entries) {
        mutate({ project, action: { type: 'layer.add', pageId: target.id, layer }, updatedAt })
        mutate({ project, action: { type: 'story.link.set', pageId: target.id, link }, updatedAt })
      }
      editedPage = target
    } else {
      editedPage = mutate({ project, action, updatedAt, reviewer })
    }
    if (action.type.startsWith('page') || action.type.startsWith('board.')) {
      syncWorkspaceLinks(project)
    }
    syncBoardGroups({
      project,
      previous: input,
      isMembershipPreserved:
        action.type === 'board.group' || action.type === 'board.organize-pages',
    })
    validateProject(project)
    if (
      !action.type.startsWith('board.') &&
      action.type !== 'selection.set' &&
      action.type !== 'page.select'
    ) {
      reviewPages.add(editedPage.id)
    }
    if (
      action.type === 'dialogue.sync-speaker-style' ||
      action.type === 'asset.update' ||
      action.type === 'project.binding'
    ) {
      for (const page of project.pages) {
        reviewPages.add(page.id)
      }
    }
    if (
      !action.type.startsWith('board.') &&
      action.type !== 'selection.set' &&
      action.type !== 'page.select' &&
      !(action.type === 'panel.apply-template' && action.mode !== 'remap')
    ) {
      const affected =
        action.type === 'asset.update' || action.type === 'pages.insert'
          ? project.pages
          : [editedPage]
      for (const p of affected) {
        p.layers = p.layers.map((l) => anchoredLayer(p, project.assets, l))
      }
      editedPage.layers = orderedLayers(editedPage.layers)
    }
  }
  if (editsCamera(action)) {
    for (const page of input.pages) {
      if (page.storyboard && page.layers.some((layer) => layer.storyboardShot)) {
        reviewPages.add(page.id)
      }
    }
  }
  if (reviewPages.size) {
    refreshPanelReviews(input, project, reviewPages)
  }
  if (
    action.type.startsWith('board.') ||
    action.type === 'page.add' ||
    action.type === 'pages.insert'
  ) {
    for (const board of allBoards(project)) {
      linkNewReviews(board)
    }
  }
  if (reviewPages.size || action.type.startsWith('page')) {
    refreshPageReviews(input, project, reviewPages)
  }
  project.revision += 1
  project.updatedAt = updatedAt
  return project
}

const mutate = ({
  project,
  action,
  updatedAt,
  reviewer = 'human',
}: {
  project: Project
  action: Exclude<
    Action,
    { type: 'board.edit' | 'lettering.batch' | 'story.place' | 'story.place-batch' }
  >
  updatedAt: string
  reviewer?: Reviewer
}): Project['pages'][number] => {
  // 确认底稿会创建新页，校样动作通过页面编号核对当前页是否仍匹配。
  let targetId: string | undefined
  if (action.type === 'page.duplicate-variant') {
    targetId = action.sourcePageId
  } else if (
    'pageId' in action &&
    action.type !== 'draft.confirm' &&
    action.type !== 'proof.set' &&
    action.type !== 'proof.remove'
  ) {
    targetId = action.pageId
  }
  const page = targetId ? project.pages.find((p) => p.id === targetId) : activePage(project)
  if (!page) {
    throw new UserIssue('目标画页不存在')
  }
  const isEditingActivePage = page.id === project.activePageId
  let editedPage = page
  if (
    action.type === 'region.to-panel' ||
    action.type === 'region.set' ||
    action.type === 'region.remove' ||
    action.type === 'layer.extract' ||
    action.type === 'image.patch' ||
    action.type === 'image.replace'
  ) {
    const selection = applyImageAction(project, page, action)
    if (isEditingActivePage && selection) {
      project.selectedId = selection
    }
  } else if (
    action.type === 'board.annotation.edit-draft' ||
    action.type === 'board.annotation.remove-draft'
  ) {
    const card = allBoardItems(project).find((c) => c.id === action.cardId)
    if (!card || !isAnnotationCard(card)) {
      throw new UserIssue('图片卡已移除')
    }
    const draft = card.annotations?.find((a) => a.id === action.annotationId)
    if (
      !draft?.cardSource ||
      draft.status !== 'draft' ||
      draft.candidateAssetIds.length ||
      draft.adoptedAssetId
    ) {
      throw new UserIssue('只能修改或删除尚未提交的卡片批注')
    }
    if (action.type === 'board.annotation.remove-draft') {
      card.annotations = card.annotations?.filter((a) => a.id !== draft.id)
    } else {
      // 原图、裁片和已排队任务的元数据必须保持原样。
      const { prompt, references, mode, region } = structuredClone(action.patch)
      draft.prompt = prompt
      draft.references = references
      draft.mode = mode
      draft.region = region
      draft.updatedAt = updatedAt
    }
  } else if (action.type === 'board.annotation.add' || action.type === 'board.annotation.adopt') {
    const card = allBoardItems(project).find((c) => c.id === action.cardId)
    if (!card || !isAnnotationCard(card)) {
      throw new UserIssue('图片卡已移除')
    }
    if (action.type === 'board.annotation.add') {
      const a = structuredClone(action.annotation)
      const source = project.assets.find((s) => s.id === cardImageId(card))
      const view =
        card.kind === 'image'
          ? source?.referenceViews?.find((v) => v.id === card.viewId)
          : undefined
      if (
        !source ||
        source.id !== a.cardSource?.assetId ||
        a.cardSource.view?.id !== view?.id ||
        (['left', 'top', 'width', 'height'] as const).some(
          (k) => a.cardSource?.view?.[k] !== view?.[k],
        )
      ) {
        throw new UserIssue('展示版本已改变，请重新标注')
      }
      a.cardSource = { assetId: source.id, view }
      a.sourceSnapshotAssetId = source.id
      a.status = 'draft'
      a.panelId = null
      a.candidateAssetIds = []
      ;(card.annotations ??= []).push(a)
    } else {
      const a = card.annotations?.find((a) => a.id === action.annotationId)
      const result = project.assets.find((s) => s.id === action.assetId)
      if (
        !a?.cardSource ||
        !result ||
        !a.candidateAssetIds.includes(result.id) ||
        result.annotationResult?.annotationId !== a.id
      ) {
        throw new UserIssue('请选择本卡片的批注候选')
      }
      if (card.kind === 'image') {
        card.assetId = result.id
        card.viewId = a.cardSource.view?.id
      } else {
        if (action.switchDisplay) {
          card.displayedAssetId = result.id
          card.height = generatedCardHeight(card.width, result)
        }
        const ids = [...new Set([...card.runAssetIds.filter((id) => id !== result.id), result.id])]
        if (ids.length > 50) {
          ids.splice(
            ids.findIndex((id) => id !== card.displayedAssetId),
            1,
          )
        }
        card.runAssetIds = ids
      }
      a.status = 'adopted'
      a.adoptedAssetId = result.id
      a.updatedAt = updatedAt
    }
  } else if (action.type === 'board.group') {
    if (!action.boardId) {
      project.board ??= { items: [] }
    }
    const board = findCanvasBoard(project, action.boardId)
    if (!board) {
      throw new UserIssue('画布不存在')
    }
    editGroup(board, action.edit)
  } else if (action.type === 'board.organize-pages') {
    organizePageBoards(project, action.pageIds)
  } else if (action.type === 'board.add') {
    project.boards ??= []
    project.boards.push({ id: action.id, name: action.name, items: [] })
  } else if (action.type === 'board.remove') {
    const boards = project.boards
    const index = boards?.findIndex((board) => board.id === action.boardId) ?? -1
    if (!boards || index < 0) {
      throw new UserIssue('画布不存在')
    }
    const [removed] = boards.splice(index, 1)
    freezeRemovedBlocking(project, removed.items)
  } else if (action.type === 'board.place-spread') {
    if (!action.boardId) {
      project.board ??= { items: [] }
    }
    const board = findCanvasBoard(project, action.boardId)
    if (!board) {
      throw new UserIssue('画布不存在')
    }
    placeSpread({ project, items: board.items, pageIds: action.pageIds, newIds: action.newItemIds })
  } else if (action.type === 'board.scene.add') {
    project.stageModels ??= []
    if (project.stageModels.some((m) => m.id === action.model.id)) {
      throw new UserIssue('这个场景已经在素材中')
    }
    project.stageModels.push(structuredClone(action.model))
  } else if (action.type === 'board.scene.remove') {
    const index = project.stageModels?.findIndex((m) => m.id === action.modelId) ?? -1
    if (!project.stageModels || index < 0) {
      throw new UserIssue('未找到该场景')
    }
    project.stageModels.splice(index, 1)
  } else if (action.type === 'board.storyboard.add') {
    const { id, boardId, x, y, z, sourceCardId, newPageId, newPanelIds } = action
    const source = sourceCardId
      ? findCanvasBoard(project, boardId)?.items.find((item) => item.id === sourceCardId)
      : undefined
    const base =
      source?.kind === 'page' ? project.pages.find((p) => p.id === source.pageId) : undefined
    if (sourceCardId && !base) {
      throw new UserIssue('来源构图不在当前画布')
    }
    const storyboard = newStoryboardPage(base, { pageId: newPageId, panelIds: newPanelIds })
    if (action.name) {
      storyboard.name = action.name
    }
    // 与手动创建共用独立且未激活的草稿，禁止预填已确认画稿、批注、镜头或文字。
    editedPage = mutate({
      project,
      action: {
        type: 'page.add',
        page: storyboard,
        draftOf: 'standalone',
        activate: false,
        boardPlacement: {
          id,
          boardId,
          x,
          y,
          z,
          ...compositionSize(storyboard.width, storyboard.height),
        },
      },
      updatedAt,
      reviewer,
    })
  } else if (action.type === 'board.rename' || action.type === 'board.item.add') {
    if (!action.boardId) {
      project.board ??= { items: [] }
    }
    const board = findCanvasBoard(project, action.boardId)
    if (!board) {
      throw new UserIssue('画布不存在')
    }
    if (action.type === 'board.rename') {
      board.name = action.name
      if (action.group === null) {
        delete board.group
      } else if (action.group !== undefined) {
        board.group = action.group
      }
    } else {
      const item = structuredClone(action.item)
      if (item.kind === 'portal') {
        checkPortalTarget(project, board, item.target)
      }
      if (item.kind === 'review') {
        if (item.review.pageId && !reviewTarget(board, item.review.pageId)) {
          throw new UserIssue('验收单只能关联当前画布中的构图')
        }
        // 复制和助手提案创建的验收单都必须重新确认，禁止继承通过状态。
        delete item.review.checks
      }
      if (item.kind === 'nai-v5' || item.kind === 'gpt-image') {
        item.status = 'idle'
        delete item.errorMessage
      }
      if (isAnnotationCard(item)) {
        delete item.annotations
      }
      board.items.push(item)
    }
  } else if (action.type === 'board.item.update' || action.type === 'board.item.remove') {
    const owner = action.boardId
      ? findCanvasBoard(project, action.boardId)
      : allBoards(project).find((board) => board.items.some((item) => item.id === action.id))
    const items = owner?.items
    const index = items?.findIndex((item) => item.id === action.id) ?? -1
    if (!items || index < 0) {
      throw new UserIssue('工作板卡片不存在')
    }
    if (
      items[index].locked &&
      (action.type === 'board.item.remove' ||
        action.patch.locked !== false ||
        Object.keys(action.patch).length !== 1)
    ) {
      throw new UserIssue('请先解锁画布元素')
    }
    if (action.type === 'board.item.remove') {
      freezeRemovedBlocking(project, items.splice(index, 1))
    } else {
      const item = items[index]
      const patch = boardItemPatchSchema.parse(action.patch)
      if (patch.target && owner) {
        checkPortalTarget(project, owner, patch.target)
      }
      if (
        ('recipe' in patch && item.kind !== 'nai-v5') ||
        (('layout' in patch || 'previous' in patch) && item.kind !== 'blocking') ||
        (('lens' in patch || 'setup' in patch) && item.kind !== 'camera') ||
        ('blocking' in patch && !isGenerationCard(item) && item.kind !== 'camera') ||
        ('target' in patch && item.kind !== 'portal') ||
        ('review' in patch && item.kind !== 'review') ||
        ('gptRecipe' in patch && item.kind !== 'gpt-image') ||
        (('targetPanel' in patch || 'displayedAssetId' in patch) &&
          item.kind !== 'nai-v5' &&
          item.kind !== 'gpt-image') ||
        (('assetId' in patch || 'viewId' in patch) && item.kind !== 'image') ||
        (('text' in patch || 'note' in patch) && item.kind !== 'text')
      ) {
        throw new UserIssue('此工作板卡片不支持该属性')
      }
      const { gptRecipe, blocking, previous, review, ...fields } = structuredClone(patch)
      if (review && item.kind === 'review' && owner) {
        item.review = changeReview({
          board: owner,
          current: item.review,
          patch: review,
          by: reviewer,
        })
      }
      if (previous !== undefined && item.kind === 'blocking') {
        if (previous === null) {
          delete item.previous
        } else {
          item.previous = previous
        }
      }
      if (blocking !== undefined && (isGenerationCard(item) || item.kind === 'camera')) {
        if (isGenerationCard(item) && (item.status === 'queued' || item.status === 'running')) {
          throw new UserIssue('节点正在生图，稍后再调整站位连线')
        }
        if (blocking === null) {
          delete item.blocking
        } else {
          item.blocking = blocking
        }
      }
      if (gptRecipe && item.kind === 'gpt-image') {
        Object.assign(item.recipe, gptRecipe)
      }
      Object.assign(item, fields)
    }
  } else if (action.type === 'annotation.add') {
    page.annotations ??= []
    const added = structuredClone(action.annotation)
    if (added.status === 'queued' || added.status === 'running') {
      added.status = 'draft'
      delete added.latestJobId
    }
    page.annotations.push(added)
  } else if (
    action.type === 'annotation.update' ||
    action.type === 'annotation.remove' ||
    action.type === 'annotation.adopt'
  ) {
    const id = action.type === 'annotation.adopt' ? action.annotationId : action.id
    const annotation = page.annotations?.find((a) => a.id === id)
    if (!annotation) {
      throw new UserIssue('批注不存在')
    }
    if (action.type === 'annotation.update') {
      const patch = structuredClone(action.patch)
      if (patch.status === 'queued' || patch.status === 'running') {
        throw new UserIssue('请通过任务队列推送批注，不能直接修改运行状态')
      }
      const isPanelChanged = patch.panelId !== undefined && patch.panelId !== annotation.panelId
      Object.assign(annotation, patch)
      if (patch.preserve === '') {
        delete annotation.preserve
      }
      if (isPanelChanged) {
        annotation.candidateAssetIds = []
        delete annotation.sourceSnapshotAssetId
        delete annotation.adoptedAssetId
        delete annotation.latestJobId
        delete annotation.errorMessage
        annotation.status = 'draft'
      }
    } else if (action.type === 'annotation.remove') {
      page.annotations = page.annotations?.filter((a) => a.id !== id)
    } else {
      const panel = page.layers.find((l) => l.kind === 'panel' && l.id === annotation.panelId)
      if (!panel || isLayerLocked(page.layers, panel)) {
        throw new UserIssue('目标格框不存在或已锁定')
      }
      if (
        !annotation.candidateAssetIds.includes(action.assetId) ||
        !project.assets.some((a) => a.id === action.assetId)
      ) {
        throw new UserIssue('请选择此批注的候选素材')
      }
      const { x, y, width, height, rotation, folderId } = panel
      const image = makeLayer('image', {
        x,
        y,
        width,
        height,
        rotation,
        folderId,
        ...(action.newLayerId ? { id: action.newLayerId } : {}),
        parentId: panel.id,
        name: 'GPT 批注修订 #' + annotation.index,
        grayscale: true,
        assetId: action.assetId,
        strokeWidth: 0,
        referenceIds: [...new Set(annotation.references.map((r) => r.assetId))],
      })
      const afterId = annotationRevisionSlot(page, panel)
      page.layers = orderedLayers(page.layers)
      page.layers.splice(page.layers.findIndex((l) => l.id === afterId) + 1, 0, image)
      annotation.status = 'adopted'
      annotation.adoptedAssetId = action.assetId
      annotation.updatedAt = updatedAt
    }
  } else if (action.type === 'panel.bind-design') {
    const targetPage = project.pages.find((p) => p.id === action.pageId)
    const panel =
      targetPage &&
      visiblePrintLayers(targetPage).find((l) => l.kind === 'panel' && l.id === action.panelId)
    const reference = project.assets.find((a) => a.id === action.referenceId)
    if (!targetPage || !panel || isLayerLocked(targetPage.layers, panel)) {
      throw new UserIssue('请选择可编辑的出稿画格')
    }
    if (
      !reference ||
      reference.kind === 'artwork' ||
      !reference.referenceViews?.some((v) => v.requirement)
    ) {
      throw new UserIssue('请选择有必核特征的设计稿')
    }
    if (!featureTargets(targetPage, [reference]).some((t) => t.panel?.id === panel.id)) {
      if (panel.referenceIds.length >= 30) {
        throw new UserIssue('本格设计稿引用已满')
      }
      panel.referenceIds.push(reference.id)
    }
  } else if (action.type === 'draft.confirm') {
    const a = project.assets.find((a) => a.id === action.assetId)
    const style = project.assets.find((a) => a.id === action.styleId)
    if (
      !a ||
      (action.styleId && (!style || style.kind !== 'style' || !isReference(project, style)))
    ) {
      throw new UserIssue('底稿或画风参考不存在')
    }
    if (a.draftRejected) {
      throw new UserIssue('请先将退回底稿恢复为待审')
    }
    const height = Math.round((action.width * a.height) / a.width)
    if (height < 256 || height > 6000) {
      throw new UserIssue('按底稿比例换算后的页面高度须为 256 至 6000 px')
    }
    const isBlank = isBlankPage(page)
    const approved = {
      assetId: a.id,
      sha256: a.sha256,
      confirmedAt: action.confirmedAt,
      styleId: action.styleId,
      toneLpi: action.toneLpi,
    }
    const next = {
      ...page,
      id: isBlank ? page.id : action.pageId,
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
      annotations: undefined,
      proofs: [],
      storyLinks: [],
      story: '',
    }
    if (!isBlank && project.pages.length >= maxPageVersions) {
      throw new UserIssue(`工程最多保留 ${maxPageVersions} 个页面版本`)
    }
    if (!isBlank) {
      delete next.adopted
      delete next.variantGroupId
      delete next.chapter
      delete next.spread
    }
    project.pages.splice(project.pages.indexOf(page) + (isBlank ? 0 : 1), isBlank ? 1 : 0, next)
    project.activePageId = next.id
    project.selectedId = null
    if (next.adopted !== false) {
      organizePageBoards(project, [next.id])
    }
  } else if (action.type === 'draft.cut') {
    const a = project.assets.find((a) => a.id === page.approvedDraft?.assetId)
    if (!a || a.sha256 !== page.approvedDraft?.sha256) {
      throw new UserIssue('请先确认本页整页底稿')
    }
    const order =
      1 +
      Math.max(0, ...page.layers.filter((l) => l.kind === 'panel').map((l) => l.readingOrder ?? 0))
    page.layers.push(
      ...panelLayers({ asset: a, frame: action.frame, id: action.panelId, order, page }),
    )
    if (isEditingActivePage) {
      project.selectedId = action.panelId
    }
  } else if (action.type === 'draft.adopt') {
    const a = project.assets.find((a) => a.id === action.assetId)
    if (!a?.panelEdit) {
      throw new UserIssue('请选择本格的替换候选')
    }
    const ctx = editContext(project, a.panelEdit)
    if (ctx.page.id !== page.id) {
      throw new UserIssue('请回到候选所属画页')
    }
    if (a.width < Math.ceil(ctx.panel.width) || a.height < Math.ceil(ctx.panel.height)) {
      throw new UserIssue('返图像素低于格框输出尺寸，请按目标尺寸重新编辑')
    }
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
        grayscale: true,
        assetId: a.id,
        strokeWidth: 0,
        referenceIds: [...a.panelEdit.referenceIds],
      })
      page.layers.splice(page.layers.findIndex((l) => l.id === ctx.afterId) + 1, 0, image)
      if (isEditingActivePage) {
        project.selectedId = ctx.panel.id
      }
    } else {
      const im = ctx.page.layers.find(
        (l) => l.id === ctx.frame.imageId && l.kind === 'image' && l.parentId === ctx.panel.id,
      )
      if (!im || isLayerLocked(page.layers, im)) {
        throw new UserIssue('原画稿图层已移除或锁定')
      }
      im.assetId = a.id
      delete im.sourceCrop
      im.name = '已采用 · GPT 单格修订'
      im.referenceIds = [...a.panelEdit.referenceIds]
      if (isEditingActivePage) {
        project.selectedId = im.id
      }
    }
  } else if (action.type === 'panel.apply-template') {
    const id = applyTemplate(page, action)
    if (isEditingActivePage) {
      project.selectedId = id
    }
  } else if (action.type === 'panel.adjust-layout') {
    if (!page.storyboard) {
      throw new UserIssue('仅分镜稿支持调整版式')
    }
    const divider = layoutDividers(page.layers).find((line) =>
      line.edges.some((edge) => edge.panelId === action.panelId && edge.index === action.edge),
    )
    if (!divider) {
      throw new UserIssue('格线已变化，请重新选择', 'PROJECT_CHANGED')
    }
    page.layers = moveDivider({
      layers: page.layers,
      divider,
      handle: action.handle,
      delta: action.delta,
      only: action.solo ? action.panelId : undefined,
    })
  } else if (action.type === 'panel.adjust-gutter') {
    page.layers = adjustGutter({
      layers: page.layers,
      before: action.before,
      after: action.after,
      axis: action.axis,
      delta: action.delta,
    })
  } else if (action.type === 'dialogue.sync-speaker-style') {
    const source = page.layers.find((l) => l.id === action.id)
    if (!source) {
      throw new UserIssue('对白不存在')
    }
    syncSpeakerStyle(project, source)
  } else if (action.type === 'balloon.merge') {
    mergeBalloons(page, action.id, action.otherId)
    if (isEditingActivePage) {
      project.selectedId = action.otherId
    }
  } else if (action.type === 'panel.split') {
    applyPanelSplit(page, action)
    if (isEditingActivePage) {
      project.selectedId = action.newPanelId
    }
  } else if (action.type === 'panel.order') {
    const panels = new Map(page.layers.filter((l) => l.kind === 'panel').map((p) => [p.id, p]))
    if (new Set(action.ids).size !== action.ids.length) {
      throw new UserIssue('画格读序中有重复的画格')
    }
    for (const [index, id] of action.ids.entries()) {
      const panel = panels.get(id)
      if (!panel) {
        throw new UserIssue('画格已变化，请重新排序', 'PROJECT_CHANGED')
      }
      const order = action.automatic ? null : index + 1
      if ((panel.readingOrder ?? null) === order) {
        continue
      }
      if (isLayerLocked(page.layers, panel)) {
        throw new UserIssue('请先解锁「' + panel.name + '」')
      }
      panel.readingOrder = order
    }
  } else if (action.type === 'layer.paste') {
    if (action.sourceProjectId !== project.id) {
      throw new UserIssue('图层剪贴板属于其他工程，请在当前工程重新复制')
    }
    if (!action.layers.some((layer) => layer.id === action.selectedId)) {
      throw new UserIssue('粘贴的选中对象不在图层集合中')
    }
    for (const layer of action.layers) {
      const folder = page.layers.find((entry) => entry.id === layer.folderId)
      if (folder && isLayerLocked(page.layers, folder)) {
        throw new UserIssue('目标文件夹已锁定')
      }
    }
    page.layers.push(
      ...action.layers.map((layer) => {
        if (!layer.panelStatus) return layer
        const copy = { ...layer }
        delete copy.panelStatus
        return copy
      }),
    )
    if (isEditingActivePage) {
      project.selectedId = action.selectedId
    }
  } else if (action.type === 'layer.insert-card') {
    insertCardLayer(project, page, action)
  } else if (action.type === 'layer.add') {
    const folder = page.layers.find((entry) => entry.id === action.layer.folderId)
    if (folder && isLayerLocked(page.layers, folder)) {
      throw new UserIssue('目标文件夹已锁定')
    }
    if (action.placeInPanel) {
      const panel = page.layers.find((l) => l.kind === 'panel' && l.id === action.layer.parentId)
      if (
        !panel ||
        action.layer.kind !== 'image' ||
        isLayerLocked(page.layers, panel) ||
        (action.layer.folderId ?? null) !== (panel.folderId ?? null)
      ) {
        throw new UserIssue('目标格框不可编辑')
      }
      insertPanelArtwork(page.layers, panel, action.layer)
    } else {
      page.layers.push(action.layer)
    }
    if (isEditingActivePage) {
      project.selectedId = action.layer.id
    }
  } else if (action.type === 'layer.translate') {
    const ids = translationTargets({
      layers: page.layers,
      id: action.id,
      isFrameOnly: action.frameOnly,
    })
    page.layers = translateLayers({ layers: page.layers, ids, dx: action.dx, dy: action.dy })
    if (isEditingActivePage) {
      project.selectedId = action.id
    }
  } else if (action.type === 'layer.transform') {
    const session = startTransform(page.layers, action.id)
    if (!session) {
      throw new UserIssue('图层不存在或已锁定')
    }
    Object.assign(session.draft, action.box)
    const changed = new Map(transformedLayers(session, session.draft).map((l) => [l.id, l]))
    page.layers = page.layers.map((l) => changed.get(l.id) ?? l)
  } else if (action.type === 'layer.update') {
    const layer = page.layers.find((entry) => entry.id === action.id)
    if (!layer) {
      throw new UserIssue('图层不存在')
    }
    if (
      isLayerLocked(page.layers, layer) &&
      Object.keys(action.patch).some((key) => key !== 'locked' && key !== 'visible')
    ) {
      throw new UserIssue('请先解锁图层')
    }
    const parent = page.layers.find((entry) => entry.id === layer.folderId)
    if (parent && isLayerLocked(page.layers, parent)) {
      throw new UserIssue('请先解锁所属文件夹')
    }
    const geometry = ['x', 'y', 'width', 'height', 'rotation', 'sourceCrop']
    const adjustments = Object.fromEntries(
      Object.entries(action.patch).filter(([key]) => geometry.includes(key)),
    )
    if (layer.kind === 'image' && Object.keys(adjustments).length) {
      for (const patch of alignedPatches(page.layers, layer)) {
        if (isLayerLocked(page.layers, patch)) {
          throw new UserIssue('请先解锁原稿的修稿层')
        }
        const asset = project.assets.find((a) => a.id === patch.assetId)
        if (asset && patch.breakoutMask && action.patch.sourceCrop) {
          patch.breakoutMask = reframedMask(patch, { ...patch, ...adjustments }, asset)
        }
        Object.assign(patch, adjustments)
      }
      if (layer.patchSourceId) {
        delete layer.patchSourceId
      }
    }
    if (layer.breakoutMask && action.patch.sourceCrop && action.patch.breakoutMask === undefined) {
      const asset = project.assets.find((a) => a.id === layer.assetId)
      if (asset) {
        layer.breakoutMask = reframedMask(layer, { ...layer, ...action.patch }, asset)
      }
    }
    Object.assign(layer, action.patch)
    if (!layer.parentId && layer.breakoutMask) {
      delete layer.breakoutMask
    }
  } else if (action.type === 'layer.remove') {
    const layer = page.layers.find((entry) => entry.id === action.id)
    if (!layer || isLayerLocked(page.layers, layer)) {
      throw new UserIssue('图层不存在或已锁定')
    }
    const removedIds = subtreeIds(page.layers, action.id)
    if (page.layers.some((entry) => removedIds.has(entry.id) && entry.locked)) {
      throw new UserIssue('文件夹包含锁定对象，请先解锁')
    }
    for (const annotation of page.annotations ?? []) {
      if (annotation.panelId && removedIds.has(annotation.panelId)) {
        annotation.panelId = null
      }
    }
    page.layers = page.layers.filter((entry) => !removedIds.has(entry.id))
    for (const child of page.layers) {
      remapTailAnchors(child, (id) => (removedIds.has(id) ? undefined : id))
      if (child.patchSourceId && removedIds.has(child.patchSourceId)) {
        delete child.patchSourceId
      }
      if (child.breakoutMask?.abovePanelIds) {
        child.breakoutMask.abovePanelIds = child.breakoutMask.abovePanelIds.filter(
          (id) => !removedIds.has(id),
        )
      }
      if (child.parentId && removedIds.has(child.parentId)) {
        if (child.breakoutMask) {
          delete child.breakoutMask
        }
        delete child.parentId
      }
    }
    if (isEditingActivePage) {
      project.selectedId = null
    }
  } else if (action.type === 'layer.order') {
    const layer = page.layers.find((entry) => entry.id === action.id)
    if (!layer || isLayerLocked(page.layers, layer)) {
      throw new UserIssue('图层不存在或已锁定')
    }
    const siblings = childrenOf(page.layers, layer.folderId ?? null)
    const index = siblings.findIndex((entry) => entry.id === action.id)
    const target = siblings[index + (action.direction === 'up' ? 1 : -1)]
    if (target) {
      page.layers = moveLayer({
        layers: page.layers,
        id: layer.id,
        targetId: target.id,
        placement: action.direction === 'up' ? 'above' : 'below',
      })
    }
  } else if (action.type === 'layer.move') {
    page.layers = moveLayer({
      layers: page.layers,
      id: action.id,
      targetId: action.targetId,
      placement: action.placement,
    })
  } else if (action.type === 'layer.ungroup') {
    const group = page.layers.find((entry) => entry.id === action.id && entry.kind === 'group')
    if (!group || isLayerLocked(page.layers, group)) {
      throw new UserIssue('文件夹不存在或已锁定')
    }
    page.layers = orderedLayers(page.layers)
    for (const child of childrenOf(page.layers, group.id)) {
      child.folderId = group.folderId ?? null
      child.visible = group.visible && child.visible
      if (group.draft) {
        child.draft = true
      }
      child.opacity *= group.opacity
    }
    page.layers = page.layers.filter((entry) => entry.id !== group.id)
    if (isEditingActivePage) {
      project.selectedId = null
    }
  } else if (action.type === 'selection.set') {
    project.selectedId = action.id
  } else if (action.type === 'page.duplicate-variant') {
    if (project.pages.length >= maxPageVersions) {
      throw new UserIssue(`工程最多保留 ${maxPageVersions} 个页面版本`)
    }
    editedPage = duplicateVariant({
      project,
      source: page,
      newPageId: action.newPageId,
      name: action.name,
    })
    if (action.place || action.sourceItemId) {
      placeVariant({ project, source: page, copy: editedPage, sourceItemId: action.sourceItemId })
    }
  } else if (action.type === 'page.assign') {
    assignCandidate(project, page, action.slotId)
    bindPageHome(project, page)
  } else if (action.type === 'page.adopt-variant') {
    adoptVariant(project, page)
    bindPageHome(project, page)
  } else if (action.type === 'page.withdraw') {
    withdrawPage(project, page)
    const replacement = pageSlot(project, page.id)
    if (replacement) {
      bindPageHome(project, replacement)
    }
  } else if (action.type === 'page.remove' || action.type === 'page.remove-variant') {
    if (action.type === 'page.remove-variant' && page.adopted !== false) {
      throw new UserIssue('只能删除非采用的备选页')
    }
    const family = pageVariants(project, page)
    removePage(project, page)
    for (const board of allBoards(project)) {
      board.items = board.items.filter((item) => item.kind !== 'page' || item.pageId !== page.id)
    }
    const remaining = family.find((p) => p !== page && p.adopted !== false)
    if (remaining) {
      bindPageHome(project, remaining, page.id)
    }
  } else if (
    action.type === 'page.add' ||
    action.type === 'page.move' ||
    action.type === 'pages.insert'
  ) {
    let entries: Project['pages']
    if (action.type === 'page.move') {
      const entry = project.pages.find((p) => p.id === action.id)
      if (!entry) {
        throw new UserIssue('要移动的页面不存在')
      }
      if (entry.id === action.anchor.id) {
        throw new UserIssue('不能以自身作为移页目标')
      }
      project.pages.splice(project.pages.indexOf(entry), 1)
      entries = [entry]
    } else {
      entries = structuredClone(action.type === 'page.add' ? [action.page] : action.pages)
      if (action.type === 'page.add' && action.draftOf) {
        makeCandidate(project, entries[0], action.draftOf)
      }
      if (action.type !== 'page.add' || action.activate !== false) {
        project.activePageId = entries[0].id
        project.selectedId = null
      }
    }
    let index = project.pages.length
    if (action.anchor) {
      const anchorId = action.anchor.id
      index = project.pages.findIndex((p) => p.id === anchorId)
      if (index < 0) {
        throw new UserIssue('目标页面不存在')
      }
      if (action.anchor.side === 'use-blank') {
        if (action.type === 'page.add' && action.draftOf) {
          throw new UserIssue('请保留正式页并另建草稿')
        }
        if (!isBlankPage(project.pages[index]) || entries[0].id !== anchorId) {
          throw new UserIssue('只能从原来的空白页开始，请重新选择插入位置')
        }
        const blank = project.pages[index]
        if (blank.chapter && entries[0].chapter === undefined) {
          entries[0].chapter = blank.chapter
        }
        if (blank.variantGroupId || blank.adopted !== undefined) {
          entries = [
            { ...entries[0], variantGroupId: blank.variantGroupId, adopted: blank.adopted },
            ...entries.slice(1),
          ]
        }
        project.pages.splice(index, 1)
      }
      if (action.anchor.side === 'after') {
        index += 1
      }
    }
    if (entries.length + project.pages.length > maxPageVersions) {
      throw new UserIssue(`工程最多保留 ${maxPageVersions} 个页面版本`)
    }
    project.pages.splice(index, 0, ...entries)
    if (action.type === 'page.add') {
      editedPage = entries[0]
    }
    if (action.type === 'page.add' && action.boardPlacement) {
      const { boardId, ...placement } = action.boardPlacement
      if (!boardId) {
        project.board ??= { items: [] }
      }
      const board = findCanvasBoard(project, boardId)
      if (!board) {
        throw new UserIssue('画布不存在')
      }
      board.items.push({ ...placement, kind: 'page', pageId: action.page.id })
    }
    if (action.type !== 'page.move' && action.pageBoards) {
      organizePageBoards(
        project,
        entries.filter((p) => p.adopted !== false).map((p) => p.id),
      )
    }
  } else if (action.type === 'page.select') {
    project.activePageId = action.id
    project.selectedId = action.layerId ?? null
  } else if (action.type === 'continuity.set') {
    const targetPage = project.pages.find((p) => p.id === action.pageId)
    const target = targetPage?.layers.find((l) => l.kind === 'panel' && l.id === action.id)
    if (!target || !targetPage || isLayerLocked(targetPage.layers, target)) {
      throw new UserIssue('目标画格不存在或已锁定')
    }
    const review = action.review
    if (review) {
      const source = project.pages
        .find((p) => p.id === review.sourcePageId)
        ?.layers.find((l) => l.kind === 'panel' && l.id === review.sourceId)
      if (!source || source.id === target.id) {
        throw new UserIssue('请选择其他画格作为接戏参考')
      }
      if (
        !alignShots({
          source: review.sourcePoints,
          target: review.targetPoints,
          from: source,
          to: target,
        })
      ) {
        throw new UserIssue('两个对齐点至少要相隔两个像素')
      }
      target.continuityReview = review
    } else {
      delete target.continuityReview
    }
  } else if (action.type === 'story.reconcile') {
    Object.assign(page, reconcileScript(page, project.assets, action.edits))
  } else if (action.type === 'story.link.set' || action.type === 'story.link.remove') {
    const targetPage = project.pages.find((p) => p.id === action.pageId)
    if (!targetPage) {
      throw new UserIssue('原文所在画页已移除')
    }
    const id = action.type === 'story.link.set' ? action.link.id : action.id
    const links = (targetPage.storyLinks ?? []).filter((l) => l.id !== id)
    if (action.type === 'story.link.set') {
      const issue = storyLinkIssue(targetPage, action.link)
      if (issue) {
        throw new UserIssue(issue)
      }
      if (action.link.mode === 'visual' && !/^[0-9a-f]{64}$/.test(action.link.snapshot)) {
        throw new UserIssue('请等待实际画格预览')
      }
      links.push(action.link)
    }
    targetPage.storyLinks = links
  } else if (action.type === 'proof.set' || action.type === 'proof.remove') {
    if (page.id !== action.pageId) {
      throw new UserIssue('页面已切换，请重新核对')
    }
    const id = action.type === 'proof.set' ? action.proof.id : action.id
    const proofs = (page.proofs ?? []).filter((proof) => proof.id !== id)
    if (action.type === 'proof.set') {
      const p = action.proof
      const f = p.feature
      const issue = featureIssue(p, f ? featureTargets(page, project.assets) : [], page)
      if (issue) {
        throw new UserIssue(issue)
      }
      if (
        f &&
        proofs.some(
          (other) =>
            other.referenceId === p.referenceId &&
            other.feature &&
            featureKey(other.feature.view.id, other.feature.panelId) ===
              featureKey(f.view.id, f.panelId),
        )
      ) {
        throw new UserIssue('此画格已有这项特征记录，请打开原记录更新')
      }
      proofs.push(p)
    }
    page.proofs = proofs
  } else if (action.type === 'page.update') {
    if (action.patch.story !== undefined) {
      updateStory(page, action.patch.story)
    }
    Object.assign(page, action.patch)
  } else if (action.type === 'lettering.edit') {
    const target = project.pages.find((p) => p.id === action.pageId)
    const layer = target?.layers.find((l) => l.id === action.id)
    if (!target || !layer || !['text', 'balloon'].includes(layer.kind)) {
      throw new UserIssue('成页文字已移除')
    }
    if (isLayerLocked(target.layers, layer)) {
      throw new UserIssue('请先解锁图层')
    }
    const parts = letteringParts(layer)
    const previousDesign = speakerDesign(layer, project.assets)
    if (
      JSON.stringify(parts) !== JSON.stringify(action.before.parts) ||
      speakerName(layer) !== action.before.speaker ||
      (action.before.design !== undefined && previousDesign !== action.before.design) ||
      (layer.readingOrder ?? null) !== action.before.order
    ) {
      throw new UserIssue('这条文字已修改，请重新读取')
    }
    if (action.after.parts.length !== parts.length) {
      throw new UserIssue('气泡分瓣已变化', 'PROJECT_CHANGED')
    }
    const nextDesign = action.after.design
    if (nextDesign !== undefined && nextDesign !== previousDesign) {
      if (
        nextDesign &&
        !project.assets.some((a) => a.id === nextDesign && a.kind === 'character')
      ) {
        throw new UserIssue('人物设计稿不存在')
      }
      layer.referenceIds = layer.referenceIds.filter((id) => id !== previousDesign)
      if (nextDesign && !layer.referenceIds.includes(nextDesign)) {
        layer.referenceIds.push(nextDesign)
      }
      layer.speakerDesignId = nextDesign
    }
    if (
      nextDesign &&
      layer.speakerDesignId === undefined &&
      action.after.speaker !== action.before.speaker
    ) {
      layer.speakerDesignId = nextDesign
    }
    letteringBlocks(layer).forEach((l, i) => {
      l.text = action.after.parts[i]
    })
    if (action.after.speaker !== action.before.speaker) {
      layer.speaker = action.after.speaker
    }
    if (action.after.order !== action.before.order) {
      layer.readingOrder = action.after.order
    }
  } else if (action.type === 'project.binding') {
    project.binding = { ...action.binding }
  } else if (action.type === 'project.rename') {
    project.name = action.name
  } else if (action.type === 'asset.view.set' || action.type === 'asset.view.remove') {
    const asset = project.assets.find((a) => a.id === action.id)
    if (!asset) {
      throw new UserIssue('素材不存在')
    }
    const id = action.type === 'asset.view.set' ? action.view.id : action.viewId
    const views = (asset.referenceViews ?? []).filter((v) => v.id !== id)
    if (action.type === 'asset.view.set') {
      views.push(action.view)
    }
    asset.referenceViews = views
  } else if (action.type === 'asset.update') {
    const asset = project.assets.find((entry) => entry.id === action.id)
    if (!asset) {
      throw new UserIssue('素材不存在')
    }
    if (action.patch.adopted) {
      // 旧版精确修补可能单独成组。只有采用时才把结果归入记录的原图系列，保留已有版本。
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
      for (const p of project.pages) {
        for (const l of p.layers) {
          if (l.screenPhoto?.follow && members.has(l.screenPhoto.assetId)) {
            l.screenPhoto.assetId = asset.id
          }
          if (l.followArtVersion && l.assetId && members.has(l.assetId) && l.assetId !== asset.id) {
            l.imageVersions = [...new Set([...(l.imageVersions ?? []), l.assetId])]
              .filter((id) => id !== asset.id)
              .slice(-50)
            l.assetId = asset.id
          }
        }
      }
      for (const sibling of project.assets.filter((entry) => entry.familyId === asset.familyId)) {
        sibling.adopted = false
      }
    }
    Object.assign(asset, action.patch)
  } else {
    throw new UserIssue('历史操作由宿主管理')
  }
  return editedPage
}
