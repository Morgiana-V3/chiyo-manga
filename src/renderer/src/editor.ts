import { isLayerLocked, subtreeIds } from '../../shared/layers'
import {
  applyingLettering,
  letteringDrafts,
  scriptDrafts,
  resetReview,
  restoreDrafts,
  draftCount,
  cacheFailure,
} from './lettering-session'
import { reviewConflicts, reviewKey, type ReviewEdit } from './lettering-review'
import type { PressBook } from '../../shared/print-edition'
import { computed, ref, toRaw, watch } from 'vue'
import { imageLayer } from '../../shared/card-layer'
import { scriptPages, storyQuotations, type ScriptShot } from '../../shared/story-layout'
import { storyAnchor, lineSnapshot } from '../../shared/story-links'
import { defaultTail } from '../../shared/balloon-geometry'
import { isReference, panelSignature } from '../../shared/draft-studio'
import { annotationHitPanel, type PageAnnotation } from '../../shared/annotations'
import {
  activePage,
  makeLayer,
  type Action,
  type Asset,
  type ReferenceView,
  type HostState,
  type Layer,
  type Page,
  type ChiyoApi,
  type ScriptEdit,
  type TextDrafts,
} from '../../shared/model'

export const state = ref<HostState>()
// Reopening the same file keeps its project, page and layer IDs. Local UI
// state and queued edits belong to this particular opening of the document.
export const documentKey = computed(() =>
  state.value ? state.value.project.id + ':' + (state.value.documentSession ?? 0) : undefined,
)
export const error = ref('')
export const notice = ref('')
export const confirmation = ref<{
  title: string
  message: string
  action: string
  confirm: () => void
}>()
watch(
  documentKey,
  () => {
    confirmation.value = undefined
    notice.value = ''
    error.value = ''
    resetReview()
  },
  { flush: 'sync' },
)
watch(
  [() => state.value?.project.id, () => state.value?.documentSession, draftCount],
  ([id, session, count]) => {
    if (id && typeof window !== 'undefined')
      window.chiyo?.setDraftsPending?.(id, session ?? 0, count)
  },
)
function cacheTextDrafts() {
  const host = state.value
  if (typeof window === 'undefined' || !host || !window.chiyo?.cacheDrafts) return
  const session = host.documentSession ?? 0
  const snapshot: TextDrafts = {
    projectId: host.project.id,
    lettering: [...letteringDrafts.values()],
    scripts: [...scriptDrafts.values()],
  }
  void window.chiyo
    .cacheDrafts(session, JSON.parse(JSON.stringify(snapshot)))
    .then(() => {
      if (session === (state.value?.documentSession ?? 0)) cacheFailure.value = false
    })
    .catch(() => {
      if (session === (state.value?.documentSession ?? 0)) cacheFailure.value = true
    })
}
watch(
  [() => [...letteringDrafts.values()], () => [...scriptDrafts.values()]],
  (_next, _prev, cleanup) => {
    if (!draftCount.value) {
      cacheTextDrafts()
      return
    }
    const timer = setTimeout(cacheTextDrafts, 350)
    cleanup(() => clearTimeout(timer))
  },
)
export function initializeDocument(initial: HostState & { recoveredDrafts?: TextDrafts }) {
  const { recoveredDrafts, ...host } = initial
  state.value = host
  if (recoveredDrafts) {
    restoreDrafts(host.project, recoveredDrafts)
    if (draftCount.value)
      notice.value = '已恢复 ' + draftCount.value + ' 条未应用草稿，请核对后保存'
    else cacheTextDrafts()
  }
}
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

const sliderPreview = ref<{ id: string; patch: Partial<Layer> }>()
export function previewLayer(id: string, patch: Partial<Layer>) {
  sliderPreview.value = { id, patch }
}
export function clearLayerPreview() {
  sliderPreview.value = undefined
}
watch(
  [documentKey, () => state.value?.project.revision, () => state.value?.project.selectedId],
  clearLayerPreview,
  { flush: 'sync' },
)
export async function commitLayerPreview(pageId: string, id: string, patch: Partial<Layer>) {
  const preview = sliderPreview.value
  await execute({ type: 'layer.update', pageId, id, patch })
  if (sliderPreview.value === preview) {
    clearLayerPreview()
  }
}
export const page = computed(() => {
  const current = state.value && activePage(state.value.project)
  const preview = sliderPreview.value
  if (!current || !preview || state.value?.project.selectedId !== preview.id) {
    return current
  }
  return {
    ...current,
    layers: current.layers.map((layer) =>
      layer.id === preview.id ? { ...layer, ...preview.patch } : layer,
    ),
  }
})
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
watch(documentKey, () => {
  reviewingAnnotation.value = undefined
  annotatingCardId.value = undefined
  candidateReview.value = undefined
  pressProof.value = undefined
  manuscriptExportFormat.value = undefined
})
export const showAnnotations = ref(true)
export const aiSettingsTab = ref<'nai' | 'ai' | 'gpt' | 'banana' | 'storage'>('ai')
export const aiSettingsOpen = ref(false)
export const mcpDialogOpen = ref(false)
export const pressProof = ref<{ book: PressBook; projectId: string; revision: number }>()
export const manuscriptExportFormat = ref<'cbz' | 'pdf' | 'html' | 'social'>()

export const candidateReview = ref<{
  assetId: string
  targetLayerId?: string
  sourceAssetId?: string
}>()
export const activeRegionId = ref<string>()
export const activeRegion = computed(() =>
  selected.value?.regions?.find((region) => region.id === activeRegionId.value),
)

watch([documentKey, () => page.value?.id], () => {
  selectedAnnotationId.value = undefined
  activeRegionId.value = undefined
})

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
export function waitForEdits() {
  return queue
}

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

function queueEdit(task: () => Promise<void>): Promise<void> {
  const key = documentKey.value
  queue = queue.then(() => (key === documentKey.value ? run(task) : undefined))
  return queue
}
async function sendAction(action: Action, expectedRevision?: number) {
  if (!state.value) return
  const key = documentKey.value
  const next = await window.chiyo.execute({
    documentSession: state.value.documentSession ?? 0,
    action: JSON.parse(JSON.stringify(action)),
    expectedRevision: expectedRevision ?? state.value.project.revision,
    operationId: crypto.randomUUID(),
  })
  if (key === documentKey.value) state.value = next
}
export function execute(
  action: Action | (() => Action | undefined),
  expectedRevision?: number,
): Promise<void> {
  return queueEdit(async () => {
    const next = typeof action === 'function' ? action() : action
    if (next) {
      await sendAction(next, expectedRevision)
    }
  })
}

// Computed artwork can contain reactive children inside a plain spread object.
export function cloneEditorSnapshot<T extends Page | Layer>(source: T): T {
  try {
    return structuredClone(toRaw(source))
  } catch (failure) {
    if (!(failure instanceof DOMException) || failure.name !== 'DataCloneError') {
      throw failure
    }
    return unwrapSnapshot(source) as T
  }
}

function unwrapSnapshot(value: unknown): unknown {
  const raw = toRaw(value)
  if (Array.isArray(raw)) {
    return raw.map(unwrapSnapshot)
  }
  if (raw && typeof raw === 'object') {
    return Object.fromEntries(
      Object.entries(raw).map(([key, child]) => [key, unwrapSnapshot(child)]),
    )
  }
  return raw
}

export function patchSelected(patch: Partial<Layer>): void {
  if (selected.value && page.value) {
    void execute({ type: 'layer.update', pageId: page.value.id, id: selected.value.id, patch })
  }
}

export async function duplicatePageVariant(
  sourcePageId: string,
  sourceItemId?: string,
): Promise<string | undefined> {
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
    place: true,
    sourceItemId,
    sourcePageId,
    newPageId,
    name: `${baseName.slice(0, 186)} · 方案 ${existingCount + 1}`,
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

export async function applyLettering(
  edits: ReviewEdit[],
  message?: string,
  scripts: ScriptEdit[] = [],
) {
  if (!state.value || (!edits.length && !scripts.length) || applyingLettering.value) return false
  const projectId = state.value.project.id
  const session = state.value.documentSession
  applyingLettering.value = true
  try {
    await execute(() => {
      const project = state.value?.project
      if (!project || project.id !== projectId || state.value?.documentSession !== session)
        throw new Error('当前工程已切换')
      const conflicts = reviewConflicts(project.pages, edits)
      if (conflicts.size)
        throw new Error(`有 ${conflicts.size} 条校对修改需要处理，请在「台词校对」查看`)
      return { type: 'lettering.batch', edits: [...edits, ...scripts] }
    })
    if (
      error.value ||
      state.value.project.id !== projectId ||
      state.value.documentSession !== session
    )
      return false
    for (const edit of edits) letteringDrafts.delete(reviewKey(edit.pageId, edit.id))
    for (const edit of scripts) {
      const current = scriptDrafts.get(edit.pageId)
      if (current?.after === edit.after) scriptDrafts.delete(edit.pageId)
      else if (current) scriptDrafts.set(edit.pageId, { ...current, before: edit.after })
    }
    notifyUndo(message ?? `已应用 ${edits.length + scripts.length} 条文稿修改`)
    return true
  } finally {
    applyingLettering.value = false
  }
}

export const savingProject = ref(false)
export async function file(command: Parameters<ChiyoApi['file']>[0]): Promise<void> {
  if (savingProject.value) return
  await queue
  const saving = command === 'save' || command === 'saveAs'
  const send = () =>
    run(async () => {
      if (savingProject.value) return
      savingProject.value = saving
      try {
        const next = await window.chiyo.file(command)
        if (next.documentChanged) resetReview()
        state.value = next
      } finally {
        savingProject.value = false
      }
    })
  if (saving && draftCount.value) {
    if (
      !(await applyLettering([...letteringDrafts.values()], undefined, [...scriptDrafts.values()]))
    ) {
      confirmation.value = {
        title: '部分文稿需要处理',
        message:
          (error.value || '草稿未应用') + '。可以先保存工程中的已有内容，稍后核对待应用的草稿。',
        action: '仅保存已有内容',
        confirm: () => void send(),
      }
      return
    }
  }
  await send()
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

export function linkedScriptPages(
  sequence: ScriptShot[],
  paper: Page,
  perPage: number,
  direction: 'rtl' | 'ltr',
) {
  const pages = scriptPages(sequence, paper, '剧本分镜', perPage, 'grid', direction === 'rtl')
  const byId = new Map(sequence.map((shot) => [shot.id, shot]))
  for (const page of pages) {
    const story = page.story!
    const layers = new Map(page.layers.map((layer) => [layer.id, layer]))
    let start = 0
    page.storyLinks = []
    for (const panel of page.layers.filter((layer) => layer.kind === 'panel')) {
      const shot = byId.get(panel.id)!
      page.storyLinks.push({
        id: crypto.randomUUID(),
        targetId: panel.id,
        mode: 'visual',
        anchor: storyAnchor(story, start, start + shot.source.length),
        snapshot: panelSignature(page, panel),
        note: '',
      })
      const quotes = storyQuotations(shot.source).filter((quote) => quote.text)
      for (const [index, line] of shot.lines.entries()) {
        const quote = quotes[index]
        const from = start + quote.start + quote.quotation.indexOf(line.text, 1)
        page.storyLinks.push({
          id: crypto.randomUUID(),
          targetId: line.id,
          mode: 'literal',
          anchor: storyAnchor(story, from, from + line.text.length),
          snapshot: lineSnapshot(layers.get(line.id)!),
          note: '',
        })
      }
      start += shot.source.length + 2
    }
  }
  return pages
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
  const layer = imageLayer(
    asset,
    destination,
    view,
    grayscale,
    drop,
    referenceLibrary.value.some((a) => a.id === asset.id),
  )
  await execute({
    type: 'layer.add',
    pageId: page.value?.id,
    layer,
    placeInPanel: destination?.kind === 'panel',
  })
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
  const hit = annotationHitPanel(page.value, pageX, pageY, options?.panelId)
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

export function removeAnnotation(id: string, pageId = page.value?.id): Promise<void> {
  const key = documentKey.value
  return queueEdit(async () => {
    if (!pageId || documentKey.value !== key) return
    const annotation = state.value?.project.pages
      .find((p) => p.id === pageId)
      ?.annotations?.find((a) => a.id === id)
    if (!annotation) return
    if (annotation.status === 'queued' || annotation.status === 'running') {
      const next = await window.chiyo.annotationCancel(id, pageId)
      if (documentKey.value !== key) return
      state.value = next
    }
    await sendAction({ type: 'annotation.remove', pageId, id })
    if (documentKey.value !== key) return
    if (selectedAnnotationId.value === id) selectedAnnotationId.value = undefined
    if (
      reviewingAnnotation.value?.annotationId === id &&
      reviewingAnnotation.value.pageId === pageId
    )
      reviewingAnnotation.value = undefined
  })
}

export async function deleteSelection(pageId = page.value?.id): Promise<void> {
  const current = page.value
  if (!current || pageId !== current.id) return
  if (selectedAnnotation.value) return removeAnnotation(selectedAnnotation.value.id, pageId)
  const layer = selected.value
  if (!layer || state.value?.busy || isLayerLocked(current.layers, layer)) return
  const ids = subtreeIds(current.layers, layer.id)
  if (current.layers.some((l) => ids.has(l.id) && l.locked)) return
  await execute({ type: 'layer.remove', pageId, id: layer.id })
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
  await enqueueAnnotationGroups(new Map([[pageId, annotationIds]]))
}

export async function enqueueAnnotationGroups(groups: Map<string, string[]>): Promise<void> {
  const key = documentKey.value
  await queue
  if (!key || documentKey.value !== key || !groups.size) {
    return
  }
  await run(async () => {
    const settings = await window.chiyo.aiSettingsGet()
    if (documentKey.value !== key) return
    if (!settings.hasApiKey) {
      aiSettingsTab.value = 'ai'
      aiSettingsOpen.value = true
      throw new Error('请先在 AI 设置中填写 API Key')
    }
    let submitted = 0
    for (const [ownerId, ids] of groups) {
      if (documentKey.value !== key) {
        return
      }
      const next = await window.chiyo.annotationEnqueue(ownerId, ids)
      if (documentKey.value !== key || next.project.id !== state.value?.project.id) {
        return
      }
      state.value = next
      submitted += ids.length
    }
    notice.value = `已推送 ${submitted} 条批注到后台队列，你可以继续编辑其他页面`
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

export async function cancelAllAnnotationJobs(): Promise<void> {
  await run(async () => {
    state.value = await window.chiyo.annotationCancel()
  })
}

export function assetUrl(id: string): string {
  return `chiyo://asset/${id}`
}

export async function exportManuscript(format: 'cbz' | 'pdf') {
  const project = state.value?.project
  const key = documentKey.value
  if (!project || state.value?.busy) return
  await run(async () => {
    let path: string | null
    if (format === 'cbz') path = await window.chiyo.exportBook()
    else {
      const book = await window.chiyo.choosePressBook(project.id, project.revision)
      if (
        book &&
        key === documentKey.value &&
        state.value?.project.id === project.id &&
        state.value.project.revision === project.revision
      ) {
        pressProof.value = { book, projectId: project.id, revision: project.revision }
      }
      return
    }
    if (path) notice.value = '已导出：' + path
  })
}

export function workAssetCleanupItem() {
  return {
    label: '清理未引用工作图…',
    danger: true,
    disabled: state.value?.busy,
    run: confirmWorkAssetCleanup,
  }
}

function confirmWorkAssetCleanup() {
  confirmation.value = {
    title: '清理未引用工作图',
    message: '清理整个工程中未引用的工作图？撤销历史所需的素材会保留。',
    action: '清理工作图',
    confirm: pruneConfirmed,
  }
}
async function pruneConfirmed() {
  await run(async () => {
    const result = await window.chiyo.pruneUnusedAssets()
    state.value = result.state
    if (result.removed) {
      notifyUndo('已清理 ' + result.removed + ' 张工作图')
    } else {
      notice.value = '没有可清理的工作图'
    }
  })
}
