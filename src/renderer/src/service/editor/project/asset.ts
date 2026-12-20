/** 把导入的素材放入漫画页或绑定到批注，并清理未被工程引用的工作图。 */
import { computed } from 'vue'

import { UserIssue } from '@/shared/outcome'
import { referenceSize } from '@/renderer/src/service/library'
import { imageLayer } from '@/shared/board/card-layer'
import type { Asset, ReferenceView, Layer } from '@/shared/model'
import { editorSession, state } from '@/renderer/src/service/editor/session'
import { editorFeedback } from '@/renderer/src/service/editor/feedback/notice'
import { commandService } from '@/renderer/src/service/editor/command'
import {
  page,
  selected,
  referenceLibrary,
  selectedAnnotation,
} from '@/renderer/src/service/editor/page/selection'
import { layerService } from '@/renderer/src/service/editor/page/layer'
import { annotationService } from '@/renderer/src/service/editor/page/annotation'

/**
 * 选择图片并按素材类别导入，返回本次各文件的处理汇总。
 * @example await assetService.importAssets({ kind: 'artwork' })
 */
const importAssets = async ({
  kind,
  familyId,
  role,
  originBoardId,
}: {
  kind: Asset['kind']
  familyId?: string
  role?: Asset['libraryRole']
  originBoardId?: string
}) => {
  return commandService.run(async () => {
    const { importSummary, ...next } = await window.chiyo.importAssets({
      kind,
      familyId,
      role,
      originBoardId,
    })
    editorSession.applyReply(next)
    if (!importSummary) return
    const { imported, failed, firstFailure } = importSummary
    if (firstFailure) {
      const message =
        '已导入 ' +
        imported +
        ' 张，失败 ' +
        failed +
        ' 张。第 ' +
        firstFailure.position +
        ' 张' +
        firstFailure.message
      if (!imported) {
        throw new UserIssue(message, 'INVALID_INPUT')
      }
      editorFeedback.reportError(message)
    } else if (imported) {
      editorFeedback.notify('已导入 ' + imported + ' 张素材')
    }
    return importSummary
  })
}

/**
 * 从本机选择并导入一张草稿页。
 * @example await assetService.importDraftPage()
 */
const importDraftPage = async (): Promise<void> => {
  await commandService.run(async () => {
    const { draftImported, ...next } = await window.chiyo.importDraftPage()
    editorSession.applyReply(next)
    if (!draftImported) return
    editorFeedback.notify('已导入整页底稿，可在画布上直接画格或切格')
  })
}

/**
 * 将素材或局部取景放到指定目标，返回是否成功加入图层。
 * @example await assetService.placeAsset(options)
 */
const placeAsset = async ({
  asset,
  destination = selected.value,
  view,
  isGrayscale: grayscale,
  drop,
}: {
  asset: Asset
  destination?: Layer | null | undefined
  view?: ReferenceView
  isGrayscale?: boolean
  drop?: { x: number; y: number }
}): Promise<boolean> => {
  const layer = imageLayer({
    asset,
    destination,
    view,
    isGrayscale: grayscale,
    drop,
    isReference: referenceLibrary.value.some((a) => a.id === asset.id),
  })
  await commandService.execute({
    type: 'layer.add',
    pageId: page.value?.id,
    layer,
    placeInPanel: destination?.kind === 'panel',
  })
  return page.value?.layers.some((item) => item.id === layer.id) ?? false
}

/**
 * 将整张或局部素材绑定为参考，跳过已存在的相同引用。
 * @example assetService.bindReference(asset, view.id)
 */
const bindReference = (asset: Asset, viewId?: string): void => {
  if (selectedAnnotation.value) {
    const existing = selectedAnnotation.value.references
    if (
      existing.some((item) => item.assetId === asset.id && (item.viewId ?? '') === (viewId ?? ''))
    ) {
      return
    }
    let role: 'character' | 'prop' | 'scene' | 'style' | 'panel'
    if (asset.kind === 'artwork') {
      role = 'panel'
    } else if (asset.kind === 'outfit') {
      role = 'character'
    } else {
      role = asset.kind
    }
    void annotationService.updateAnnotation(selectedAnnotation.value.id, {
      references: [...existing, { assetId: asset.id, ...(viewId ? { viewId } : {}), role }],
    })
    return
  }
  if (!selected.value) {
    editorFeedback.reportError('请先选择漫画格、画稿或修图批注')
    return
  }
  layerService.patchSelected({
    referenceIds: [...new Set([...selected.value.referenceIds, asset.id])],
  })
}

const assetsById = computed(
  () => new Map(state.value?.project.assets.map((asset) => [asset.id, asset])),
)
const assetPrefix = 'chiyo://asset/'
/**
 * 读取工作台素材或内置参考图的已知尺寸，查不到时返回 undefined。
 * @example const size = thumbnailSize(assetUrl(asset.id))
 */
const thumbnailSize = (source?: string) => {
  if (!source) return
  if (source.startsWith('./reference/')) return referenceSize(source)
  const id = source.startsWith(assetPrefix) ? source.slice(assetPrefix.length) : source
  return assetsById.value.get(id)
}

/**
 * 生成当前工程内的只读素材地址。
 * @example assetUrl(id)
 */
const assetUrl = (id: string): string => {
  return assetPrefix + id
}

/**
 * 生成带有忙碌状态和确认步骤的工作图清理菜单项。
 * @example assetService.getCleanupItem()
 */
const workAssetCleanupItem = () => {
  return {
    label: '清理未引用工作图…',
    danger: true,
    disabled: state.value?.busy,
    run: confirmWorkAssetCleanup,
  }
}

const confirmWorkAssetCleanup = () => {
  editorFeedback.requestConfirmation({
    title: '清理未引用工作图',
    message: '清理整个工程中未引用的工作图？撤销历史所需的素材会保留。',
    action: '清理工作图',
    confirm: pruneConfirmed,
  })
}
const pruneConfirmed = async () => {
  await commandService.run(async () => {
    const result = await window.chiyo.pruneUnusedAssets()
    editorSession.applyReply(result.state)
    if (result.removed) {
      editorFeedback.notifyUndo('已清理 ' + result.removed + ' 张工作图')
    } else {
      editorFeedback.notify('没有可清理的工作图')
    }
  })
}

export { thumbnailSize, assetUrl }

/**
 * 将本机图片导入素材库并绑定到构图或参考位置。
 * @example await assetService.importAssets({ kind: 'artwork' })
 */
const assetService = {
  importAssets,
  importDraftPage,
  placeAsset,
  bindReference,
  getCleanupItem: workAssetCleanupItem,
}

export { assetService }
