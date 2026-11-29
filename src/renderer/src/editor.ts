import { defaultPrintSettings } from '../../shared/print-edition'
import { computed, ref, watch } from 'vue'
import { visibleLocalBounds, layerPaperPoint } from '../../shared/panel-geometry'
import { defaultTail } from '../../shared/balloon-geometry'
import { isReference } from '../../shared/draft-studio'
import { annotationHitPanel, type PageAnnotation } from '../../shared/annotations'
import {
  activePage,
  makeLayer,
  type Action,
  type Asset,
  type ReferenceView,
  type HostState,
  type Layer,
  type ChiyoApi,
} from '../../shared/model'

export const state = ref<HostState>()
export const error = ref('')
export const notice = ref('')
const undoTarget = ref<{ id: string; revision: number; message: string }>()
export const canUndoNotice = computed(
  () =>
    !!undoTarget.value &&
    state.value?.canUndo &&
    state.value.project.id === undoTarget.value.id &&
    state.value.project.revision === undoTarget.value.revision &&
    notice.value === undoTarget.value.message,
)
export function notifyUndo(message: string) {
  const project = state.value?.project
  if (project) {
    notice.value = message
    undoTarget.value = { id: project.id, revision: project.revision, message }
  }
}
export async function undoNotice() {
  if (canUndoNotice.value) {
    const revision = undoTarget.value?.revision
    notice.value = ''
    await execute({ type: 'history.undo' }, revision)
  }
}
watch(
  error,
  (value) => {
    if (value) {
      notice.value = ''
    }
  },
  { flush: 'sync' },
)
watch(
  notice,
  (value) => {
    undoTarget.value = undefined
    if (value) {
      error.value = ''
    }
  },
  { flush: 'sync' },
)

export const page = computed(() => (state.value ? activePage(state.value.project) : undefined))
export const selected = computed(() =>
  page.value?.layers.find((layer) => layer.id === state.value?.project.selectedId),
)
export const referenceLibrary = computed(() => {
  const project = state.value?.project
  return project?.assets.filter((asset) => isReference(project, asset)) ?? []
})

export const selectedAnnotationId = ref<string>()
export const selectedAnnotation = computed(() =>
  page.value?.annotations?.find((item) => item.id === selectedAnnotationId.value),
)
export const annotatingCardId = ref<string>()
export const reviewingAnnotation = ref<{ pageId: string; annotationId: string }>()
export function reviewAnnotation(annotationId: string, pageId = page.value?.id) {
  if (pageId) reviewingAnnotation.value = { pageId, annotationId }
}
watch(
  () => state.value?.project.id,
  () => {
    reviewingAnnotation.value = undefined
    annotatingCardId.value = undefined
  },
)
export const showAnnotations = ref(true)
export const aiSettingsTab = ref<'nai' | 'ai' | 'gpt' | 'storage'>('ai')
export const aiSettingsOpen = ref(false)
export const mcpDialogOpen = ref(false)

export const candidateReview = ref<{
  assetId: string
  targetLayerId?: string
  sourceAssetId?: string
}>()
export const activeRegionId = ref<string>()
export const activeRegion = computed(() =>
  selected.value?.regions?.find((region) => region.id === activeRegionId.value),
)

watch(
  () => `${state.value?.project.id}:${page.value?.id}`,
  () => {
    selectedAnnotationId.value = undefined
    activeRegionId.value = undefined
  },
)

watch(
  () => selected.value?.id,
  (id) => {
    if (id) {
      selectedAnnotationId.value = undefined
    }
    activeRegionId.value = undefined
  },
)

let queue = Promise.resolve()

export async function run(task: () => Promise<unknown>): Promise<void> {
  error.value = ''
  try {
    await task()
  } catch (failure) {
    error.value =
      failure instanceof Error
        ? failure.message.replace(/^Error invoking remote method '[^']+': Error: /, '')
        : String(failure)
  }
}

export function execute(action: Action, expectedRevision?: number): Promise<void> {
  queue = queue.then(() =>
    run(async () => {
      if (!state.value) {
        return
      }
      state.value = await window.chiyo.execute({
        action: JSON.parse(JSON.stringify(action)),
        expectedRevision: expectedRevision ?? state.value.project.revision,
        operationId: crypto.randomUUID(),
      })
    }),
  )
  return queue
}

export function patchSelected(patch: Partial<Layer>): void {
  if (selected.value && page.value) {
    void execute({ type: 'layer.update', pageId: page.value.id, id: selected.value.id, patch })
  }
}

export async function duplicatePageVariant(sourcePageId: string): Promise<string | undefined> {
  const source = state.value?.project.pages.find((entry) => entry.id === sourcePageId)
  if (!source) {
    return undefined
  }
  const newPageId = crypto.randomUUID()
  const existingCount = state.value!.project.pages.filter(
    (p) => (p.variantGroupId ?? p.id) === (source.variantGroupId ?? source.id),
  ).length
  const baseName = source.name.replace(/\s*·\s*方案\s*\d+$/, '')
  await execute({
    type: 'page.duplicate-variant',
    sourcePageId,
    newPageId,
    name: `${baseName} · 方案 ${existingCount + 1}`,
  })
  if (!error.value) {
    return newPageId
  }
  return undefined
}

export async function adoptPageVariant(pageId: string): Promise<void> {
  await execute({ type: 'page.adopt-variant', pageId })
}

export function addLayer(kind: Layer['kind']): void {
  const patch: Partial<Layer> = {
    folderId: selected.value?.kind === 'group' ? selected.value.id : selected.value?.folderId,
  }
  if (kind === 'text' || kind === 'balloon') {
    patch.text = '在这里输入对白'
    patch.width = 250
    patch.height = 160
    patch.fontSize = 28
  }
  if (kind === 'balloon') {
    patch.balloonStyle = 'organic'
    patch.tails = [defaultTail()]
    patch.autoFit = true
    patch.textPadding = 14
  }
  if (kind === 'image') {
    return
  }
  if (kind === 'effect') {
    patch.fill = '#000000'
    patch.opacity = 0.25
  }
  void execute({ type: 'layer.add', layer: makeLayer(kind, patch) })
}

export function addFolder(): void {
  const count = page.value?.layers.filter((layer) => layer.kind === 'group').length ?? 0
  void execute({
    type: 'layer.add',
    layer: makeLayer('group', {
      name: `文件夹 ${count + 1}`,
      folderId: selected.value?.kind === 'group' ? selected.value.id : selected.value?.folderId,
    }),
  })
}

export async function file(command: Parameters<ChiyoApi['file']>[0]): Promise<void> {
  await queue
  await run(async () => {
    state.value = await window.chiyo.file(command)
  })
}

export async function importAssets(
  kind: Asset['kind'],
  familyId?: string,
  role?: Asset['libraryRole'],
  originBoardId?: string,
): Promise<void> {
  await run(async () => {
    state.value = await window.chiyo.importAssets(kind, familyId, role, originBoardId)
  })
}

export async function importDraftPage(): Promise<void> {
  await run(async () => {
    state.value = await window.chiyo.importDraftPage()
    notice.value = '已导入整页底稿，可在画布上直接画格或切格'
  })
}

export async function placeAsset(
  asset: Asset,
  destination: Layer | null | undefined = selected.value,
  view?: ReferenceView,
  grayscale?: boolean,
  drop?: { x: number; y: number },
): Promise<boolean> {
  const panel = destination?.kind === 'panel' ? destination : undefined
  const bounds = panel && visibleLocalBounds(panel)
  const ratio = (view?.width ?? asset.width) / (view?.height ?? asset.height)
  const width = Math.max(
    8,
    bounds?.width ?? Math.min(700, view?.width ?? asset.width, 10000 * ratio),
  )
  const height = Math.max(8, bounds?.height ?? Math.min(10000, width / ratio))
  const center =
    panel && bounds
      ? layerPaperPoint(panel, [(bounds.minX + bounds.maxX) / 2, (bounds.minY + bounds.maxY) / 2])
      : undefined
  const layer = makeLayer('image', {
    name: view ? (asset.name + ' · ' + view.name).slice(0, 200) : asset.name,
    assetId: asset.id,
    x: (center?.[0] ?? drop?.x ?? 80 + width / 2) - width / 2,
    y: (center?.[1] ?? drop?.y ?? 80 + height / 2) - height / 2,
    width,
    height,
    rotation: panel?.rotation ?? 0,
    parentId: panel?.id,
    folderId: destination?.kind === 'group' ? destination.id : destination?.folderId,
    referenceIds:
      asset.kind !== 'artwork' && referenceLibrary.value.some((a) => a.id === asset.id)
        ? [asset.id]
        : [],
    strokeWidth: 0,
    ...(view
      ? {
          grayscale,
          sourceCrop: [
            view.left / asset.width,
            view.top / asset.height,
            (view.left + view.width) / asset.width,
            (view.top + view.height) / asset.height,
          ] as [number, number, number, number],
        }
      : {}),
  })
  await execute({ type: 'layer.add', layer, placeInPanel: !!panel })
  return page.value?.layers.some((item) => item.id === layer.id) ?? false
}

export function bindReference(asset: Asset, viewId?: string): void {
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
    void updateAnnotation(selectedAnnotation.value.id, {
      references: [...existing, { assetId: asset.id, ...(viewId ? { viewId } : {}), role }],
    })
    return
  }
  if (!selected.value) {
    error.value = '请先选择漫画格、画稿或修图批注'
    return
  }
  patchSelected({ referenceIds: [...new Set([...selected.value.referenceIds, asset.id])] })
}

export function selectAnnotation(id: string | undefined): void {
  if (id && state.value?.project.selectedId) {
    void execute({ type: 'selection.set', id: null })
  }
  selectedAnnotationId.value = id
}

export async function createAnnotationAt(
  pageX: number,
  pageY: number,
  options?: {
    mode?: PageAnnotation['mode']
    shape?: PageAnnotation['region']['shape']
    rect?: [number, number, number, number]
    panelId?: string | null
  },
): Promise<PageAnnotation | undefined> {
  if (!page.value) {
    return undefined
  }
  const hit = annotationHitPanel(page.value, pageX, pageY)
  const panelId = options?.panelId !== undefined ? options.panelId : (hit?.panel.id ?? null)
  const center: [number, number] = hit
    ? hit.local
    : [
        Math.min(1, Math.max(0, pageX / page.value.width)),
        Math.min(1, Math.max(0, pageY / page.value.height)),
      ]
  const nextIndex = 1 + Math.max(0, ...(page.value.annotations ?? []).map((item) => item.index))
  const now = new Date().toISOString()
  const shape = options?.shape ?? 'circle'
  const annotation: PageAnnotation = {
    id: crypto.randomUUID(),
    index: nextIndex,
    panelId,
    mode: options?.mode ?? 'local',
    region:
      shape === 'rect'
        ? {
            shape: 'rect',
            center,
            rect: options?.rect ?? [
              Math.max(0, center[0] - 0.16),
              Math.max(0, center[1] - 0.16),
              0.32,
              0.32,
            ],
          }
        : {
            shape: 'circle',
            center,
            radius: 0.15,
          },
    prompt: '',
    references: [],
    sourceMode: 'canvas',
    status: 'draft',
    candidateAssetIds: [],
    createdAt: now,
    updatedAt: now,
  }
  showAnnotations.value = true
  await execute({ type: 'annotation.add', pageId: page.value.id, annotation })
  if (!error.value) {
    selectAnnotation(annotation.id)
    if (!panelId) {
      notice.value = '已创建页级批注；请先在画布上划出漫画格，再在右侧绑定所属格后推送'
    }
    return annotation
  }
  return undefined
}

export async function updateAnnotation(
  id: string,
  patch: Partial<PageAnnotation>,
  pageId = page.value?.id,
): Promise<void> {
  if (!pageId) {
    return
  }
  await execute({
    type: 'annotation.update',
    pageId,
    id,
    patch: { ...patch, updatedAt: new Date().toISOString() },
  })
}

export async function removeAnnotation(id: string, pageId = page.value?.id): Promise<void> {
  if (!pageId) {
    return
  }
  if (selectedAnnotationId.value === id) {
    selectedAnnotationId.value = undefined
  }
  if (
    reviewingAnnotation.value?.annotationId === id &&
    reviewingAnnotation.value.pageId === pageId
  ) {
    reviewingAnnotation.value = undefined
  }
  await execute({ type: 'annotation.remove', pageId, id })
}

export async function adoptAnnotationCandidate(
  annotationId: string,
  assetId: string,
  pageId = page.value?.id,
): Promise<boolean> {
  if (!pageId) {
    return false
  }
  await execute({
    type: 'annotation.adopt',
    pageId,
    annotationId,
    assetId,
    newLayerId: crypto.randomUUID(),
  })
  if (!error.value) {
    notice.value = '已将 GPT 修订结果采用到对应漫画格'
    return true
  }
  return false
}

export async function enqueueAnnotations(
  annotationIds: string[],
  pageId = page.value?.id,
): Promise<void> {
  if (!pageId || !annotationIds.length) {
    return
  }
  const projectId = state.value?.project.id
  await queue
  if (state.value?.project.id !== projectId) return
  await run(async () => {
    const settings = await window.chiyo.aiSettingsGet()
    if (!settings.hasApiKey) {
      aiSettingsTab.value = 'ai'
      aiSettingsOpen.value = true
      throw new Error('请先在 AI 设置中填写 API Key')
    }
    state.value = await window.chiyo.annotationEnqueue(pageId, annotationIds)
    notice.value = `已推送 ${annotationIds.length} 条批注到后台队列，你可以继续编辑其他页面`
  })
}

export async function cancelAnnotationJobs(
  annotationId?: string,
  pageId = page.value?.id,
): Promise<void> {
  await run(async () => {
    state.value = await window.chiyo.annotationCancel(annotationId, pageId)
  })
}

export function assetUrl(id: string): string {
  return `chiyo://asset/${id}`
}

export async function exportManuscript(format: 'cbz' | 'pdf') {
  const project = state.value?.project
  if (!project || state.value?.busy) return
  await run(async () => {
    let path: string | null
    if (format === 'cbz') path = await window.chiyo.exportBook()
    else {
      const book = await window.chiyo.choosePressBook(project.id, project.revision)
      if (!book) return
      path = await window.chiyo.exportPressPdf(
        project.id,
        project.revision,
        book.ticket,
        defaultPrintSettings,
      )
    }
    if (path) notice.value = '已导出：' + path
  })
}
