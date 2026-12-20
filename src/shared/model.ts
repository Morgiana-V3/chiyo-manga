/** 创建和校验工程及图层，统一导出存档模型、编辑动作与桌面契约。 */
import { z } from 'zod'

import {
  type PixelRect,
  type Page,
  type Project,
  layerSchema,
  maxBookPages,
  type Layer,
  projectSchema,
} from '@/shared/schema/project'
import { validRegion, validToneArea } from '@/shared/schema/region'
import { adoptedPages, isAdoptedPage } from '@/shared/book/page-order'
import { validateBoard } from '@/shared/board/element'
import { validSoundText } from '@/shared/lettering/sound-lettering'

import { validPanel } from './polygon'
import { UserIssue } from './outcome'

export type { BoardGroup } from '@/shared/board/element'
export type { PageAnnotation, AiSettingsPublic, AiSettings } from '@/shared/review/annotations'

/**
 * 判断像素裁切框是否完全位于原图范围内。
 * @example fitsImage(rect, image)
 */
export const fitsImage = (rect: PixelRect, image: { width: number; height: number }) => {
  return rect.left + rect.width <= image.width && rect.top + rect.height <= image.height
}
export {
  isAdoptedPage,
  adoptedPages,
  pageVariants,
  publicationPages,
  manuscriptPageRows,
  isBlankPage,
} from '@/shared/book/page-order'

export {
  actionSchema,
  boardEditStepSchema,
  textDraftSchema,
  type Action,
  type TextDrafts,
  type ScriptEdit,
} from '@/shared/schema/action'
export type { ChiyoApi } from '@/shared/desktop/desktop-api'
export type {
  AiConnectionResult,
  Activity,
  Proposal,
  HostState,
  CommandRequest,
  PsdPreview,
  RecentProject,
  McpHealth,
  AssetImportSummary,
  ReprintPage,
} from '@/shared/desktop/desktop-state'

const balloonPreferencesSchema = z.object({
  /** 新建气泡时是否优先竖排。 */
  vertical: layerSchema.shape.vertical.removeDefault().optional(),
  /** 新建气泡使用的字体。 */
  fontFamily: layerSchema.shape.fontFamily,
})
const balloonPreferencesKey = 'chiyo.balloon.preferences'

/**
 * 读取本机气泡偏好，无法读取时使用空设置。
 * @example balloonPreferences()
 */
export const balloonPreferences = (): z.infer<typeof balloonPreferencesSchema> => {
  if (typeof window === 'undefined') {
    return {}
  }
  try {
    const value = JSON.parse(window.localStorage.getItem(balloonPreferencesKey) ?? '{}')
    return balloonPreferencesSchema.safeParse(value).data ?? {}
  } catch {
    return {}
  }
}

/**
 * 保存本机气泡偏好，供后续新建气泡使用。
 * @example saveBalloonPreferences(preferences)
 */
export const saveBalloonPreferences = (preferences: z.infer<typeof balloonPreferencesSchema>) => {
  window.localStorage.setItem(
    balloonPreferencesKey,
    JSON.stringify(balloonPreferencesSchema.parse(preferences)),
  )
}

/**
 * 按图层类型初始化默认值，并应用调用方指定的属性。
 * @example makeLayer('panel', { x: 60, y: 60, width: 1080, height: 700 })
 */
export const makeLayer = (kind: Layer['kind'], patch: Partial<Layer> = {}): Layer => {
  const names = {
    panel: '漫画格',
    image: '画稿',
    text: '文字',
    balloon: '对白',
    stroke: '笔画',
    effect: '网点',
    group: '文件夹',
  }
  return layerSchema.parse({
    id: crypto.randomUUID(),
    kind,
    name: names[kind],
    x: 80,
    y: 80,
    width: 360,
    height: 260,
    ...(kind === 'balloon' ? balloonPreferences() : {}),
    ...patch,
  })
}

/**
 * 以指定作品名创建含初始页面的工程。
 * @example const project = createProject('分镜练习')
 */
export const createProject = (name = '未命名作品'): Project => {
  const page: Page = {
    id: crypto.randomUUID(),
    name: '第 1 页',
    width: 1200,
    height: 1800,
    printRenderer: 'software-v1',
    dpi: 300,
    margin: 60,
    layers: [],
  }
  return {
    schema: 1,
    id: crypto.randomUUID(),
    name,
    revision: 0,
    activePageId: page.id,
    selectedId: null,
    pages: [page],
    assets: [],
    generations: [],
    updatedAt: new Date().toISOString(),
  }
}

/**
 * 取得当前活动页，引用的页面不存在时给出提示。
 * @example activePage(project)
 */
export const activePage = (project: Project): Page => {
  const page = project.pages.find((entry) => entry.id === project.activePageId)
  if (!page) {
    throw new UserIssue('当前页面不存在')
  }
  return page
}

/**
 * 校验工程页序、图层和跨资源引用关系，发现无效内容时中止。
 * @example validateProject(project)
 */
export const validateProject = (project: Project): void => {
  projectSchema.parse(project)
  validateBoard(project)
  activePage(project)
  if (!adoptedPages(project).length) {
    throw new UserIssue('工程至少需要一个正式采用页')
  }
  if (adoptedPages(project).length > maxBookPages) {
    throw new UserIssue('工程最多容纳 100 张正式页', 'INVALID_INPUT')
  }
  const groups = new Map<string, number>()
  for (const page of project.pages) {
    if (page.variantGroupId) {
      groups.set(
        page.variantGroupId,
        (groups.get(page.variantGroupId) ?? 0) + Number(isAdoptedPage(page)),
      )
    }
  }
  if ([...groups.values()].some((count) => count !== 1)) {
    throw new UserIssue('同一方案组必须恰好有一个正式采用页')
  }
  const assets = new Map(project.assets.map((asset) => [asset.id, asset]))
  for (const asset of project.assets) {
    if (asset.matte) {
      const source = assets.get(asset.matte.sourceId)
      if (
        !source ||
        source.sha256 !== asset.matte.sourceHash ||
        source.matte ||
        source.width !== asset.width ||
        source.height !== asset.height
      ) {
        throw new UserIssue('透明前景的原始画稿缺失或不匹配')
      }
    }
    if (
      asset.panelSample &&
      (asset.width !== asset.panelSample.rect.width ||
        asset.height !== asset.panelSample.rect.height ||
        !fitsImage(asset.panelSample.rect, {
          width: asset.panelSample.sourceWidth,
          height: asset.panelSample.sourceHeight,
        }))
    ) {
      throw new UserIssue('画格取样尺寸与素材不符')
    }
    const views = asset.referenceViews ?? []
    if (
      new Set(views.map((v) => v.id)).size !== views.length ||
      views.some((v) => !fitsImage(v, asset))
    ) {
      throw new UserIssue('参考取景重复或超出素材边界')
    }
  }
  const ids = [
    ...project.pages,
    ...project.assets,
    ...(project.fonts ?? []),
    ...project.pages.flatMap((page) => page.layers),
  ].map((entry) => entry.id)
  if (new Set(ids).size !== ids.length) {
    throw new UserIssue('工程中存在重复编号')
  }
  for (const page of project.pages) {
    if (page.approvedDraft) {
      const draft = assets.get(page.approvedDraft.assetId)
      if (!draft || draft.sha256 !== page.approvedDraft.sha256) {
        throw new UserIssue('已确认底稿缺失或校验不符')
      }
      if (page.approvedDraft.styleId && !assets.has(page.approvedDraft.styleId)) {
        throw new UserIssue('底稿画风母版缺失')
      }
    }
    const annotations = page.annotations ?? []
    if (new Set(annotations.map((a) => a.id)).size !== annotations.length) {
      throw new UserIssue('批注编号重复')
    }
    for (const a of annotations) {
      if (a.cardSource) {
        throw new UserIssue('卡片批注必须属于图片卡')
      }
      if (a.panelId && !page.layers.some((l) => l.kind === 'panel' && l.id === a.panelId)) {
        throw new UserIssue('批注画格不存在')
      }
      for (const ref of a.references) {
        const asset = assets.get(ref.assetId)
        if (!asset || (ref.viewId && !asset.referenceViews?.some((v) => v.id === ref.viewId))) {
          throw new UserIssue('批注参考素材或局部取景不存在')
        }
      }
      for (const id of [...a.candidateAssetIds, a.adoptedAssetId, a.sourceSnapshotAssetId]) {
        if (id && !assets.has(id)) {
          throw new UserIssue('批注候选素材不存在')
        }
      }
    }
    const proofs = page.proofs ?? []
    if (new Set(proofs.map((proof) => proof.id)).size !== proofs.length) {
      throw new UserIssue('成页核对记录编号重复')
    }
    if (proofs.some((proof) => !assets.has(proof.referenceId))) {
      throw new UserIssue('成页核对记录引用的设计稿不存在')
    }
    if (page.margin * 2 >= Math.min(page.width, page.height)) {
      throw new UserIssue('安全边距必须小于页面短边的一半')
    }
    for (const layer of page.layers) {
      if (
        layer.inkPressure &&
        (layer.kind !== 'stroke' || layer.inkPressure.length !== layer.points.length)
      ) {
        throw new UserIssue('画笔压感需要逐点对应同一条笔画')
      }
      for (const tail of layer.tails ?? []) {
        if (tail.anchor) {
          const anchor = tail.anchor
          const image = page.layers.find((l) => l.id === anchor.layerId && l.kind === 'image')
          const asset = assets.get(anchor.assetId)
          if (
            layer.kind !== 'balloon' ||
            !image ||
            !asset ||
            anchor.point[0] > asset.width ||
            anchor.point[1] > asset.height
          ) {
            throw new UserIssue('说话人落点需要同页画稿和有效的原图坐标')
          }
        }
      }
      if (
        layer.continuityReview &&
        (layer.kind !== 'panel' || layer.id === layer.continuityReview.sourceId)
      ) {
        throw new UserIssue('接戏核对需要两个不同的画格')
      }
      if (layer.soundCurve && (layer.kind !== 'text' || !validSoundText(layer.text))) {
        throw new UserIssue('拟声字需要 1 至 96 个单行字符')
      }
      if (
        layer.screenPhoto &&
        (layer.kind !== 'image' || !layer.assetId || !assets.has(layer.screenPhoto.assetId))
      ) {
        throw new UserIssue('屏内照片必须引用已有画稿和照片')
      }
      if (
        layer.followArtVersion &&
        (layer.kind !== 'image' ||
          !layer.assetId ||
          layer.imageMask ||
          layer.sourceCrop ||
          layer.sample)
      ) {
        throw new UserIssue('系列同步仅用于完整画稿')
      }
      if (
        layer.detailTone &&
        (layer.kind !== 'image' ||
          !layer.assetId ||
          !layer.imageMask ||
          !layer.sourceCrop ||
          !validToneArea(layer.detailTone.points))
      ) {
        throw new UserIssue('细节明暗需要带有取景和有效轮廓的贴片')
      }
      if (layer.sceneCamera && (layer.kind !== 'panel' || !assets.has(layer.sceneCamera.assetId))) {
        throw new UserIssue('场景机位必须绑定在画格上，并引用工程中的素材')
      }
      if (layer.sample) {
        const a = layer.assetId && assets.get(layer.assetId)
        const { dx, dy } = layer.sample
        if (
          layer.kind !== 'image' ||
          !a ||
          !layer.imageMask ||
          layer.imageMask.inverted ||
          (!dx && !dy) ||
          layer.imageMask.points.some(
            ([x, y]) =>
              x * a.width + dx < 0 ||
              x * a.width + dx > a.width ||
              y * a.height + dy < 0 ||
              y * a.height + dy > a.height,
          )
        ) {
          throw new UserIssue('取样轮廓超出原图或修补选区无效', 'INVALID_INPUT')
        }
      }
      if (
        layer.kind === 'panel' &&
        layer.shape === 'polygon' &&
        (!layer.vertices || !validPanel(layer.vertices))
      ) {
        throw new UserIssue('格框顶点必须形成不交叉的凸多边形')
      }
      if (
        (layer.regions?.length ||
          layer.imageMask ||
          layer.imageVersions?.length ||
          layer.sourceCrop) &&
        layer.kind !== 'image'
      ) {
        throw new UserIssue('选区与图片版本只能属于画稿图层')
      }
      if (
        new Set((layer.regions ?? []).map((region) => region.id)).size !==
        (layer.regions?.length ?? 0)
      ) {
        throw new UserIssue('画稿内选区编号重复')
      }
      for (const mask of [
        ...(layer.regions ?? []),
        ...(layer.imageMask ? [layer.imageMask] : []),
      ]) {
        if (!validRegion(mask.points)) {
          throw new UserIssue('选区面积太小')
        }
      }
      const visited = new Set([layer.id])
      let folderId = layer.folderId
      while (folderId) {
        if (visited.has(folderId)) {
          throw new UserIssue('文件夹不能包含自身或形成循环')
        }
        visited.add(folderId)
        if (visited.size > 9) {
          throw new UserIssue('文件夹最多嵌套 8 层', 'INVALID_INPUT')
        }
        const folder = page.layers.find((entry) => entry.id === folderId && entry.kind === 'group')
        if (!folder) {
          throw new UserIssue('所属文件夹必须存在于同一页面')
        }
        folderId = folder.folderId
      }
      for (const id of [
        ...(layer.breakoutMask?.matteAssetId ? [layer.breakoutMask.matteAssetId] : []),
        ...layer.referenceIds,
        ...(layer.speakerDesignId ? [layer.speakerDesignId] : []),
        ...(layer.assetId ? [layer.assetId] : []),
        ...(layer.imageVersions ?? []),
        ...(layer.regions ?? []).flatMap((region) => region.referenceIds),
      ]) {
        if (!assets.has(id)) {
          throw new UserIssue('图层引用的素材不存在')
        }
      }
      if (
        layer.parentId &&
        !page.layers.some((parent) => parent.id === layer.parentId && parent.kind === 'panel')
      ) {
        throw new UserIssue('裁切目标必须是同页漫画格')
      }
    }
  }
  if (
    project.selectedId &&
    !activePage(project).layers.some((layer) => layer.id === project.selectedId)
  ) {
    throw new UserIssue('选中对象不存在')
  }
}

export {
  assetKinds,
  assetLabels,
  layerSchema,
  type Layer,
  sampleRequestSchema,
  type ReferenceView,
  type PixelRect,
  assetSchema,
  type Asset,
  type DesignProof,
  type StoryAnchor,
  type StoryLink,
  type ScriptCorrection,
  pageSchema,
  type Page,
  generationInputSchema,
  projectFontSchema,
  type ProjectFont,
  maxPageVersions,
  maxProjectAssets,
  maxBookPages,
  projectSchema,
  type Project,
} from '@/shared/schema/project'
