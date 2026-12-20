/** 校验工作台提案，把节点、连线、验收与排字请求转换为工程动作。 */
import { randomUUID } from 'node:crypto'
import { z } from 'zod'

import { UserIssue } from '@/shared/outcome'
import { newStoryboardPage, storyboardService } from '@/shared/storyboard'
import { readingPanels } from '@/shared/panel/panel-order'
import { defaultBinding } from '@/shared/book/book-spreads'
import { initialLens, planLens } from '@/shared/camera/camera-stage'
import { voiceTypes, voiceStyle } from '@/shared/lettering/manga-fonts'
import { balloonFit } from '@/shared/lettering/balloon-fit'
import {
  boardCoordinate,
  compositionSize,
  blockingSize,
  lensSize,
  cameraScene,
  type CameraCard,
  findCanvasBoard,
  isGenerationCard,
  outputAsset,
  naiV5RecipeSchema,
  gptImageRecipeSchema,
  type BoardElement,
} from '@/shared/board/element'
import { layerSchema, makeLayer, type Project, type Page, type Layer } from '@/shared/model'
import { applyBoardEditStep, type BoardEditStep } from '@/shared/actions'
import { templateIds, buildTemplatePanels } from '@/shared/panel/panel-templates'
import { inkBalloons } from '@/shared/lettering/ink-balloons'
import { defaultTail } from '@/shared/lettering/balloon-geometry'
import { defaultMotion } from '@/shared/layer/motion-lines'
import { soundInBox, soundPresetIds } from '@/shared/lettering/sound-presets'
import { makeAdoptAction } from '@/shared/board/result-adoption'
import { reviewSize, reviewChanges } from '@/shared/review/page-review'

import { placeStoryboardBalloon } from './storyboard-lettering'
import { sceneInputs, sceneService } from './scene-operations'

const identifier = z.string().uuid()
const elementKind = z.enum(['text', 'balloon', 'panel', 'group', 'image'])
const title = z.string().trim().min(1).max(200)
const text = z.string().max(4000)
const geometry = {
  x: boardCoordinate,
  y: boardCoordinate,
  width: z.number().min(80).max(8000),
  height: z.number().min(80).max(8000),
}
const layerGeometry = {
  x: z.number().min(-10000).max(10000),
  y: z.number().min(-10000).max(10000),
  width: z.number().min(8).max(10000),
  height: z.number().min(8).max(10000),
}
const layerValues = z
  .strictObject({
    ...layerGeometry,
    name: title,
    text,
    vertical: z.boolean(),
    fontSize: z.number().min(8).max(300),
    rotation: z.number().min(-360).max(360),
    opacity: z.number().min(0).max(1),
    visible: z.boolean(),
  })
  .partial()
const alias = z.string().regex(/^[A-Za-z_][A-Za-z0-9_-]{0,63}$/)
const refOrId = z.union([identifier, alias])
const paperCoordinate = z.number().min(-20000).max(20000)
const paperPoint = z.tuple([paperCoordinate, paperCoordinate])
const nai = naiV5RecipeSchema.shape
const gpt = gptImageRecipeSchema.shape
// 更新部分字段时先去除配方的默认值，避免补上未指定的字段。
const naiFields = {
  model: nai.model.unwrap(),
  camera: nai.camera,
  plane: nai.plane,
  emptyBalloon: nai.emptyBalloon,
  prompt: nai.prompt.unwrap(),
  negative: nai.negative.unwrap(),
  width: nai.width.unwrap(),
  height: nai.height.unwrap(),
  steps: nai.steps.unwrap(),
  scale: nai.scale.unwrap(),
  subjects: nai.subjects.unwrap(),
  seed: nai.seed.unwrap(),
}
const gptFields = {
  prompt: gpt.prompt.unwrap(),
  model: gpt.model.unwrap(),
  size: gpt.size.unwrap(),
}
const recipeFields = z.strictObject({ ...naiFields, ...gptFields }).partial()
const layer = layerSchema.shape
const shotFields = z.object({
  name: title.optional(),
  prompt: layer.prompt.unwrap().optional(),
  notes: layer.notes.unwrap().optional(),
  readingOrder: layer.readingOrder,
  strokeWidth: layer.strokeWidth.unwrap().optional(),
  fill: layer.fill.unwrap().optional(),
})
const scene = sceneInputs(refOrId)
export const reviewCreate = z.strictObject({
  sourceCardId: identifier.describe('当前画布中要验收的构图卡片 ID。'),
  title: title.optional(),
  x: boardCoordinate.optional(),
  y: boardCoordinate.optional(),
})
export const reviewUpdate = z.strictObject({
  id: identifier,
  sourceCardId: identifier.optional().describe('给未关联的验收单指定构图卡片。'),
  checks: reviewChanges.optional(),
})
export const operation = z.discriminatedUnion('type', [
  reviewCreate.extend({ type: z.literal('review.create'), ref: alias.optional() }),
  reviewUpdate.extend({ type: z.literal('review.update'), id: refOrId }),
  scene['blocking.create'].extend({ type: z.literal('blocking.create'), ref: alias.optional() }),
  scene['blocking.continue'].extend({
    type: z.literal('blocking.continue'),
    ref: alias.optional(),
  }),
  scene['blocking.update'].extend({ type: z.literal('blocking.update') }),
  scene['camera.create'].extend({ type: z.literal('camera.create'), ref: alias.optional() }),
  scene['camera.adjust'].extend({ type: z.literal('camera.adjust') }),
  z.strictObject({
    type: z.literal('storyboard.create'),
    ref: alias.optional(),
    title: title.optional(),
    sourceCardId: refOrId.optional().describe('可选来源构图，复制格框与纸页尺寸，保留原稿不变'),
    slotRefs: z.array(alias).max(500).optional().describe('按阅读顺序为复制的画格起名'),
    x: boardCoordinate.optional(),
    y: boardCoordinate.optional(),
  }),
  z.strictObject({
    type: z.literal('layout.apply'),
    id: refOrId,
    templateId: z.enum(templateIds),
    gutterH: z.number().min(0).max(100).optional(),
    gutterV: z.number().min(0).max(100).optional(),
    slotRefs: z.array(alias).max(8).optional(),
  }),
  z.strictObject({
    type: z.literal('storyboard.bind'),
    id: refOrId.describe('分镜稿节点 ID'),
    panelRefOrId: refOrId.describe('画格 ID 或同批 slotRef、newRef'),
    cameraId: refOrId.nullable().describe('同画布 3D 镜头节点 ID 或批内引用。null 解除绑定'),
    subjectsOnly: z.boolean().optional(),
  }),
  z.strictObject({
    type: z.literal('storyboard.split'),
    id: refOrId.describe('分镜稿节点 ID'),
    panelRefOrId: refOrId,
    from: paperPoint.describe('纸页像素坐标 [x,y]'),
    to: paperPoint.describe('切线终点，须穿过两条边'),
    gap: z.number().min(0).max(100).optional(),
    swapShot: z.boolean().optional().describe('为 true 时把镜头留给另一格，相当于手动按 Alt'),
    newRef: alias.optional().describe('给新生成的画格起一个仅限同批使用的别名'),
  }),
  z.strictObject({
    type: z.literal('shot.set'),
    id: refOrId,
    panelRefOrId: refOrId,
    ...shotFields.shape,
  }),
  z.strictObject({
    type: z.literal('lettering.place'),
    id: refOrId,
    panelRefOrId: refOrId.optional(),
    kind: z.enum(['balloon', 'text', 'effect']),
    text: layer.text.unwrap().optional(),
    speaker: layer.speaker,
    balloonStyle: layer.balloonStyle,
    balloonInk: layer.balloonInk,
    voice: z.enum(voiceTypes).optional(),
    fitText: z.boolean().optional(),
    dialogueAlign: layer.dialogueAlign,
    tails: layer.tails,
    vertical: z.boolean().optional(),
    fontSize: layer.fontSize.unwrap().optional(),
    x: layer.x.optional(),
    y: layer.y.optional(),
    width: layer.width.optional(),
    height: layer.height.optional(),
    crossPanel: z.boolean().optional(),
    lobes: layer.lobes,
    soundPreset: z.enum(soundPresetIds).optional(),
    effect: layer.effect.unwrap().optional(),
    toneDensity: z.number().min(0).max(1).optional(),
    focusRadius: layer.focusRadius,
    ref: alias.optional(),
  }),
  z.strictObject({
    type: z.literal('workflow.create'),
    kind: z.enum(['nai-v5', 'gpt-image']),
    title: title.optional(),
    x: boardCoordinate.optional(),
    y: boardCoordinate.optional(),
    targetCompositionId: identifier.optional(),
    targetPanelRefOrId: refOrId.optional(),
    recipe: recipeFields,
    ref: alias.optional(),
  }),
  z.strictObject({
    type: z.literal('reference.bind'),
    targetRefOrId: refOrId,
    sourceCardId: refOrId,
    mode: z.enum(['reference', 'img2img', 'blocking']).optional(),
    role: z.enum(['character', 'outfit', 'style']).optional(),
    strength: z.number().min(0.01).max(5).optional(),
    keepOutfit: z.boolean().optional(),
    img2imgStrength: z.number().min(0.01).max(0.99).optional(),
    noise: z.number().min(0).max(0.99).optional(),
  }),
  z.strictObject({
    type: z.literal('result.adopt'),
    sourceCardId: refOrId,
    assetId: identifier.optional(),
    targetCompositionId: identifier,
    targetPanelRefOrId: refOrId,
  }),
  z.strictObject({
    type: z.literal('update'),
    id: refOrId,
    patch: z.strictObject({ ...geometry, title, text, recipe: recipeFields }).partial(),
  }),
  z.strictObject({ type: z.literal('remove'), id: refOrId }),
  z.strictObject({
    type: z.literal('duplicate'),
    id: refOrId,
    x: boardCoordinate.optional(),
    y: boardCoordinate.optional(),
  }),
  z.strictObject({
    type: z.literal('note.add'),
    id: identifier,
    panelRefOrId: refOrId.optional(),
    title: title.optional(),
    text: text.trim().min(1),
  }),
  z.strictObject({
    type: z.literal('note.status'),
    id: identifier,
    done: z.boolean(),
  }),
  z.strictObject({
    type: z.literal('text'),
    text,
    title: title.optional(),
    x: geometry.x.optional(),
    y: geometry.y.optional(),
    width: geometry.width.optional(),
    height: geometry.height.optional(),
  }),
  z.strictObject({
    type: z.literal('layer-add'),
    id: refOrId,
    ref: alias.optional(),
    kind: elementKind,
    values: layerValues,
    imageId: identifier.optional(),
  }),
  z.strictObject({
    type: z.literal('layer-update'),
    id: refOrId,
    layerId: refOrId,
    values: layerValues,
  }),
  z.strictObject({
    type: z.literal('layer-remove'),
    id: refOrId,
    layerId: refOrId,
  }),
])

type Operation = z.infer<typeof operation>
type Lettering = Extract<Operation, { type: 'lettering.place' }>
const naiPatch = z.strictObject(naiFields).partial()
const gptPatch = z.strictObject(gptFields).partial()

const cardPosition = ({
  command,
  items,
  composition,
  size: { width, height } = { width: 320, height: 380 },
  rowGap = 24,
}: {
  command: { x?: number; y?: number }
  items: BoardElement[]
  composition?: BoardElement
  size?: { width: number; height: number }
  rowGap?: number
}) => {
  let x = command.x ?? (composition ? composition.x + composition.width + 64 : 120)
  let y = command.y ?? composition?.y ?? 100
  if (command.x === undefined || command.y === undefined) {
    for (;;) {
      const collisions = items.filter(
        (item) =>
          x < item.x + item.width + 24 &&
          x + width + 24 > item.x &&
          y < item.y + item.height + rowGap &&
          y + height + rowGap > item.y,
      )
      if (!collisions.length) {
        break
      }
      if (command.y === undefined) {
        y = Math.max(...collisions.map((item) => item.y + item.height + rowGap))
      } else {
        x = Math.max(...collisions.map((item) => item.x + item.width + 24))
      }
    }
  }
  return { x: boardCoordinate.parse(x), y: boardCoordinate.parse(y), width, height }
}

const letteringLayer = (command: Lettering, page: Page, panel?: Layer) => {
  const frame = panel ?? {
    x: page.margin,
    y: page.margin,
    width: page.width - 2 * page.margin,
    height: page.height - 2 * page.margin,
  }
  const isEffect = command.kind === 'effect'
  const textWidth = frame.width * (command.vertical ? 0.24 : 0.48)
  const width = command.width ?? Math.max(8, isEffect ? frame.width : textWidth)
  const textHeight = frame.height * (command.vertical ? 0.55 : 0.28)
  const height = command.height ?? Math.max(8, isEffect ? frame.height : textHeight)
  const insetY = isEffect ? 0 : frame.height * 0.06
  const style = command.balloonInk
    ? inkBalloons[command.balloonInk].base
    : (command.balloonStyle ?? 'oval')
  const item = makeLayer(command.kind, {
    x: command.x ?? frame.x + (isEffect ? 0 : (frame.width - width) * 0.9),
    y: command.y ?? frame.y + (command.crossPanel && panel ? -height * 0.18 : insetY),
    width,
    height,
    rotation: panel?.rotation ?? 0,
    parentId: panel?.id,
    folderId: panel?.folderId,
    breakout: command.crossPanel,
    text: command.text,
    speaker: command.speaker,
    vertical: command.vertical,
    fontSize: command.fontSize,
    ...(command.kind === 'balloon'
      ? {
          balloonStyle: style,
          balloonInk: command.balloonInk,
          tails:
            style === 'borderless'
              ? []
              : (command.tails ??
                (style === 'caption' || style === 'thought' ? [] : [defaultTail()])),
          dialogueAlign: command.dialogueAlign,
          balanceDialogue: true,
          ...(style === 'borderless' ? { strokeWidth: 0, textPadding: 1 } : {}),
          lobes: command.lobes,
          autoFit: true,
        }
      : { fill: '#171717' }),
    ...(isEffect
      ? {
          effect: command.effect,
          focusRadius: command.focusRadius,
          motion: command.effect === 'action' ? defaultMotion() : undefined,
          ...(command.toneDensity === undefined
            ? {}
            : {
                toneSpacing: 10,
                toneRadius: Math.max(0.25, 10 * Math.sqrt(command.toneDensity / Math.PI)),
                opacity: command.toneDensity === 0 ? 0 : 1,
              }),
        }
      : {}),
  })
  if (command.kind === 'text' && command.soundPreset) {
    const sound = soundInBox(item, command.soundPreset)
    sound.name = '拟声 · ' + item.text.slice(0, 24)
    if (command.x !== undefined) {
      sound.x = command.x
    }
    if (command.y !== undefined) {
      sound.y = command.y
    }
    return sound
  }
  if (command.voice && item.kind !== 'effect') {
    Object.assign(item, voiceStyle(command.voice, item.fontSize))
  }
  if (command.fitText) {
    Object.assign(
      item,
      balloonFit({ layer: item, layout: undefined, isTipPreserved: !!command.tails }),
    )
  }
  return item
}

/**
 * 将画布操作转换为可执行的工程动作，并核对已查看的页面。
 * @example canvasActions({ project, operations, boardId, inspectedPages })
 */
export const canvasActions = ({
  project,
  operations,
  boardId,
  inspectedPages,
}: {
  project: Project
  operations: Operation[]
  boardId?: string
  inspectedPages?: ReadonlySet<string>
}): BoardEditStep[] => {
  const draft = structuredClone(project)
  const actions: BoardEditStep[] = []
  const refs = new Map<string, string>()
  const resolve = (key: string) => refs.get(key) ?? key
  const bind = (key: string | undefined, id: string) => {
    if (!key) return
    if (refs.has(key) || identifier.safeParse(key).success) {
      throw new UserIssue('批内引用名称重复或与 UUID 冲突')
    }
    refs.set(key, id)
  }
  const add = (action: BoardEditStep) => {
    applyBoardEditStep({ draft, step: action, boardId, reviewer: 'ai' })
    actions.push(action)
  }
  const items = () => findCanvasBoard(draft, boardId)?.items ?? []
  const card = (key: string) => {
    const item = items().find((entry) => entry.id === resolve(key))
    if (!item) {
      throw new UserIssue('AI 请求的元素不在当前画布，未应用修改')
    }
    return item
  }
  const plan = (key: string) => {
    const item = card(key)
    if (item.kind !== 'blocking') {
      throw new UserIssue('需要当前画布上的站位图')
    }
    return item
  }
  const pageFor = (key: string) => {
    const item = card(key)
    const page = item.kind === 'page' && draft.pages.find((p) => p.id === item.pageId)
    if (!page) {
      throw new UserIssue('需要当前画布上的构图元素')
    }
    return page
  }
  const panelFor = (page: Page, key: string) => {
    const panel = page.layers.find((l) => l.id === resolve(key) && l.kind === 'panel')
    if (!panel) {
      throw new UserIssue('目标画格不在指定构图内')
    }
    return panel
  }
  const nextZ = () => Math.min(100000, Math.max(0, ...items().map((i) => i.z)) + 1)
  for (const command of operations) {
    switch (command.type) {
      case 'blocking.create':
      case 'blocking.continue': {
        const source = command.type === 'blocking.continue' ? plan(command.sourceCardId) : undefined
        const id = randomUUID()
        add({
          type: 'board.item.add',
          item: {
            kind: 'blocking',
            id,
            z: nextZ(),
            title: command.title ?? '站位图',
            ...cardPosition({ command, items: items(), composition: source, size: blockingSize }),
            layout: sceneService.editLayout(command, source?.layout),
            previous: source && { sourceCardId: source.id },
          },
        })
        bind(command.ref, id)
        break
      }
      case 'blocking.update': {
        const target = plan(command.id)
        if (
          !command.actors &&
          !command.obstacles &&
          !command.camera &&
          command.stage === undefined &&
          !command.removeActors &&
          !command.removeObstacles
        ) {
          throw new UserIssue('请指定要修改的站位、人物或阻挡物')
        }
        add({
          type: 'board.item.update',
          id: target.id,
          patch: { layout: sceneService.editLayout(command, target.layout) },
        })
        break
      }
      case 'camera.create':
      case 'camera.adjust': {
        const source = command.sourceCardId ? plan(command.sourceCardId) : undefined
        let camera: CameraCard
        if (command.type === 'camera.create') {
          camera = {
            id: randomUUID(),
            kind: 'camera',
            z: nextZ(),
            setup: command.setup ?? 'dialogue',
            lens: source ? planLens(source.layout) : initialLens(),
            ...cardPosition({ command, items: items(), composition: source, size: lensSize }),
            title: command.title ?? '3D 镜头',
          }
        } else {
          const existing = card(command.id)
          if (existing.kind !== 'camera') {
            throw new UserIssue('需要当前画布上的 3D 镜头')
          }
          if (
            !command.setup &&
            command.sourceCardId === undefined &&
            !command.preset &&
            !Object.keys(command.lens ?? {}).length
          ) {
            throw new UserIssue('请指定要调整的镜头参数或站位图来源')
          }
          camera = { ...existing, setup: command.setup ?? existing.setup }
        }
        if (source) {
          camera.blocking = { sourceCardId: source.id }
        }
        if (command.sourceCardId === null) {
          delete camera.blocking
        }
        if (command.setup && camera.blocking) {
          throw new UserIssue('已有站位来源。使用独立布局时请同时传 sourceCardId 为 null')
        }
        camera.lens = sceneService.adjustLens(cameraScene(draft, camera), command)
        if (command.type === 'camera.create') {
          add({ type: 'board.item.add', item: camera })
          bind(command.ref, camera.id)
        } else {
          add({
            type: 'board.item.update',
            id: camera.id,
            patch: { lens: camera.lens, setup: camera.setup, blocking: camera.blocking ?? null },
          })
        }
        break
      }
      case 'storyboard.create': {
        const id = randomUUID()
        const source = command.sourceCardId ? card(command.sourceCardId) : undefined
        const draftPage = newStoryboardPage(source ? pageFor(source.id) : undefined)
        const position = cardPosition({
          command,
          items: items(),
          composition: source,
          size: compositionSize(draftPage.width, draftPage.height),
        })
        add({
          type: 'board.storyboard.add',
          id,
          newPageId: draftPage.id,
          x: position.x,
          y: position.y,
          z: nextZ(),
          name: command.title,
          sourceCardId: source?.id,
          newPanelIds: draftPage.layers.map((l) => l.id),
        })
        bind(command.ref, id)
        const copied = readingPanels(pageFor(id), (draft.binding ?? defaultBinding).direction)
        if ((command.slotRefs?.length ?? 0) > copied.length) {
          throw new UserIssue('临时格位数量超过复制的漫画格数量')
        }
        command.slotRefs?.forEach((ref, i) => bind(ref, copied[i].id))
        break
      }
      case 'layout.apply': {
        const page = pageFor(command.id)
        const count = buildTemplatePanels(page, command.templateId, command).length
        const newPanelIds = Array.from({ length: count }, () => randomUUID())
        if ((command.slotRefs?.length ?? 0) > count) {
          throw new UserIssue('临时格位数量超过模板格数')
        }
        add({
          type: 'panel.apply-template',
          pageId: page.id,
          templateId: command.templateId,
          gutterH: command.gutterH,
          gutterV: command.gutterV,
          newPanelIds,
        })
        command.slotRefs?.forEach((key, i) => bind(key, newPanelIds[i]))
        break
      }
      case 'storyboard.bind':
      case 'storyboard.split': {
        const page = pageFor(command.id)
        if (!page.storyboard) {
          throw new UserIssue('请指定分镜稿节点')
        }
        if (card(command.id).locked) {
          throw new UserIssue('分镜稿节点已锁定')
        }
        const panel = panelFor(page, command.panelRefOrId)
        if (command.type === 'storyboard.bind') {
          const camera = command.cameraId === null ? undefined : card(command.cameraId)
          if (camera && camera.kind !== 'camera') {
            throw new UserIssue('请选择同画布上的 3D 镜头节点')
          }
          if (!camera && command.subjectsOnly !== undefined) {
            throw new UserIssue('解除绑定时无需指定人物模式')
          }
          add({
            type: 'layer.update',
            pageId: page.id,
            id: panel.id,
            patch: {
              storyboardShot: camera
                ? {
                    cameraId: camera.id,
                    subjectsOnly: command.subjectsOnly ?? panel.storyboardShot?.subjectsOnly,
                  }
                : null,
            },
          })
        } else {
          const cut = storyboardService.createSplitAction({
            page,
            panel,
            from: command.from,
            to: command.to,
            gapPx: command.gap ?? 20,
            isSwap: command.swapShot,
            direction: (draft.binding ?? defaultBinding).direction,
          })
          add(cut)
          bind(command.newRef, cut.newPanelId)
        }
        break
      }
      case 'shot.set': {
        const { id, panelRefOrId } = command
        const patch = shotFields.parse(command)
        const page = pageFor(id)
        const panel = panelFor(page, panelRefOrId)
        if (Object.keys(patch).length) {
          add({ type: 'layer.update', pageId: page.id, id: panel.id, patch })
        }
        break
      }
      case 'lettering.place': {
        const page = pageFor(command.id)
        const panel = command.panelRefOrId ? panelFor(page, command.panelRefOrId) : undefined
        const automatic =
          page.storyboard &&
          panel?.storyboardShot &&
          command.kind === 'balloon' &&
          command.x === undefined &&
          command.y === undefined &&
          !command.crossPanel &&
          !command.lobes &&
          !command.tails
        const fit =
          automatic &&
          command.fitText === undefined &&
          command.width === undefined &&
          command.height === undefined
        const layer = letteringLayer(fit ? { ...command, fitText: true } : command, page, panel)
        if (automatic && panel) {
          placeStoryboardBalloon({ project: draft, page, panel, item: layer })
        }
        add({ type: 'layer.add', pageId: page.id, layer })
        bind(command.ref, layer.id)
        break
      }
      case 'workflow.create': {
        const composition = command.targetCompositionId
          ? card(command.targetCompositionId)
          : undefined
        const page = composition && pageFor(composition.id)
        if (command.targetPanelRefOrId && !page) {
          throw new UserIssue('绑定画格需要目标构图')
        }
        const targetPanel =
          page && command.targetPanelRefOrId
            ? { pageId: page.id, panelId: panelFor(page, command.targetPanelRefOrId).id }
            : undefined
        const common = {
          id: randomUUID(),
          z: nextZ(),
          ...cardPosition({ command, items: items(), composition }),
          title: command.title ?? (command.kind === 'nai-v5' ? 'V5 生图' : 'GPT 生图'),
          targetPanel,
          status: 'idle' as const,
          runAssetIds: [],
        }
        const item =
          command.kind === 'nai-v5'
            ? {
                ...common,
                kind: command.kind,
                recipe: naiV5RecipeSchema.parse(naiPatch.parse(command.recipe)),
              }
            : {
                ...common,
                kind: command.kind,
                recipe: gptImageRecipeSchema.parse(gptPatch.parse(command.recipe)),
              }
        add({ type: 'board.item.add', item })
        bind(command.ref, item.id)
        break
      }
      case 'reference.bind': {
        const target = card(command.targetRefOrId)
        const source = card(command.sourceCardId)
        if (command.mode === 'blocking') {
          if (
            (source.kind !== 'blocking' && source.kind !== 'camera') ||
            !isGenerationCard(target)
          ) {
            throw new UserIssue('站位连线需要站位图或 3D 镜头和生图节点')
          }
          if (target.blocking) {
            throw new UserIssue('生图节点已设置站位图或镜头，请先确认原有站位')
          }
          add({
            type: 'board.item.update',
            id: target.id,
            patch: { blocking: { sourceCardId: source.id } },
          })
          break
        }
        const asset = draft.assets.find((a) => a.id === outputAsset(source))
        if (!asset || source.id === target.id || !isGenerationCard(target)) {
          throw new UserIssue('参考连线需要有效来源素材与独立生图节点')
        }
        const reference = {
          assetId: asset.id,
          viewId: source.kind === 'image' ? source.viewId : undefined,
          sourceCardId: source.id,
        }
        if (target.kind === 'gpt-image') {
          if (command.mode === 'img2img') {
            throw new UserIssue('GPT 节点仅支持参考图')
          }
          add({
            type: 'board.item.update',
            id: target.id,
            patch: { gptRecipe: { references: [...target.recipe.references, reference] } },
          })
        } else {
          const recipe = { ...target.recipe }
          if (command.mode === 'img2img') {
            recipe.img2img = {
              ...reference,
              strength: command.img2imgStrength ?? 0.7,
              noise: command.noise ?? 0,
            }
          } else {
            recipe.references = [
              ...recipe.references,
              {
                ...reference,
                role:
                  command.role ??
                  (asset.kind === 'style' || asset.kind === 'outfit' ? asset.kind : 'character'),
                strength: command.strength ?? 1,
                preferSameOutfit: command.keepOutfit,
              },
            ]
          }
          add({ type: 'board.item.update', id: target.id, patch: { recipe } })
        }
        break
      }
      case 'result.adopt': {
        const source = card(command.sourceCardId)
        if (!isGenerationCard(source)) {
          throw new UserIssue('采用结果需要生图卡')
        }
        const page = pageFor(command.targetCompositionId)
        add(
          makeAdoptAction({
            project: draft,
            source,
            page,
            panel: panelFor(page, command.targetPanelRefOrId),
            assetId: command.assetId,
          }),
        )
        break
      }
      case 'update': {
        const item = card(command.id)
        const { recipe, ...patch } = command.patch
        if (recipe) {
          if (!isGenerationCard(item)) {
            throw new UserIssue('配方只能用于生图节点')
          }
          const fields =
            item.kind === 'nai-v5'
              ? { recipe: { ...item.recipe, ...naiPatch.parse(recipe) } }
              : { gptRecipe: gptPatch.parse(recipe) }
          add({ type: 'board.item.update', id: item.id, patch: { ...patch, ...fields } })
        } else if (Object.keys(patch).length) {
          add({ type: 'board.item.update', id: item.id, patch })
        }
        break
      }
      case 'remove':
        add({ type: 'board.item.remove', id: card(command.id).id })
        break
      case 'duplicate': {
        const item = card(command.id)
        if (item.kind === 'page') {
          throw new UserIssue('构图复制须由作者在画布上进行')
        }
        add({
          type: 'board.item.add',
          item: {
            ...item,
            id: randomUUID(),
            x: command.x ?? Math.min(50000, item.x + 40),
            y: command.y ?? Math.min(50000, item.y + 40),
            z: nextZ(),
          },
        })
        break
      }
      case 'review.create': {
        const page = pageFor(command.sourceCardId)
        const id = randomUUID()
        add({
          type: 'board.item.add',
          item: {
            kind: 'review',
            id,
            title: command.title ?? '验收单',
            review: { pageId: page.id },
            ...cardPosition({
              command,
              items: items(),
              composition: card(command.sourceCardId),
              size: reviewSize,
              rowGap: 64,
            }),
            z: nextZ(),
          },
        })
        bind(command.ref, id)
        break
      }
      case 'review.update': {
        const item = card(command.id)
        if (item.kind !== 'review') {
          throw new UserIssue('需要当前画布上的验收单')
        }
        if (!command.sourceCardId && !command.checks) {
          throw new UserIssue('请指定构图或提交至少一项验收结果')
        }
        if (command.sourceCardId) {
          const page = pageFor(command.sourceCardId)
          add({ type: 'board.item.update', id: item.id, patch: { review: { pageId: page.id } } })
        }
        if (command.checks) {
          if (
            inspectedPages &&
            command.checks.some((c) => c.status !== 'pending') &&
            (!item.review.pageId || !inspectedPages.has(item.review.pageId))
          ) {
            throw new UserIssue('尚未看到这版构图，请引用验收单或实际构图后再审')
          }
          add({
            type: 'board.item.update',
            id: item.id,
            patch: { review: { checks: command.checks } },
          })
        }
        break
      }
      case 'note.add': {
        const page = pageFor(command.id)
        const panel = command.panelRefOrId ? panelFor(page, command.panelRefOrId) : undefined
        const target = { pageId: page.id, ...(panel && { panelId: panel.id }) }
        const size = { width: 324, height: 196 }
        add({
          type: 'board.item.add',
          item: {
            id: randomUUID(),
            kind: 'text',
            title: command.title ?? '备注',
            text: command.text,
            note: { done: false, target },
            ...cardPosition({
              command: {},
              items: items(),
              composition: card(command.id),
              size,
              rowGap: 64,
            }),
            z: nextZ(),
          },
        })
        break
      }
      case 'note.status': {
        const item = card(command.id)
        if (item.kind !== 'text' || !item.note) {
          throw new UserIssue('需要当前画布上的备注节点')
        }
        add({
          type: 'board.item.update',
          id: item.id,
          patch: { note: { ...item.note, done: command.done } },
        })
        break
      }
      case 'text':
        add({
          type: 'board.item.add',
          item: {
            id: randomUUID(),
            kind: 'text',
            text: command.text,
            title: command.title ?? '文字',
            x: command.x ?? 120,
            y: command.y ?? 100,
            width: command.width ?? 320,
            height: command.height ?? 180,
            z: nextZ(),
          },
        })
        break
      case 'layer-add': {
        const page = pageFor(command.id)
        const source = command.imageId ? card(command.imageId) : undefined
        if (command.kind === 'image' && (source?.kind !== 'image' || !source.assetId)) {
          throw new UserIssue('只能使用当前画布上的图片添加图片图层')
        }
        const layer = makeLayer(command.kind, {
          ...command.values,
          assetId:
            command.kind === 'image' && source?.kind === 'image' ? source.assetId : undefined,
        })
        add({ type: 'layer.add', pageId: page.id, layer })
        bind(command.ref, layer.id)
        break
      }
      case 'layer-remove':
      case 'layer-update': {
        const page = pageFor(command.id)
        const id = resolve(command.layerId)
        if (!page.layers.some((l) => l.id === id)) {
          throw new UserIssue('AI 请求的图层不在所选构图，未应用修改')
        }
        if (command.type === 'layer-remove') {
          add({ type: 'layer.remove', pageId: page.id, id })
        } else if (Object.keys(command.values).length) {
          add({ type: 'layer.update', pageId: page.id, id, patch: command.values })
        }
        break
      }
    }
  }
  return actions
}
