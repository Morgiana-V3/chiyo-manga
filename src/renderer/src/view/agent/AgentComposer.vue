<template>
  <section
    ref="root"
    class="view--agent-composer agent-composer ai-composer content-section"
    aria-label="撰写 AI 消息"
    @keydown.esc="escape"
  >
    <svg
      v-if="busy"
      class="ai-composer-border-track vector-img"
      aria-hidden="true"
    >
      <g class="ai-composer-beam">
        <rect
          v-for="layer in beamLayers"
          :key="layer.length"
          class="shape-rect"
          pathLength="1000"
          :stroke-dasharray="layer.length + ' ' + (1000 - layer.length)"
          :style="layer.style"
        />
      </g>
    </svg>
    <p
      v-if="error"
      class="ai-error desc-text"
      role="alert"
    >
      {{ error }}
    </p>
    <div class="composer-field">
      <div
        ref="editor"
        class="composer-editor ai-inline-editor"
        :class="{ 'is-empty': !draft.length }"
        :contenteditable="!disabled"
        role="textbox"
        tabindex="0"
        aria-multiline="true"
        :aria-autocomplete="trigger ? 'list' : undefined"
        :aria-activedescendant="trigger ? inlinePicker?.activeId : undefined"
        :aria-controls="trigger ? inlinePicker?.listId : undefined"
        :aria-readonly="disabled"
        aria-label="给画布 AI 的消息"
        :data-placeholder="
          busy ? '正在回复，可以先写下一条…' : '输入消息，按 @ 引用画布，按 / 选择技能'
        "
        @beforeinput="beforeInput"
        @input="updateInput"
        @click="clickEditor"
        @keyup.left.right.home.end="updateTrigger"
        @pointerup="rememberSelection"
        @compositionstart="startComposition"
        @compositionend="endComposition"
        @blur="rememberSelection"
        @paste="paste"
        @dragover.prevent
        @drop.prevent
        @keydown="editorKeys"
      />
      <span
        ref="animatedCaret"
        class="composer-caret item-text"
        aria-hidden="true"
        hidden
      />
    </div>
    <p
      v-if="notice"
      class="composer-notice desc-text"
      role="status"
    >
      {{ notice }}
    </p>
    <div class="ai-composer-actions">
      <button
        ref="referenceButton"
        type="button"
        class="ai-icon-btn ai-action-icon control-btn"
        aria-label="引用画布元素"
        title="引用画布元素"
        :disabled="disabled"
        :aria-expanded="palette === 'reference'"
        @pointerdown.prevent
        @click="togglePalette('reference')"
      >
        <AtSign :size="15" />
      </button>
      <button
        ref="skillButton"
        type="button"
        class="ai-icon-btn ai-action-icon control-btn"
        aria-label="技能"
        title="技能"
        :disabled="disabled"
        :aria-expanded="palette === 'skill'"
        @pointerdown.prevent
        @click="togglePalette('skill')"
      >
        <WandSparkles :size="15" />
      </button>
      <AgentModelPicker
        :model="model"
        :open="palette === 'model'"
        :disabled="busy || disabled"
        @toggle="toggleModels"
        @close="closePalette"
        @choose="chooseModel"
        @settings="openSettings"
      />
      <button
        v-if="busy"
        type="button"
        class="ai-send ai-stop control-btn"
        aria-label="停止 AI 对话"
        title="停止 AI 对话"
        @click="emit('stop')"
      >
        <Square :size="13" />
      </button>
      <button
        v-else
        type="button"
        class="ai-send control-btn"
        aria-label="发送给画布 AI"
        title="Enter 发送，Shift + Enter 换行"
        :disabled="disabled || !hasDraft || !model.trim()"
        @click="send"
      >
        <ArrowUp :size="15" />
      </button>
    </div>

    <AgentPicker
      v-if="palette === 'reference'"
      :key="trigger ? 'inline' : 'toolbar'"
      ref="referencePicker"
      label="搜索画布与资料"
      :groups="referenceGroups"
      :button-anchor="referenceButton"
      :inline-query="trigger?.query"
      :anchor="trigger?.range"
      @choose="chooseReference"
      @close="dismissPicker"
    />
    <AgentSkillPicker
      ref="skillPicker"
      :open="palette === 'skill'"
      :button-anchor="skillButton"
      :anchor="trigger?.range"
      :query="trigger?.query"
      :skills="skills"
      :selected-ids="skillIds"
      :replacement="replacementRange"
      @catalog="emit('catalog', $event)"
      @choose="chooseSkill({ id: $event })"
      @imported="chooseImported"
      @close="closePalette"
      @focus-composer="focus()"
    />
  </section>
</template>

<script lang="ts" setup>
/** 编辑画布 AI 的消息草稿，支持插入素材、技能与节点引用，以及发送或停止请求。 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { ArrowUp, AtSign, LibraryBig, Palette, Square, WandSparkles } from 'lucide-vue-next'

import type { WorkspaceAgentReference, WorkspaceAgentSegment } from '@/shared/agent/workspace-agent'
import type { WorkspaceSkill } from '@/shared/agent/workspace-skills'
import { referenceLimit, contextIds, hasDraftContent, chipIds } from '@/renderer/src/service/agent'
import {
  caretMarker,
  useComposerField,
  elementKinds as icons,
  elementLabels as labels,
} from '@/renderer/src/hook/agent'
import { comicSkills, skillKeywords } from '@/shared/library/comic-skills'
import { productionWorkflows } from '@/shared/workflow/production-workflows'
import {
  libraryReferenceName,
  techniqueReferenceLimit,
  stylePreset,
} from '@/shared/library/technique-reference'
import { useComposerCaret } from '@/renderer/src/lib/composer-caret'
import {
  AgentPicker,
  type AgentPickerGroup,
  type AgentPickerItem,
} from '@/renderer/src/view/agent/AgentPicker'

import AgentSkillPicker from './AgentSkillPicker.vue'
import AgentModelPicker from './AgentModelPicker.vue'

const props = defineProps<{
  draft: WorkspaceAgentSegment[]
  elements: WorkspaceAgentReference[]
  skills: WorkspaceSkill[]
  model: string
  error: string
  busy: boolean
  disabled: boolean
}>()
const emit = defineEmits<{
  draft: [segments: WorkspaceAgentSegment[]]
  model: [name: string]
  catalog: [skills: WorkspaceSkill[]]
  settings: []
  send: []
  stop: []
}>()

type Trigger = { kind: 'reference' | 'skill'; query: string; range: Range }
const root = ref<HTMLElement>()
const beamLayers = Array.from({ length: 18 }, (_, index) => {
  const t = index / 17
  const length = Math.round(240 - 228 * t)
  // 虚线中心统一对齐到归一化为 1000 个单位的路径。
  return {
    length,
    style: {
      '--beam-from': 1000 + length / 2 + 'px',
      '--beam-to': length / 2 + 'px',
      stroke: 'color-mix(in srgb, var(--text) ' + Math.round(55 * t) + '%, var(--accent))',
      strokeOpacity: 0.055 + t * 0.055,
    },
  }
})
const skillButton = ref<HTMLButtonElement>()
const referenceButton = ref<HTMLButtonElement>()
const {
  editor,
  makeChip,
  insert,
  currentRange,
  focus,
  rememberSelection,
  removeChip,
  removeSelectedChip,
  deletePreviousChip,
  syncDraft,
} = useComposerField(
  () => props.draft,
  () => props.disabled,
  (segments) => emit('draft', segments),
)
const referencePicker = ref<InstanceType<typeof AgentPicker>>()
const skillPicker = ref<InstanceType<typeof AgentSkillPicker>>()
const palette = ref<'reference' | 'skill' | 'model'>()
const trigger = ref<Trigger>()
const toolbarRange = ref<Range>()
const replacementRange = computed(() => trigger.value?.range ?? toolbarRange.value)
const inlinePicker = computed(() =>
  trigger.value?.kind === 'skill' ? skillPicker.value : referencePicker.value,
)
const notice = ref('')
let isComposing = false

const referencedIds = computed(() => new Set(contextIds(props.draft)))
const techniqueIds = computed(() => chipIds(props.draft, 'technique'))
const skillIds = computed(() => chipIds(props.draft, 'skill'))
const hasDraft = computed(() => hasDraftContent(props.draft))
const referenceGroups = computed<AgentPickerGroup[]>(() => {
  const groups: AgentPickerGroup[] = []
  for (const kind of Object.keys(labels) as WorkspaceAgentReference['kind'][]) {
    const entries = props.elements.filter((item) => item.kind === kind)
    if (entries.length) {
      groups.push({
        label: labels[kind],
        icon: icons[kind],
        items: entries.map((item) => ({
          id: item.id,
          name: item.name,
          thumbnail: item.thumbnailUrl,
          selected: referencedIds.value.has(item.id),
          disabled: !referencedIds.value.has(item.id) && referencedIds.value.size >= referenceLimit,
        })),
      })
    }
  }
  const libraryItem = ({
    id,
    name,
    detail,
    keywords = '',
    file,
  }: {
    id: string
    name: string
    detail: string
    keywords?: string
    file?: string
  }): AgentPickerItem => ({
    id,
    name,
    detail,
    keywords,
    thumbnail: file ? './reference/' + file : undefined,
    selected: techniqueIds.value.includes(id),
    disabled:
      !techniqueIds.value.includes(id) && techniqueIds.value.length >= techniqueReferenceLimit,
  })
  groups.push(
    {
      label: '漫画技巧',
      icon: LibraryBig,
      items: comicSkills.map((skill) =>
        libraryItem({
          id: skill.id,
          name: skill.name,
          detail: skill.category + ' · ' + skill.topic,
          keywords: skillKeywords(skill),
          file: skill.thumbnail,
        }),
      ),
    },
    {
      label: 'AI 制作流程',
      icon: LibraryBig,
      items: productionWorkflows.flatMap((flow) => [
        libraryItem({
          id: flow.id,
          name: flow.name,
          detail: flow.summary,
          keywords: flow.models.map((m) => m.name).join(' '),
        }),
        ...flow.steps.map((s) =>
          libraryItem({
            id: flow.id + '/' + s.id,
            name: s.name,
            detail: s.tool,
            keywords: s.action,
          }),
        ),
      ]),
    },
    {
      label: '画风预设',
      icon: Palette,
      items: [
        libraryItem({
          id: stylePreset.id,
          name: stylePreset.name,
          detail: 'NovelAI V5 正向与负向提示词',
        }),
      ],
    },
    {
      label: '技能',
      icon: WandSparkles,
      items: props.skills.map((skill) => ({
        id: skill.id,
        name: skill.name,
        detail: skill.description,
        selected: skillIds.value.includes(skill.id),
        disabled: skillIds.value.length >= 3 && !skillIds.value.includes(skill.id),
      })),
    },
  )
  return groups
})

const addReferences = (ids: string[], replacement?: Range): void => {
  if (props.disabled || isComposing) {
    return
  }
  const unique = new Set(referencedIds.value)
  const nodes: Node[] = []
  notice.value = ''
  for (const id of ids) {
    const item = props.elements.find((element) => element.id === id)
    if (!item) {
      continue
    }
    if (unique.size >= referenceLimit && !unique.has(id)) {
      notice.value = '最多引用 12 个不同元素'
      continue
    }
    nodes.push(makeChip(item), document.createTextNode(caretMarker))
    unique.add(id)
  }
  if (nodes.length) {
    closePalette()
    insert(nodes, replacement)
  }
}

const closePalette = (): void => {
  palette.value = undefined
  trigger.value = undefined
  toolbarRange.value = undefined
}

const togglePalette = (kind: 'reference' | 'skill'): void => {
  if (palette.value === kind && !trigger.value) {
    closePalette()
    focus()
    return
  }
  rememberSelection()
  const replacement = replacementRange.value ?? triggerAtCaret()?.range
  closePalette()
  toolbarRange.value = replacement
  notice.value = ''
  palette.value = kind
}

const triggerAtCaret = (): Trigger | undefined => {
  const range = currentRange()
  if (!range?.collapsed || isComposing || props.disabled) return
  const start = range.startContainer
  let node: Node | null =
    start instanceof Text ? start : (start.childNodes[range.startOffset - 1] ?? null)
  let suffix = ''
  // Chromium 可能把触发字符和输入法文字放在相邻文本节点中。
  while (node instanceof Text) {
    const part = node === start ? node.data.slice(0, range.startOffset) : node.data
    const text = part + suffix
    const match = /([@＠/／])([^@＠/／\n\u200b]{0,64})$/.exec(text)
    if (match) {
      range.setStart(node, match.index)
      return { kind: /[@＠]/.test(match[1]) ? 'reference' : 'skill', query: match[2], range }
    }
    if (text.length > 64 || /[\n\u200b@＠/／]/.test(part)) return
    suffix = text
    node = node.previousSibling
  }
}

const updateTrigger = (): void => {
  const next = triggerAtCaret()
  if (!next) {
    if (trigger.value) {
      closePalette()
    }
    return
  }
  rememberSelection()
  toolbarRange.value = undefined
  trigger.value = next
  palette.value = next.kind
}

const updateInput = (): void => {
  syncDraft()
  if (!isComposing) {
    updateTrigger()
  }
}

const startComposition = () => {
  isComposing = true
  closePalette()
}

const endComposition = (): void => {
  isComposing = false
  updateInput()
}

const clickEditor = (event: MouseEvent): void => {
  if (palette.value && !trigger.value) {
    closePalette()
  }
  const remove = (event.target as Element).closest('.agent-inline-remove')
  const chip = remove?.closest('.agent-inline-chip')
  if (chip && !props.disabled) {
    removeChip(chip)
    notice.value = ''
    closePalette()
  } else {
    updateTrigger()
  }
}

const paste = (event: ClipboardEvent): void => {
  event.preventDefault()
  if (props.disabled || !event.clipboardData) {
    return
  }
  const value = event.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n')
  if (value) {
    insert([document.createTextNode(value)], currentRange())
    updateTrigger()
  }
}

const chooseReference = (item: AgentPickerItem, group: string): void => {
  if (group === '技能') {
    chooseSkill({ id: item.id })
    return
  }
  const replacement = replacementRange.value
  if (!libraryReferenceName(item.id)) {
    addReferences([item.id], replacement)
    return
  }
  addTechnique(item.id, replacement)
}

const addTechnique = (id: string, replacement?: Range): boolean => {
  const name = libraryReferenceName(id)
  if (!name || props.disabled || isComposing) return false
  closePalette()
  if (techniqueIds.value.includes(id)) {
    if (replacement) {
      insert([], replacement)
    }
    return true
  }
  if (techniqueIds.value.length >= techniqueReferenceLimit) {
    notice.value = '每条消息最多引用 ' + techniqueReferenceLimit + ' 项资料'
    return false
  }
  notice.value = ''
  insert(
    [makeChip({ type: 'technique', id, name }), document.createTextNode(caretMarker)],
    replacement,
  )
  return true
}

const dismissPicker = () => {
  closePalette()
  focus()
}

const quoteSelection = (value: string) => {
  if (props.disabled || isComposing) return
  closePalette()
  const quote = value
    .trim()
    .split(/\r?\n/)
    .map((line) => '> ' + line)
    .join('\n')
  insert([document.createTextNode((props.draft.length ? '\n' : '') + quote + '\n\n' + caretMarker)])
}

const chooseSkill = ({
  id,
  isToggleEnabled = true,
  replacement = replacementRange.value,
}: {
  id: string
  isToggleEnabled?: boolean
  replacement?: Range | undefined
}): void => {
  const skill = props.skills.find((entry) => entry.id === id)
  if (!skill || props.disabled || isComposing) return
  closePalette()
  notice.value = ''
  if (skillIds.value.includes(id)) {
    if (replacement) {
      insert([], replacement)
    }
    if (isToggleEnabled) {
      removeSelectedChip('skill', id)
    }
    return
  }
  if (skillIds.value.length >= 3) {
    notice.value = '当前对话最多启用 3 个技能'
    focus()
    return
  }
  insert(
    [makeChip({ type: 'skill', id, name: skill.name }), document.createTextNode(caretMarker)],
    replacement,
  )
}

const chooseImported = (id: string, replacement?: Range) => {
  void nextTick(() => chooseSkill({ id, isToggleEnabled: false, replacement }))
}

const toggleModels = () => {
  const isPreviouslyOpen = palette.value === 'model'
  rememberSelection()
  closePalette()
  if (!isPreviouslyOpen) {
    palette.value = 'model'
  }
}

const chooseModel = (name: string) => {
  emit('model', name)
  dismissPicker()
}

const animatedCaret = ref<HTMLElement>()
useComposerCaret(editor, animatedCaret)

const editorKeys = (event: KeyboardEvent): void => {
  if ((event.target as Element).closest('.agent-inline-remove')) return
  if (isComposing || event.isComposing || event.keyCode === 229 || props.disabled) {
    return
  }
  if (referencePicker.value?.handleKey(event) || skillPicker.value?.handleKey(event)) {
    return
  }
  if (event.key === 'Backspace' && deletePreviousChip()) {
    notice.value = ''
    closePalette()
    event.preventDefault()
  } else if (event.key === 'Enter' && !event.shiftKey) {
    event.stopPropagation()
    event.preventDefault()
    if (!event.repeat) {
      send()
    }
  }
}

const beforeInput = (event: InputEvent): void => {
  if (event.inputType.startsWith('format')) {
    event.preventDefault()
    return
  }
  if (
    !isComposing &&
    !event.isComposing &&
    ['insertParagraph', 'insertLineBreak'].includes(event.inputType)
  ) {
    event.preventDefault()
    insert([document.createTextNode('\n' + caretMarker)], currentRange())
    closePalette()
  }
}

const escape = (event: KeyboardEvent): void => {
  if (isComposing || event.isComposing || event.keyCode === 229) {
    event.stopPropagation()
    return
  }
  if (palette.value) {
    event.stopPropagation()
    closePalette()
    focus()
  }
}

const outside = (event: PointerEvent): void => {
  if (palette.value && !root.value?.contains(event.target as Node)) {
    closePalette()
  }
}

const openSettings = (): void => {
  closePalette()
  emit('settings')
}

const send = (): void => {
  if (!isComposing && !props.disabled && hasDraft.value && props.model.trim() && !props.busy) {
    closePalette()
    emit('send')
  }
}

onMounted(() => {
  window.addEventListener('pointerdown', outside, true)
})
onBeforeUnmount(() => window.removeEventListener('pointerdown', outside, true))
defineExpose({ addReferences, addTechnique, focus, quoteSelection, closePalette })
</script>

<style lang="less" scoped>
:where(.view--agent-composer) {
  &.ai-composer {
    position: relative;
    z-index: 1;
    display: grid;
    flex: 0 0 auto;
    padding: 10px;
    margin: 0 12px 12px;
    border: 1px solid var(--line);
    border-radius: 12px;
    background: var(--surface-raised);
  }

  .ai-composer-border-track {
    position: absolute;
    inset: -1px;
    width: calc(100% + 2px);
    height: calc(100% + 2px);
    overflow: visible;
    fill: none;
    stroke-width: 1.5px;
    stroke-linecap: round;
    pointer-events: none;
  }

  .ai-composer-beam .shape-rect {
    width: calc(100% - 1.5px);
    height: calc(100% - 1.5px);
    x: 0.75px;
    y: 0.75px;
    rx: 11.25px;
    animation: agent-composer-ai-border-beam 3.2s linear infinite;
  }

  .composer-field {
    position: relative;
    min-width: 0;
    overflow: clip;
  }

  .composer-caret {
    position: absolute;
    inset: 0 auto auto 0;
    border-radius: 2px;
    background: var(--accent);
    pointer-events: none;
    user-select: none;
  }

  @media (prefers-reduced-motion: no-preference) and (forced-colors: none) {
    .ai-inline-editor[data-custom-caret] {
      caret-color: transparent;
    }

    .composer-caret.glide {
      transition: transform 72ms cubic-bezier(0.16, 0.8, 0.34, 1);
    }

    .composer-caret.idle {
      animation: agent-composer-composer-blink 1.1s step-end infinite;
    }
  }

  .ai-inline-editor {
    position: relative;
    min-width: 0;
    min-height: 64px;
    max-height: 180px;
    padding: 4px 2px;
    overflow-y: auto;
    border: 0;
    background: transparent;
    outline: none;
    caret-color: var(--accent);
    font-family: inherit;
    font-size: 13px;
    color: var(--text);
    line-height: 1.65;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    cursor: text;
    user-select: text;
  }

  .ai-inline-editor.is-empty::before {
    content: attr(data-placeholder);
    position: absolute;
    inset: 4px 2px auto;
    color: var(--text-muted);
    cursor: text;
    pointer-events: none;
  }

  .ai-composer-actions {
    display: flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
    padding-top: 2px;
  }

  .ai-action-icon {
    flex-shrink: 0;
    width: 28px;
    height: 28px;
  }

  .ai-send {
    display: grid;
    flex-shrink: 0;
    place-items: center;
    width: 28px;
    height: 28px;
    min-height: 0;
    padding: 0;
    border: 0;
    border-radius: 8px;
    background: var(--accent);
    color: var(--on-accent);
    cursor: pointer;
    transition:
      background-color var(--motion-fast) var(--ease-out),
      opacity var(--motion-fast) var(--ease-out);
  }

  .ai-send:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  .ai-send:hover:not(:disabled) {
    background: var(--accent-hover);
  }

  .ai-stop {
    background: var(--text);
    color: var(--surface);
  }

  .ai-error {
    max-height: 76px;
    padding: 6px 8px;
    margin: 0 0 6px;
    overflow: auto;
    border-radius: 7px;
    background: var(--danger-surface);
    font-size: 12px;
    color: var(--danger-text);
    overflow-wrap: anywhere;
  }

  .composer-notice {
    margin: 0;
    font-size: 11px;
    color: var(--text-muted);
  }

  @media (prefers-reduced-motion: reduce) {
    .ai-composer-beam .shape-rect {
      stroke-dashoffset: var(--beam-to);
      animation: none;
    }
  }
}

@keyframes agent-composer-ai-border-beam {
  from {
    stroke-dashoffset: var(--beam-from);
  }

  to {
    stroke-dashoffset: var(--beam-to);
  }
}

@keyframes agent-composer-composer-blink {
  50% {
    opacity: 0;
  }
}
</style>
