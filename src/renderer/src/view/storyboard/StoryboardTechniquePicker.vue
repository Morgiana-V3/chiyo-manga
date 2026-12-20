<template>
  <button
    ref="trigger"
    type="button"
    class="view--storyboard-technique-picker technique-trigger control-btn"
    aria-label="分镜技法"
    data-tooltip="分镜技法"
    aria-haspopup="dialog"
    :aria-expanded="isOpen"
    :disabled="busy"
    @click="open"
  >
    <Clapperboard
      :size="16"
      aria-hidden="true"
    />
    <span class="item-text">分镜技法</span>
  </button>
  <Teleport to="body">
    <dialog
      v-if="isOpen"
      ref="dialog"
      class="view--storyboard-technique-picker technique-picker dialog-panel"
      aria-label="分镜技法"
      @cancel.prevent="requestCancel"
      @keydown.stop
      @pointerdown.stop
      @wheel.stop
    >
      <header class="picker-heading section-heading-row">
        <nav
          class="segmented"
          aria-label="分镜工具"
        >
          <button
            class="control-btn"
            :aria-pressed="section === 'techniques'"
            @click="section = 'techniques'"
          >
            分镜技法
          </button>
          <button
            class="control-btn"
            :aria-pressed="section === 'templates'"
            @click="section = 'templates'"
          >
            自定义模板
          </button>
        </nav>
        <button
          class="control-btn"
          type="button"
          aria-label="关闭分镜技法"
          :disabled="busy"
          @click="close()"
        >
          <X
            :size="18"
            aria-hidden="true"
          />
        </button>
      </header>
      <div
        v-if="section === 'templates'"
        class="picker-body"
      >
        <aside class="template-browser">
          <form
            class="template-save"
            @submit.prevent="saveTemplate"
          >
            <input
              v-model="templateName"
              class="field-input"
              aria-label="模板名称"
              placeholder="模板名称"
              maxlength="80"
            />
            <button
              class="control-btn"
              :disabled="
                busy || !templateName.trim() || !page.layers.some((layer) => layer.kind === 'panel')
              "
            >
              保存本页格框
            </button>
          </form>
          <h3 class="subsection-title">已保存模板</h3>
          <p
            v-if="!templates.length"
            class="desc-text"
          >
            暂无自定义模板
          </p>
          <div
            v-for="entry in templates"
            :key="entry.id"
            class="template-row"
          >
            <button
              class="control-btn"
              :aria-pressed="chosenTemplate.id === entry.id"
              @click="templateId = entry.id"
            >
              {{ entry.name }}
            </button>
            <button
              class="control-btn"
              :aria-label="'删除模板 ' + entry.name"
              @click="removeTemplate(entry.id)"
            >
              删除
            </button>
          </div>
          <h3 class="subsection-title">内置模板</h3>
          <button
            v-for="id in templateIds"
            :key="id"
            class="control-btn"
            :aria-pressed="chosenTemplate.id === id"
            @click="templateId = id"
          >
            {{ templateNames[id] }}
          </button>
        </aside>
        <div class="template-preview">
          <ManuscriptThumbnail
            v-if="templatePreview?.page && state"
            :page="templatePreview.page"
            :assets="state.project.assets"
          />
        </div>
      </div>
      <div
        v-else
        class="picker-body"
      >
        <aside class="technique-browser">
          <div class="technique-filters">
            <label class="search-field field-label">
              <Search
                :size="15"
                aria-hidden="true"
              />
              <input
                ref="search"
                v-model="query"
                class="field-input"
                type="search"
                aria-label="搜索分镜技法"
                :placeholder="
                  selectedGroup === undefined || !group ? '搜索全部技法' : '在当前分类中搜索'
                "
                @input="emit('clear-error')"
              />
            </label>
            <select
              v-model="group"
              class="choice-input"
              aria-label="技法分类"
              @change="emit('clear-error')"
            >
              <option
                class="choice-item"
                value=""
              >
                全部分类
              </option>
              <option
                v-for="name in groups"
                :key="name"
                class="choice-item"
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
              class="control-btn"
              type="button"
              :aria-pressed="current?.id === entry.id"
              :disabled="busy"
              @click="choose(entry.id)"
            >
              <span class="item-text">{{ entry.name }}</span>
              <small class="tip-text">{{ skillById.get(entry.id)?.topic }}</small>
            </button>
            <p
              v-if="!matches.length"
              class="desc-text"
              role="status"
            >
              没有找到匹配的技法。
            </p>
          </nav>
        </aside>
        <section
          v-if="current"
          :key="current.id"
          class="technique-detail content-section"
          :aria-label="current.name"
        >
          <div class="technique-summary">
            <div class="technique-intro">
              <h3 class="subsection-title">{{ current.name }}</h3>
              <p class="desc-text">{{ current.use }}</p>
              <p class="technique-caution desc-text">{{ current.caution }}</p>
              <label
                v-if="mode !== 'apply'"
                class="layout-choice field-label"
              >
                分格版式
                <select
                  v-model="layouts[current.id]"
                  class="choice-input"
                  aria-label="分格版式"
                  :disabled="busy"
                  @change="changeLayout"
                >
                  <option
                    class="choice-item"
                    value=""
                  >
                    技法推荐
                  </option>
                  <option
                    v-for="option in availableLayouts"
                    :key="option.id"
                    class="choice-item"
                    :value="option.id"
                  >
                    {{ option.name }}
                  </option>
                </select>
              </label>
            </div>
            <figure class="technique-preview">
              <svg
                class="vector-img"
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
                    :points="panelPoints({ layer, hasOffset: true })"
                    :fill="previewNumber(layer) ? '#ecd9d7' : '#e2ded9'"
                    :stroke="layer.strokeWidth ? '#514449' : 'none'"
                    stroke-width="1"
                    vector-effect="non-scaling-stroke"
                  />
                  <text
                    v-if="previewNumber(layer)"
                    class="vector-text"
                    :x="layer.x + layer.width / 2"
                    :y="layer.y + layer.height * 0.5"
                    :font-size="
                      Math.min(
                        Math.min(page.width, page.height) * 0.13,
                        layer.height * 0.4,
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
              <figcaption class="media-caption">
                {{ mode === 'apply' ? '本页目标格' : '格框预览' }} ·
                {{ direction === 'rtl' ? '右读' : '左读' }}
              </figcaption>
            </figure>
          </div>
          <TechniqueExample
            :id="current.id"
            :trial="mode !== 'apply'"
            :current-layout="mode !== 'apply' ? layouts[current.id] : undefined"
            :busy="busy"
            @try-layout="tryLayout"
          />
          <p
            v-if="sourceSteps"
            class="technique-caution desc-text"
          >
            {{
              sourceSteps.length === current.beats.length
                ? '同一组镜头，改变了出场顺序。'
                : '试排暂时省去 ' + (current.beats.length - sourceSteps.length) + ' 格。'
            }}切回「技法推荐」可恢复原顺序，已填的内容会保留。
          </p>
          <details
            v-if="page.story"
            class="reference-details disclosure"
          >
            <summary class="disclosure-title">本页剧本</summary>
            <p class="page-script desc-text">{{ page.story }}</p>
          </details>
          <h4 class="topic-title">逐格分镜</h4>
          <ol class="beat-list">
            <li
              v-for="({ beat, step, example }, index) in visibleBeats"
              :key="current.id + step"
              class="list-item"
            >
              <div class="beat-cue">
                <span class="beat-index item-text"
                  >第 {{ step }} {{ selectedStep ? '步' : '格' }}</span
                >
                <img
                  v-if="example?.kind === 'image'"
                  :key="example.file"
                  class="beat-sample media-img"
                  :width="example.width"
                  :height="example.height"
                  :src="'./reference/' + example.file"
                  :alt="example.title"
                  loading="lazy"
                  @error="markUnavailable(example.file)"
                />
                <span
                  v-else-if="example"
                  class="beat-sample sample-diagram"
                  role="img"
                  :aria-label="example.title"
                >
                  <StoryboardShotDiagram
                    :technique-id="current.id"
                    :step="example.step"
                    :direction="direction"
                  />
                </span>
              </div>
              <div class="beat-fields">
                <input
                  v-model="beat.title"
                  class="field-input"
                  :aria-label="`第 ${step} 格名称`"
                  maxlength="200"
                  :disabled="busy"
                  @input="emit('clear-error')"
                />
                <textarea
                  v-model="beat.direction"
                  class="memo-input"
                  :aria-label="`第 ${step} 格画面说明`"
                  rows="2"
                  maxlength="10000"
                  :disabled="busy"
                  @input="emit('clear-error')"
                />
                <small
                  v-if="mode === 'apply' && targets[index]"
                  class="tip-text"
                  >写入本页 · {{ targets[index].name }}</small
                >
              </div>
            </li>
          </ol>
          <details
            v-if="current.sources.length"
            class="reference-details disclosure"
          >
            <summary class="disclosure-title">参考来源</summary>
            <ul class="bullet-list">
              <li
                v-for="source in current.sources"
                :key="source"
                class="list-item"
              >
                {{ techniqueSources[source]?.label ?? source }}
                <input
                  v-if="techniqueSources[source]?.url"
                  class="field-input"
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
      <footer
        v-if="section === 'templates'"
        class="picker-footer section-footer"
      >
        <div class="apply-controls">
          <label
            v-for="(label, axis) in { gutterH: '横向格缝', gutterV: '纵向格缝' }"
            :key="axis"
            class="field-label"
          >
            {{ label }} (px)
            <input
              class="field-input"
              type="number"
              min="0"
              max="100"
              :value="templateGutters[axis] ?? composition.splitGap"
              @input="setTemplateGutter(axis, $event)"
            />
          </label>
          <select
            v-model="templateMode"
            class="choice-input"
            aria-label="模板应用方式"
          >
            <option
              class="choice-item"
              value="overlay"
            >
              仅加分镜线
            </option>
            <option
              class="choice-item"
              value="remap"
            >
              等比映射旧格
            </option>
            <option
              class="choice-item"
              value="new"
            >
              用模板新建备选
            </option>
          </select>
          <button
            class="primary control-btn"
            :disabled="busy || !templatePreview?.page"
            @click="submitTemplate"
          >
            套用模板
          </button>
        </div>
        <p
          v-if="templateError || templatePreview?.error"
          class="desc-text"
          role="alert"
        >
          {{ templateError || templatePreview?.error }}
        </p>
      </footer>
      <footer
        v-else
        class="picker-footer section-footer"
      >
        <div class="apply-controls">
          <label class="field-label"
            >应用位置
            <select
              v-model="mode"
              class="choice-input"
              aria-label="应用位置"
              :disabled="busy || !current"
              @change="emit('clear-error')"
            >
              <option
                v-if="canCreate"
                class="choice-item"
                value="create"
              >
                在本页创建格框
              </option>
              <option
                class="choice-item"
                value="new"
              >
                在本页旁新建分镜备选
              </option>
              <option
                v-if="panels.length"
                class="choice-item"
                value="apply"
              >
                为已有格写入分镜说明
              </option>
            </select>
          </label>
          <label
            v-if="mode === 'apply' && beats.length > 1"
            class="field-label"
            >使用步骤
            <select
              v-model.number="requestedStep"
              class="choice-input"
              aria-label="使用步骤"
              :disabled="busy"
              @change="emit('clear-error')"
            >
              <option
                class="choice-item"
                :value="0"
              >
                全部步骤
              </option>
              <option
                v-for="(beat, index) in beats"
                :key="index"
                class="choice-item"
                :value="index + 1"
              >
                第 {{ index + 1 }} 步 · {{ beat.title }}
              </option>
            </select>
          </label>
          <label
            v-if="mode === 'apply'"
            class="field-label"
            >起始格
            <select
              v-model="startId"
              class="choice-input"
              aria-label="起始格"
              :disabled="busy || !current"
              @change="emit('clear-error')"
            >
              <option
                v-for="(panel, index) in panels"
                :key="panel.id"
                class="choice-item"
                :value="panel.id"
              >
                {{ index + 1 }} · {{ panel.name }}
              </option>
            </select>
          </label>
          <button
            class="primary control-btn"
            type="button"
            :disabled="busy || !current || !!problem"
            @click="submit"
          >
            {{ applyLabel }}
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
            class="control-btn"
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

<script lang="ts" setup>
/** 选择分镜技法、试排版式或套用模板，保持原始步骤与已编辑台词的对应关系。 */
import { computed, nextTick, ref, toRaw, watch } from 'vue'
import { Clapperboard, Search, X } from 'lucide-vue-next'

import { UserIssue, outcome } from '@/shared/outcome'
import { referenceSize } from '@/renderer/src/service/library'
import { createCancelHandler, useAnimatedDialog } from '@/renderer/src/lib/backdrop-close'
import type { Layer, Page } from '@/shared/model'
import { isLayerLocked } from '@/shared/layer/layers'
import { panelPoints } from '@/shared/panel/panel-geometry'
import { techniqueArt, type TechniqueTrial } from '@/shared/library/technique-art'
import {
  commonTechniques,
  featuredTechniques,
  libraryGroup,
} from '@/shared/library/library-curation'
import { comicCategories, findComicSkills, skillById } from '@/shared/library/comic-skills'
import {
  buildTechniqueLayers,
  canCreateTechniquePanels,
  techniquePanels,
} from '@/shared/storyboard'
import {
  storyboardTechniques,
  techniqueById,
  techniqueSources,
  type StoryboardTechnique,
  type TechniqueLayout,
} from '@/shared/library/storyboard-techniques'
import {
  capturePanelTemplate,
  savedPanelTemplateSchema,
  templateIds,
  templateNames,
  type SavedPanelTemplate,
} from '@/shared/panel/panel-templates'
import { applyTemplate } from '@/shared/panel/panel-actions'
import { findCanvasBoard } from '@/shared/board/element'
import { pasteOffset } from '@/renderer/src/service/board'
import { composition } from '@/renderer/src/store/composition-context'
import { cloneEditorSnapshot, state, commandService } from '@/renderer/src/service/editor'
import {
  StoryboardShotDiagram,
  hasStoryboardShotDiagram,
} from '@/renderer/src/view/library/StoryboardShotDiagram'
import TechniqueExample from '@/renderer/src/view/library/TechniqueExample.vue'
import ManuscriptThumbnail from '@/renderer/src/view/book/ManuscriptThumbnail.vue'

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
const selectedGroup = ref<string>()
const groups = [commonTechniques, ...comicCategories.map(({ name }) => name)]
const group = computed({
  get: () => libraryGroup(selectedGroup.value, query.value, commonTechniques),
  set: (name: string) => {
    selectedGroup.value = name === commonTechniques && !query.value.trim() ? undefined : name
  },
})
const selectedId = ref('')
const drafts = ref<Record<string, Beat[]>>({})
const layouts = ref<Record<string, TechniqueLayout | ''>>({})
const layoutOptions: { id: TechniqueLayout; name: string; min: number; max: number }[] = [
  { id: 'single', name: '整页单格', min: 1, max: 1 },
  { id: 'borderless', name: '无框格', min: 1, max: 1 },
  { id: 'panorama', name: '横向通栏', min: 1, max: 1 },
  { id: 'bleed', name: '满版出血', min: 1, max: 1 },
  { id: 'split-top', name: '四格 · 首排分两格', min: 4, max: 4 },
  { id: 'split-middle', name: '四格 · 中排分两格', min: 4, max: 4 },
  { id: 'wide-first', name: '五格 · 开头宽格', min: 5, max: 5 },
  { id: 'wide-middle', name: '五格 · 中间宽格', min: 5, max: 5 },
  { id: 'wide-last', name: '五格 · 结尾宽格', min: 5, max: 5 },
  { id: 'column', name: '上下分排', min: 2, max: 6 },
  { id: 'pair', name: '左右并排', min: 2, max: 2 },
  { id: 'triptych', name: '三格并排', min: 3, max: 3 },
  { id: 'grid', name: '均分网格', min: 3, max: 6 },
  { id: 'staggered', name: '错列分格', min: 2, max: 6 },
  { id: 'hero', name: '末格突出', min: 2, max: 6 },
  { id: 'inset', name: '主格加插格', min: 2, max: 2 },
  { id: 'vertical-span', name: '纵格跨行', min: 3, max: 3 },
  { id: 'diagonal', name: '斜格并列', min: 2, max: 3 },
  { id: 'diagonal-strips', name: '平行斜格', min: 2, max: 6 },
  { id: 'spread', name: '跨页通栏与双格', min: 3, max: 3 },
  { id: 'overlap', name: '格框叠置', min: 2, max: 2 },
  { id: 'portrait-sidebar', name: '全身像与旁格', min: 4, max: 4 },
  { id: 'serpentine', name: '蛇形四格', min: 4, max: 4 },
  { id: 'pause', name: '留白停顿', min: 2, max: 6 },
]
const section = ref<'techniques' | 'templates'>('techniques')
const templateError = ref('')
const templateId = ref<string>('')
const templateMode = ref<'overlay' | 'remap' | 'new'>('overlay')
const templateKey = 'chiyo.panel-templates'
const templateName = ref('')
const templateGutters = ref<{ gutterH?: number; gutterV?: number }>({})
const setTemplateGutter = (axis: 'gutterH' | 'gutterV', event: Event) => {
  const value = (event.target as HTMLInputElement).valueAsNumber
  templateGutters.value[axis] = Number.isFinite(value)
    ? Math.max(0, Math.min(100, value))
    : undefined
}
const storedTemplates = (): SavedPanelTemplate[] => {
  try {
    const values: unknown = JSON.parse(localStorage.getItem(templateKey) ?? '[]')
    if (Array.isArray(values)) {
      return values.slice(0, 30).flatMap((value) => {
        const parsed = savedPanelTemplateSchema.safeParse(value)
        return parsed.success ? [parsed.data] : []
      })
    }
  } catch {
    return []
  }
  return []
}
const templates = ref<SavedPanelTemplate[]>([])
const saveTemplate = () => {
  const target = props.page
  if (!target || !templateName.value.trim()) {
    return
  }
  try {
    const template = capturePanelTemplate(target, templateName.value)
    const collection = [
      ...templates.value.filter((entry) => entry.name !== template.name),
      template,
    ]
    if (collection.length > 30) {
      throw new UserIssue('最多保存 30 个分镜模板，请先移除一个')
    }
    localStorage.setItem(templateKey, JSON.stringify(collection))
    templates.value = collection
    templateId.value = template.id
    templateName.value = ''
    templateError.value = ''
  } catch (failure) {
    templateError.value = outcome.fromIssue(failure, '未能生成分镜预览，请核对画格与模板。').message
  }
}
const removeTemplate = (id: string) => {
  const collection = templates.value.filter((template) => template.id !== id)
  localStorage.setItem(templateKey, JSON.stringify(collection))
  templates.value = collection
}

const templateOptions = computed(() => [
  ...templates.value.map((template) => ({
    id: template.id,
    label: template.name,
    choice: toRaw(template),
  })),
  ...templateIds.map((id) => ({ id, label: templateNames[id], choice: id })),
])
const chosenTemplate = computed(
  () =>
    templateOptions.value.find((entry) => entry.id === templateId.value) ??
    templateOptions.value[0],
)
const templatePreview = computed(() => {
  if (!isOpen.value || section.value !== 'templates' || !chosenTemplate.value) {
    return
  }
  const source = props.page
  const { width, height, dpi, margin, printRenderer } = source
  const previewPage: Page =
    templateMode.value === 'new'
      ? {
          id: crypto.randomUUID(),
          name: chosenTemplate.value.label,
          width,
          height,
          dpi,
          margin,
          printRenderer,
          layers: [],
        }
      : cloneEditorSnapshot(source)
  const action = {
    type: 'panel.apply-template' as const,
    pageId: previewPage.id,
    templateId: chosenTemplate.value.choice,
    mode: templateMode.value === 'remap' ? ('remap' as const) : ('overlay' as const),
    gap: composition.splitGap,
    ...templateGutters.value,
  }
  try {
    applyTemplate(previewPage, action)
    return { page: previewPage, action }
  } catch (failure) {
    return { error: outcome.fromIssue(failure, '未能生成分镜预览，请核对画格与模板。').message }
  }
})
const submitTemplate = async () => {
  const preview = templatePreview.value
  if (!preview?.page || !state.value || props.busy || props.page.id !== composition.pageId) {
    return
  }
  let operationResult: Awaited<ReturnType<typeof commandService.execute>>
  if (templateMode.value === 'new') {
    const boardId = composition.boardId === 'default' ? undefined : composition.boardId
    const board = findCanvasBoard(state.value.project, boardId)
    const item = board?.items.find((entry) => entry.id === composition.itemId)
    if (!board || !item) {
      return
    }
    const { offsetX, offsetY } = pasteOffset({
      entries: [item],
      existing: board.items,
      dx: item.width + 32,
      dy: 0,
    })
    operationResult = await commandService.execute(
      {
        type: 'page.add',
        draftOf:
          props.page.adopted === false && !props.page.variantGroupId ? 'standalone' : props.page.id,
        activate: false,
        page: preview.page,
        anchor: { id: props.page.id, side: 'after' },
        boardPlacement: {
          boardId,
          id: crypto.randomUUID(),
          width: item.width,
          height: item.height,
          x: item.x + offsetX,
          y: item.y + offsetY,
          z: Math.min(100000, Math.max(...board.items.map((entry) => entry.z)) + 1),
        },
      },
      props.revision,
    )
  } else {
    operationResult = await commandService.execute(preview.action, props.revision)
  }
  if (!operationResult.success) {
    templateError.value = operationResult.message
  } else {
    close()
  }
}
const mode = ref<Mode>('create')
const requestedStep = ref(0)
const startId = ref('')
const openedRevision = ref(0)
const canCreate = computed(() => canCreateTechniquePanels(props.page))
const panels = computed(() => techniquePanels(props.page, props.direction))
const matches = computed(() => {
  const isFeatured = group.value === commonTechniques
  const entries = findComicSkills(query.value, isFeatured ? '' : group.value)
  const ids = new Set(entries.map(({ id }) => id))
  const ordered = isFeatured ? featuredTechniques.filter((id) => ids.has(id)) : [...ids]
  return ordered.flatMap((id) => techniqueById.get(id) ?? [])
})
const current = computed(
  () => matches.value.find((entry) => entry.id === selectedId.value) ?? matches.value[0],
)
const trialSteps = ref<Record<string, number[] | undefined>>({})
const sourceSteps = computed(() =>
  mode.value !== 'apply' && current.value ? trialSteps.value[current.value.id] : undefined,
)
const beats = computed(() => {
  const all = (current.value && drafts.value[current.value.id]) ?? []
  return sourceSteps.value?.map((n) => all[n - 1]) ?? all
})
const changeLayout = () => {
  const id = current.value?.id
  if (id && !layouts.value[id]) {
    trialSteps.value[id] = undefined
  }
  emit('clear-error')
}
const tryLayout = (trial: TechniqueTrial) => {
  const technique = current.value
  if (!technique || props.busy || mode.value === 'apply') return
  layouts.value[technique.id] = trial.layout
  trialSteps.value[technique.id] = trial.steps
  emit('clear-error')
}
const selectedStep = computed(() =>
  mode.value === 'apply' &&
  beats.value.length > 1 &&
  requestedStep.value > 0 &&
  requestedStep.value <= beats.value.length
    ? requestedStep.value
    : undefined,
)
const unavailableFiles = ref(new Set<string>())
const markUnavailable = (file: string) => {
  if (unavailableFiles.value.has(file)) return
  unavailableFiles.value.add(file)
  console.warn('分镜示例图不可用', { file })
}

// 试排可以删格或交换次序。原图和备用示意图都用原始步骤，表单仍按试排后的读序编号。
const getExample = (index: number) => {
  const technique = current.value
  if (!technique) return
  const step = sourceSteps.value?.[index] ?? index + 1
  const source = technique.beats[step - 1]
  if (!source) return
  const title = source.title + '示例'
  const file = techniqueArt[technique.id]?.steps?.[step - 1]
  const size = referenceSize(file)
  if (file && size && !unavailableFiles.value.has(file))
    return { kind: 'image' as const, step, title, file, ...size }
  if (hasStoryboardShotDiagram(technique.id, step)) return { kind: 'diagram' as const, step, title }
}
const visibleBeats = computed(() =>
  beats.value
    .map((beat, index) => ({ beat, step: index + 1, example: getExample(index) }))
    .filter(({ step }) => !selectedStep.value || step === selectedStep.value),
)
const availableLayouts = computed(() =>
  layoutOptions.filter(({ min, max }) => min <= beats.value.length && beats.value.length <= max),
)
const appliedTechnique = computed(() => {
  const technique = current.value
  const override = technique && layouts.value[technique.id]
  return technique && override && mode.value !== 'apply'
    ? {
        ...technique,
        layout: override,
        sourceSteps: sourceSteps.value,
        beats: sourceSteps.value?.map((n) => technique.beats[n - 1]) ?? technique.beats,
      }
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
      layers: buildTechniqueLayers({
        page: props.page,
        technique,
        direction: props.direction,
        beats: technique.beats,
      }),
    }
  } catch (failure) {
    return {
      layers: [],
      error: outcome.fromIssue(failure, '未能生成分镜预览，请核对画格与模板。').message,
    }
  }
})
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

const readPage = () => {
  openedRevision.value = props.revision
  const preferredId = isOpen.value ? startId.value : props.selectedPanelId
  startId.value =
    panels.value.find((panel) => panel.id === preferredId)?.id ?? panels.value[0]?.id ?? ''
  if (mode.value === 'create' && !canCreate.value) {
    mode.value = 'new'
  }
  if (mode.value === 'apply' && !panels.value.length) {
    mode.value = 'new'
  }
  emit('clear-error')
}
const open = async () => {
  if (isOpen.value || props.busy) return
  section.value = 'techniques'
  templates.value = storedTemplates()
  templateError.value = ''
  templateMode.value = 'overlay'
  selectedGroup.value = undefined
  query.value = ''
  selectedId.value = matches.value[0]?.id ?? ''
  requestedStep.value = 0
  trialSteps.value = {}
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
const close = useAnimatedDialog(dialog, () => {
  isOpen.value = false
  void nextTick(() => trigger.value?.focus({ preventScroll: true }))
})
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
    if (isOpen.value) {
      close()
    }
  },
)
const choose = (id: string) => {
  selectedId.value = id
  emit('clear-error')
}
const selectSourceLink = (event: FocusEvent) => {
  if (event.currentTarget instanceof HTMLInputElement) {
    event.currentTarget.select()
  }
}
const submit = () => {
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
const previewNumber = (layer: Layer) => {
  return mode.value === 'apply' ? targetNumbers.value.get(layer.id) : layer.readingOrder
}

const applyLabel = computed(() => {
  if (mode.value === 'new') return '新建分镜备选'
  return mode.value === 'apply' ? '写入已有格' : '创建分镜格'
})

const requestCancel = createCancelHandler(() => props.busy, close)
</script>

<style lang="less" scoped>
:where(.view--storyboard-technique-picker) {
  &.technique-trigger {
    gap: 4px;
    white-space: nowrap;
  }

  &.technique-picker {
    width: min(960px, 94vw);
    max-width: none;
    height: min(760px, 90vh);
    max-height: none;
    padding: 0;
    overflow: hidden;
    border: 1px solid var(--line);
    border-radius: 11px;
    background: var(--surface);
    color: var(--text);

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

    > .control-btn {
      padding: 4px;
      border-color: transparent;
      background: transparent;
    }
  }

  .template-browser {
    padding: 12px;
    overflow: auto;
  }

  .template-browser .subsection-title {
    font-size: 13px;
  }

  .template-save,
  .template-row {
    display: flex;
    gap: 4px;
    margin-bottom: 4px;
  }

  .template-save .field-input,
  .template-row :where(.control-btn:first-child) {
    flex: 1;
    min-width: 0;
  }

  .template-preview {
    min-height: 0;
    padding: 12px;
    background: var(--surface-raised);
  }

  .apply-controls .field-input[type='number'] {
    width: 60px;
  }

  .template-browser :where(.control-btn[aria-pressed='true']) {
    background: var(--surface-raised);
    color: var(--accent);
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
    margin: 0;
  }

  .technique-list,
  .technique-detail {
    min-width: 0;
    overflow: auto;
  }

  .technique-list {
    padding: 0 8px 10px;

    .control-btn {
      display: grid;
      justify-content: start;
      gap: 2px;
      justify-items: start;
      width: 100%;
      padding: 7px 10px;
      border-color: transparent;
      background: transparent;
      text-align: left;
    }

    .control-btn:hover {
      background: var(--surface-raised);
    }

    .control-btn[aria-pressed='true'] {
      background: var(--accent-soft);
      color: var(--accent);
    }

    .tip-text,
    .desc-text {
      color: var(--text-muted);
    }

    .desc-text {
      margin: 10px 4px;
    }
  }

  .technique-detail {
    --example-height: clamp(185px, 32vh, 320px);

    padding: 18px;

    .subsection-title {
      margin: 0 0 8px;
      font-size: 19px;
    }

    .topic-title {
      margin: 18px 0 10px;
      font-size: 13px;
    }
  }

  .technique-summary {
    display: grid;
    align-items: start;
    gap: 18px;
    grid-template-columns: minmax(0, 1fr) minmax(96px, 27%);

    .desc-text {
      margin: 0 0 9px;
      line-height: 1.65;
    }
  }

  .technique-caution,
  .technique-preview .media-caption,
  .beat-fields .tip-text,
  .reference-details {
    color: var(--text-muted);
  }

  .technique-preview {
    margin: 0;
    text-align: center;

    > :where(.vector-img, .lucide) {
      display: block;
      width: 100%;
      height: 116px;
    }

    .media-caption {
      margin-top: 5px;
      font-size: 11px;
    }
  }

  .reference-details {
    margin-top: 12px;
    line-height: 1.6;

    .disclosure-title {
      width: fit-content;
      cursor: pointer;
    }

    .bullet-list {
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

    .list-item {
      display: grid;
      align-items: start;
      gap: 9px;
      grid-template-columns: auto minmax(0, 1fr);
    }
  }

  .beat-cue {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 4px;
    padding-top: 7px;
  }

  .beat-sample {
    width: 84px;
    height: 62px;
    object-fit: contain;
    border-radius: 3px;
    background: #ecebe7;
  }

  .sample-diagram {
    display: grid;
    align-items: center;
    overflow: hidden;
  }

  .beat-index {
    color: var(--text-muted);
    white-space: nowrap;
  }

  .beat-fields {
    display: grid;
    gap: 5px;
  }

  .picker-footer {
    padding: 12px 16px;
    border-top: 1px solid var(--line);
  }

  .apply-controls {
    flex-wrap: wrap;
    align-items: end;

    .field-label {
      min-width: 0;
      max-width: 100%;
      margin: 0;
    }

    .choice-input {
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

    .technique-summary {
      gap: 5px;
      grid-template-columns: 1fr;
    }

    .technique-preview {
      justify-self: start;
    }

    .technique-preview > :where(.vector-img, .lucide) {
      width: 84px;
      height: 78px;
    }

    .beat-list .list-item {
      gap: 4px;
      grid-template-columns: 1fr;
    }

    .beat-cue {
      flex-direction: row;
      align-items: center;
      gap: 8px;
    }
  }
}
</style>
