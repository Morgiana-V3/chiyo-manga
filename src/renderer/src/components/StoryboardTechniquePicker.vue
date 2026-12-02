<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { Clapperboard, Search, X } from 'lucide-vue-next'
import type { Layer, Page } from '../../../shared/model'
import { isLayerLocked } from '../../../shared/layers'
import { panelPoints } from '../../../shared/panel-geometry'
import StoryboardShotDiagram, { hasStoryboardShotDiagram } from './StoryboardShotDiagram.vue'
import {
  buildTechniqueLayers,
  canCreateTechniquePanels,
  techniquePanels,
} from '../../../shared/storyboard-application'
import {
  storyboardTechniques,
  techniqueSources,
  type StoryboardTechnique,
  type TechniqueLayout,
} from '../../../shared/storyboard-techniques'

type Beat = StoryboardTechnique['beats'][number]
type Mode = 'create' | 'apply' | 'new'
const props = defineProps<{
  page: Page
  direction: 'rtl' | 'ltr'
  selectedPanelId?: string
  revision: number
  busy: boolean
  failure: string
}>()
const emit = defineEmits<{
  'clear-error': []
  apply: [
    payload: {
      technique: StoryboardTechnique
      beats: Beat[]
      mode: Mode
      startId?: string
      step?: number
      pageId: string
      revision: number
    },
  ]
}>()
const trigger = ref<HTMLButtonElement>()
const dialog = ref<HTMLDialogElement>()
const search = ref<HTMLInputElement>()
const isOpen = ref(false)
const query = ref('')
const group = ref('')
const showDiagrams = ref(true)
const selectedId = ref('')
const drafts = ref<Record<string, Beat[]>>({})
const layouts = ref<Record<string, TechniqueLayout | ''>>({})
const layoutOptions: { id: TechniqueLayout; name: string; min: number; max: number }[] = [
  { id: 'single', name: '整页单格', min: 1, max: 1 },
  { id: 'borderless', name: '无框格', min: 1, max: 1 },
  { id: 'panorama', name: '横向通栏', min: 1, max: 1 },
  { id: 'bleed', name: '满版出血', min: 1, max: 1 },
  { id: 'column', name: '上下分排', min: 2, max: 6 },
  { id: 'pair', name: '左右并排', min: 2, max: 2 },
  { id: 'triptych', name: '三格并排', min: 3, max: 3 },
  { id: 'grid', name: '均分网格', min: 3, max: 6 },
  { id: 'staggered', name: '错列分格', min: 2, max: 6 },
  { id: 'hero', name: '末格突出', min: 2, max: 6 },
  { id: 'inset', name: '主格加插格', min: 2, max: 2 },
  { id: 'vertical-span', name: '纵格跨行', min: 3, max: 3 },
  { id: 'diagonal', name: '斜格并列', min: 2, max: 3 },
  { id: 'pause', name: '留白停顿', min: 2, max: 6 },
]
const mode = ref<Mode>('create')
const requestedStep = ref(0)
const startId = ref('')
const openedRevision = ref(0)
const groups = [...new Set(storyboardTechniques.map((entry) => entry.group))]
const canCreate = computed(() => canCreateTechniquePanels(props.page))
const panels = computed(() => techniquePanels(props.page, props.direction))
const matches = computed(() => {
  const words = query.value.trim().toLowerCase().split(/\s+/u).filter(Boolean)
  return storyboardTechniques.filter((entry) => {
    if (group.value && entry.group !== group.value) return false
    const text = [entry.name, ...entry.aliases, entry.group, entry.use].join(' ').toLowerCase()
    return words.every((word) => text.includes(word))
  })
})
const current = computed(
  () => matches.value.find((entry) => entry.id === selectedId.value) ?? matches.value[0],
)
const beats = computed(() => (current.value && drafts.value[current.value.id]) ?? [])
const selectedStep = computed(() =>
  mode.value === 'apply' &&
  beats.value.length > 1 &&
  requestedStep.value > 0 &&
  requestedStep.value <= beats.value.length
    ? requestedStep.value
    : undefined,
)
const visibleBeats = computed(() =>
  beats.value
    .map((beat, index) => ({ beat, step: index + 1 }))
    .filter(({ step }) => !selectedStep.value || step === selectedStep.value),
)
const availableLayouts = computed(() =>
  layoutOptions.filter(({ min, max }) => min <= beats.value.length && beats.value.length <= max),
)
const appliedTechnique = computed(() => {
  const technique = current.value
  const override = technique && layouts.value[technique.id]
  return technique && override && mode.value !== 'apply'
    ? { ...technique, layout: override }
    : technique
})
const startIndex = computed(() => panels.value.findIndex((panel) => panel.id === startId.value))
const targets = computed(() =>
  startIndex.value < 0
    ? []
    : panels.value.slice(startIndex.value, startIndex.value + visibleBeats.value.length),
)
const targetNumbers = computed(
  () => new Map(targets.value.map((panel, index) => [panel.id, visibleBeats.value[index].step])),
)
const preview = computed(() => {
  const technique = appliedTechnique.value
  if (!isOpen.value || !technique) return { layers: [] }
  if (mode.value === 'apply') {
    const eligible = new Set(panels.value.map((panel) => panel.id))
    return { layers: props.page.layers.filter((layer) => eligible.has(layer.id)) }
  }
  try {
    return {
      layers: buildTechniqueLayers(props.page, technique, props.direction, technique.beats),
    }
  } catch (failure) {
    return { layers: [], error: failure instanceof Error ? failure.message : String(failure) }
  }
})
const canShowDiagrams = computed(() => preview.value.layers.some(hasShot))
const problem = computed(() => {
  if (!current.value) return ''
  if (openedRevision.value !== props.revision) return '书稿已变更，请重新读取本页后继续。'
  if (preview.value.error) return preview.value.error
  if (mode.value === 'create' && !canCreate.value) return '本页已有画稿，请另建分镜页或选择已有格。'
  if (mode.value === 'apply') {
    if (!targets.value.length) return '请选择起始格。'
    if (targets.value.length !== visibleBeats.value.length)
      return '从这里起剩余的画格不足，可选择单个步骤或更早的起始格。'
    if (targets.value.some((panel) => isLayerLocked(props.page.layers, panel)))
      return '选中的连续画格包含锁定格，请换一个起始格。'
  }
  if (visibleBeats.value.some(({ beat }) => !beat.title.trim() || !beat.direction.trim())) {
    return '请填写各格的名称和画面说明。'
  }
  return ''
})

function readPage() {
  openedRevision.value = props.revision
  const preferredId = isOpen.value ? startId.value : props.selectedPanelId
  startId.value =
    panels.value.find((panel) => panel.id === preferredId)?.id ?? panels.value[0]?.id ?? ''
  if (mode.value === 'create' && !canCreate.value) mode.value = 'new'
  if (mode.value === 'apply' && !panels.value.length) mode.value = 'new'
  emit('clear-error')
}
async function open() {
  if (isOpen.value || props.busy) return
  group.value = ''
  query.value = ''
  selectedId.value = storyboardTechniques[0]?.id ?? ''
  requestedStep.value = 0
  layouts.value = Object.fromEntries(storyboardTechniques.map((entry) => [entry.id, '']))
  drafts.value = Object.fromEntries(
    storyboardTechniques.map((entry) => [entry.id, entry.beats.map((beat) => ({ ...beat }))]),
  )
  mode.value = canCreate.value ? 'create' : 'new'
  readPage()
  isOpen.value = true
  await nextTick()
  dialog.value?.showModal()
  search.value?.focus()
}
function close() {
  dialog.value?.close()
  isOpen.value = false
  void nextTick(() => trigger.value?.focus({ preventScroll: true }))
}
defineExpose({ open, close })
watch(
  () => current.value?.id,
  () => {
    requestedStep.value = 0
  },
)
watch(
  () => props.page.id,
  () => {
    if (isOpen.value) close()
  },
)
function choose(id: string) {
  selectedId.value = id
  emit('clear-error')
}
function selectSourceLink(event: FocusEvent) {
  if (event.currentTarget instanceof HTMLInputElement) event.currentTarget.select()
}
function submit() {
  const technique = appliedTechnique.value
  if (!technique || props.busy || problem.value) return
  emit('apply', {
    technique,
    beats: beats.value.map(({ title, direction }) => ({
      title: title.trim(),
      direction: direction.trim(),
    })),
    mode: mode.value,
    startId: mode.value === 'apply' ? startId.value : undefined,
    step: selectedStep.value,
    pageId: props.page.id,
    revision: openedRevision.value,
  })
}
function previewNumber(layer: Layer) {
  return mode.value === 'apply' ? targetNumbers.value.get(layer.id) : layer.readingOrder
}
function hasShot(layer: Layer) {
  const step = previewNumber(layer)
  return !!step && !!current.value && hasStoryboardShotDiagram(current.value.id, step)
}
function drawShot(layer: Layer) {
  return showDiagrams.value && hasShot(layer)
}
</script>

<template>
  <button
    ref="trigger"
    type="button"
    class="text-control technique-trigger"
    aria-haspopup="dialog"
    :aria-expanded="isOpen"
    :disabled="busy"
    @click="open"
  >
    <Clapperboard
      :size="16"
      aria-hidden="true"
    />
    分镜技法
  </button>
  <Teleport to="body">
    <dialog
      v-if="isOpen"
      ref="dialog"
      class="technique-picker"
      aria-label="分镜技法"
      @cancel.prevent="!busy && close()"
      @keydown.stop
      @pointerdown.stop
      @wheel.stop
    >
      <header class="picker-heading">
        <h2>分镜技法</h2>
        <button
          type="button"
          aria-label="关闭分镜技法"
          :disabled="busy"
          @click="close"
        >
          <X
            :size="18"
            aria-hidden="true"
          />
        </button>
      </header>
      <div class="picker-body">
        <aside class="technique-browser">
          <div class="technique-filters">
            <label class="search-field">
              <Search
                :size="15"
                aria-hidden="true"
              />
              <input
                ref="search"
                v-model="query"
                type="search"
                aria-label="搜索分镜技法"
                placeholder="搜索名称或用途"
                @input="emit('clear-error')"
              />
            </label>
            <select
              v-model="group"
              aria-label="技法分类"
              @change="emit('clear-error')"
            >
              <option value="">全部分类</option>
              <option
                v-for="name in groups"
                :key="name"
                :value="name"
              >
                {{ name }}
              </option>
            </select>
          </div>
          <nav
            class="technique-list"
            aria-label="分镜技法列表"
          >
            <button
              v-for="entry in matches"
              :key="entry.id"
              type="button"
              :aria-pressed="current?.id === entry.id"
              :disabled="busy"
              @click="choose(entry.id)"
            >
              <span>{{ entry.name }}</span>
              <small>{{ entry.group }}</small>
            </button>
            <p
              v-if="!matches.length"
              role="status"
            >
              没有找到匹配的技法。
            </p>
          </nav>
        </aside>
        <section
          v-if="current"
          class="technique-detail"
          :aria-label="current.name"
        >
          <div
            class="technique-summary"
            :class="{ 'has-diagrams': canShowDiagrams }"
          >
            <div class="technique-intro">
              <h3>{{ current.name }}</h3>
              <p>{{ current.use }}</p>
              <p class="technique-caution">{{ current.caution }}</p>
              <label
                v-if="mode !== 'apply'"
                class="layout-choice"
              >
                分格版式
                <select
                  v-model="layouts[current.id]"
                  aria-label="分格版式"
                  :disabled="busy"
                  @change="emit('clear-error')"
                >
                  <option value="">技法推荐</option>
                  <option
                    v-for="option in availableLayouts"
                    :key="option.id"
                    :value="option.id"
                  >
                    {{ option.name }}
                  </option>
                </select>
              </label>
            </div>
            <figure class="technique-preview">
              <svg
                :viewBox="`0 0 ${page.width} ${page.height}`"
                role="img"
                :aria-label="current.name + '格框与读序预览'"
                preserveAspectRatio="xMidYMid meet"
              >
                <rect
                  :width="page.width"
                  :height="page.height"
                  fill="#f6f2ed"
                />
                <g
                  v-for="layer in preview.layers"
                  :key="layer.id"
                  :transform="`rotate(${layer.rotation} ${layer.x + layer.width / 2} ${layer.y + layer.height / 2})`"
                >
                  <polygon
                    :points="panelPoints(layer, true)"
                    :fill="previewNumber(layer) ? '#ecd9d7' : '#e2ded9'"
                    :stroke="layer.strokeWidth ? '#514449' : 'none'"
                    stroke-width="1"
                    vector-effect="non-scaling-stroke"
                  />
                  <template v-if="drawShot(layer)">
                    <clipPath :id="'technique-shape-' + layer.id">
                      <polygon :points="panelPoints(layer, true)" />
                    </clipPath>
                    <g :clip-path="`url(#technique-shape-${layer.id})`">
                      <StoryboardShotDiagram
                        :technique-id="current.id"
                        :step="previewNumber(layer) ?? 0"
                        :direction="direction"
                        :x="layer.x + layer.width * 0.055"
                        :y="layer.y + layer.height * 0.21"
                        :width="layer.width * 0.89"
                        :height="layer.height * 0.74"
                      />
                    </g>
                  </template>
                  <text
                    v-if="previewNumber(layer)"
                    :x="layer.x + layer.width / 2"
                    :y="layer.y + layer.height * (drawShot(layer) ? 0.12 : 0.5)"
                    :font-size="
                      Math.min(
                        Math.min(page.width, page.height) * 0.13,
                        layer.height * (drawShot(layer) ? 0.18 : 0.4),
                        layer.width * 0.5,
                      )
                    "
                    text-anchor="middle"
                    dominant-baseline="central"
                    fill="#3d3537"
                  >
                    {{ previewNumber(layer) }}
                  </text>
                </g>
              </svg>
              <figcaption>
                {{ mode === 'apply' ? '本页目标格' : '格框预览' }} ·
                {{ direction === 'rtl' ? '右读' : '左读' }}
              </figcaption>
              <label
                v-if="canShowDiagrams"
                class="diagram-toggle"
              >
                <input
                  v-model="showDiagrams"
                  type="checkbox"
                />
                构图参考示意
              </label>
            </figure>
          </div>
          <details
            v-if="page.story"
            class="reference-details"
          >
            <summary>本页剧本</summary>
            <p class="page-script">{{ page.story }}</p>
          </details>
          <h4>逐格分镜</h4>
          <ol class="beat-list">
            <li
              v-for="({ beat, step }, index) in visibleBeats"
              :key="current.id + step"
            >
              <div class="beat-cue">
                <span class="beat-index">第 {{ step }} {{ selectedStep ? '步' : '格' }}</span>
                <span
                  v-if="
                    showDiagrams && canShowDiagrams && hasStoryboardShotDiagram(current.id, step)
                  "
                  class="beat-illustration"
                  role="img"
                  :aria-label="`第 ${step} 步构图示意`"
                >
                  <StoryboardShotDiagram
                    :technique-id="current.id"
                    :step="step"
                    :direction="direction"
                  />
                </span>
              </div>
              <div class="beat-fields">
                <input
                  v-model="beat.title"
                  :aria-label="`第 ${step} 格名称`"
                  maxlength="200"
                  :disabled="busy"
                  @input="emit('clear-error')"
                />
                <textarea
                  v-model="beat.direction"
                  :aria-label="`第 ${step} 格画面说明`"
                  rows="2"
                  maxlength="10000"
                  :disabled="busy"
                  @input="emit('clear-error')"
                />
                <small v-if="mode === 'apply' && targets[index]"
                  >写入本页 · {{ targets[index].name }}</small
                >
              </div>
            </li>
          </ol>
          <details
            v-if="current.sources.length"
            class="reference-details"
          >
            <summary>参考来源</summary>
            <ul>
              <li
                v-for="source in current.sources"
                :key="source"
              >
                {{ techniqueSources[source]?.label ?? source }}
                <input
                  v-if="techniqueSources[source]?.url"
                  type="text"
                  readonly
                  :aria-label="'参考资料链接 · ' + techniqueSources[source].label"
                  :value="techniqueSources[source].url"
                  @focus="selectSourceLink"
                />
              </li>
            </ul>
          </details>
        </section>
      </div>
      <footer class="picker-footer">
        <div class="apply-controls">
          <label
            >应用位置
            <select
              v-model="mode"
              aria-label="应用位置"
              :disabled="busy || !current"
              @change="emit('clear-error')"
            >
              <option
                v-if="canCreate"
                value="create"
              >
                在本页创建格框
              </option>
              <option value="new">在本页后新建分镜页</option>
              <option
                v-if="panels.length"
                value="apply"
              >
                为已有格写入分镜说明
              </option>
            </select>
          </label>
          <label v-if="mode === 'apply' && beats.length > 1"
            >使用步骤
            <select
              v-model.number="requestedStep"
              aria-label="使用步骤"
              :disabled="busy"
              @change="emit('clear-error')"
            >
              <option :value="0">全部步骤</option>
              <option
                v-for="(beat, index) in beats"
                :key="index"
                :value="index + 1"
              >
                第 {{ index + 1 }} 步 · {{ beat.title }}
              </option>
            </select>
          </label>
          <label v-if="mode === 'apply'"
            >起始格
            <select
              v-model="startId"
              aria-label="起始格"
              :disabled="busy || !current"
              @change="emit('clear-error')"
            >
              <option
                v-for="(panel, index) in panels"
                :key="panel.id"
                :value="panel.id"
              >
                {{ index + 1 }} · {{ panel.name }}
              </option>
            </select>
          </label>
          <button
            class="primary"
            type="button"
            :disabled="busy || !current || !!problem"
            @click="submit"
          >
            {{ mode === 'new' ? '新建分镜页' : mode === 'apply' ? '写入已有格' : '创建分镜格' }}
          </button>
        </div>
        <div
          v-if="problem || failure"
          class="picker-error"
          role="alert"
        >
          {{ problem || failure }}
          <button
            v-if="openedRevision !== revision"
            type="button"
            :disabled="busy"
            @click="readPage"
          >
            重新读取本页
          </button>
        </div>
      </footer>
    </dialog>
  </Teleport>
</template>

<style scoped lang="less">
.technique-trigger {
  width: auto;
  gap: 4px;
  padding: 0 6px;
  white-space: nowrap;
}

.technique-picker {
  width: min(848px, 95vw);
  height: min(696px, 90vh);
  max-width: none;
  max-height: none;
  padding: 0;
  overflow: hidden;
  color: var(--text);
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 11px;

  &[open] {
    display: grid;
    grid-template-rows: auto minmax(0, 1fr) auto;
  }

  &::backdrop {
    background: rgb(0 0 0 / 58%);
  }
}

.picker-heading,
.apply-controls {
  display: flex;
  align-items: center;
  gap: 10px;
}

.picker-heading {
  justify-content: space-between;
  padding: 10px 14px 10px 18px;
  border-bottom: 1px solid var(--line);

  h2 {
    margin: 0;
    font-size: 17px;
  }

  button {
    padding: 4px;
    background: transparent;
    border-color: transparent;
  }
}

.picker-body {
  display: grid;
  grid-template-columns: minmax(172px, 27%) minmax(0, 1fr);
  min-height: 0;
}

.technique-browser {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  min-height: 0;
  border-right: 1px solid var(--line);
}

.technique-filters {
  display: grid;
  gap: 8px;
  padding: 12px;
}

.search-field {
  position: relative;
  margin: 0;

  svg {
    position: absolute;
    top: 9px;
    left: 8px;
    color: var(--text-muted);
    pointer-events: none;
  }

  input {
    padding-left: 29px;
  }
}

.technique-list,
.technique-detail {
  min-width: 0;
  overflow: auto;
}

.technique-list {
  padding: 0 8px 10px;

  button {
    display: grid;
    width: 100%;
    justify-items: start;
    justify-content: start;
    gap: 2px;
    padding: 7px 10px;
    background: transparent;
    border-color: transparent;
    text-align: left;
  }

  button:hover {
    background: var(--surface-raised);
  }

  button[aria-pressed='true'] {
    color: var(--accent);
    background: #383039;
  }

  small,
  p {
    color: var(--text-muted);
  }

  p {
    margin: 10px 4px;
  }
}

.technique-detail {
  padding: 18px;

  h3 {
    margin: 0 0 8px;
    font-size: 19px;
  }

  h4 {
    margin: 18px 0 10px;
    font-size: 13px;
  }
}

.technique-summary {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(96px, 27%);
  align-items: start;
  gap: 18px;

  &.has-diagrams {
    grid-template-columns: minmax(0, 1fr) minmax(136px, 38%);
  }

  p {
    margin: 0 0 9px;
    line-height: 1.65;
  }
}

.technique-caution,
.technique-preview figcaption,
.beat-fields small,
.reference-details {
  color: var(--text-muted);
}

.technique-preview {
  margin: 0;
  text-align: center;

  > svg {
    display: block;
    width: 100%;
    height: 116px;
  }

  figcaption {
    margin-top: 5px;
    font-size: 11px;
  }
}

.beat-illustration > svg {
  display: block;
  width: 100%;
  height: 100%;
}

.has-diagrams .technique-preview > svg {
  height: 185px;
}

.diagram-toggle {
  display: inline-flex;
  flex-direction: row;
  align-items: center;
  gap: 5px;
  margin: 6px 0 0;

  input {
    width: auto;
    margin: 0;
  }
}

.reference-details {
  margin-top: 12px;
  line-height: 1.6;

  summary {
    width: fit-content;
    cursor: pointer;
  }

  ul {
    display: grid;
    gap: 6px;
    padding-left: 20px;
  }
}

.page-script {
  white-space: pre-wrap;
}

.layout-choice {
  max-width: 190px;
  margin: 12px 0 0;
}

.beat-list {
  display: grid;
  gap: 10px;
  padding: 0;
  margin: 0;
  list-style: none;

  li {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    align-items: start;
    gap: 9px;
  }
}

.beat-cue {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
  padding-top: 7px;
}

.beat-index {
  color: var(--text-muted);
  white-space: nowrap;
}

.beat-illustration {
  display: block;
  width: 84px;
  height: 54px;
  overflow: hidden;
  background: #f6f2ed;
  border-radius: 3px;
}

.beat-fields {
  display: grid;
  gap: 5px;
}

.picker-footer {
  border-top: 1px solid var(--line);
  padding: 12px 16px;
}

.apply-controls {
  align-items: end;
  flex-wrap: wrap;

  label {
    min-width: 0;
    max-width: 100%;
    margin: 0;
  }

  select {
    max-width: 230px;
  }

  .primary {
    margin-left: auto;
  }
}

.picker-error {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 7px;
  color: var(--accent);
}

@media (width <= 650px) {
  .picker-body {
    grid-template-columns: minmax(124px, 32%) minmax(0, 1fr);
  }

  .technique-filters,
  .technique-detail {
    padding: 9px;
  }

  .technique-summary,
  .technique-summary.has-diagrams {
    grid-template-columns: 1fr;
    gap: 5px;
  }

  .technique-preview {
    justify-self: start;
  }

  .technique-preview > svg {
    width: 84px;
    height: 78px;
  }

  .has-diagrams .technique-preview > svg {
    width: 136px;
    height: 145px;
  }

  .beat-list li {
    grid-template-columns: 1fr;
    gap: 4px;
  }

  .beat-cue {
    flex-direction: row;
    align-items: center;
    gap: 8px;
  }

  .beat-illustration {
    width: 58px;
    height: 38px;
  }
}
</style>
