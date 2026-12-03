<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ArrowUp, AtSign, Check, Search, Settings2, Square, WandSparkles, X } from 'lucide-vue-next'
import type {
  WorkspaceAgentReference,
  WorkspaceAgentSegment,
} from '../../../shared/workspace-agent'
import type { WorkspaceSkill } from '../../../shared/workspace-skills'
import { referenceLimit, contextIds, fuzzySearch, hasDraftContent } from '../board/agent-segments'
import {
  caretMarker,
  useComposerField,
  elementKinds as icons,
  elementLabels as labels,
} from '../board/use-composer-field'
import { libraryReferenceName } from '../../../shared/technique-reference'
import AgentSkillPicker from './AgentSkillPicker.vue'

const props = defineProps<{
  techniqueIds: string[]
  draft: WorkspaceAgentSegment[]
  elements: WorkspaceAgentReference[]
  skills: WorkspaceSkill[]
  skillIds: string[]
  model: string
  busy: boolean
  disabled: boolean
  settingsOpen: boolean
}>()
const emit = defineEmits<{
  removeTechnique: [id: string]
  draft: [segments: WorkspaceAgentSegment[]]
  skills: [ids: string[]]
  catalog: [skills: WorkspaceSkill[]]
  settings: []
  send: []
  stop: []
}>()

type Trigger = { kind: 'reference' | 'skill'; query: string; range: Range }
const readOnly = defineModel<boolean>('readOnly')
const root = ref<HTMLElement>()
const {
  editor,
  makeChip,
  insert,
  currentRange,
  focus,
  rememberSelection,
  removeChip,
  deletePreviousChip,
  syncDraft,
} = useComposerField(
  () => props.draft,
  () => props.busy,
  (segments) => emit('draft', segments),
)
const search = ref<HTMLInputElement>()
const referenceList = ref<HTMLElement>()
const skillPicker = ref<InstanceType<typeof AgentSkillPicker>>()
const palette = ref<'reference' | 'skill'>()
const trigger = ref<Trigger>()
const query = ref('')
const index = ref(0)
const notice = ref('')
let composing = false

const referencedIds = computed(() => new Set(contextIds(props.draft)))
const selectedSkills = computed(() =>
  props.skillIds.flatMap((id) => props.skills.filter((skill) => skill.id === id)),
)
const hasDraft = computed(() => hasDraftContent(props.draft) || props.techniqueIds.length > 0)
const options = computed(() =>
  props.elements.filter((item) =>
    fuzzySearch(trigger.value?.query ?? query.value, item.name, labels[item.kind]),
  ),
)

watch(options, () => {
  index.value = 0
})

function addReferences(ids: string[], replacement?: Range): void {
  if (props.busy || composing) {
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

function closePalette(): void {
  palette.value = undefined
  trigger.value = undefined
  query.value = ''
}

async function togglePalette(kind: 'reference' | 'skill'): Promise<void> {
  if (palette.value === kind && !trigger.value) {
    closePalette()
    focus()
    return
  }
  rememberSelection()
  closePalette()
  index.value = 0
  notice.value = ''
  palette.value = kind
  if (kind === 'reference') {
    await nextTick()
    search.value?.focus({ preventScroll: true })
  }
}

function updateTrigger(): void {
  const range = currentRange()
  if (!range?.collapsed || composing || props.busy) {
    if (trigger.value) {
      closePalette()
    }
    return
  }
  rememberSelection()
  const node = range.startContainer
  const text = node instanceof Text ? node.data.slice(0, range.startOffset) : ''
  const match = /([@＠/／])([^@＠/／\n\u200b]{0,64})$/.exec(text)
  if (!match) {
    if (trigger.value) {
      closePalette()
    }
    return
  }
  const kind = /[@＠]/.test(match[1]) ? 'reference' : 'skill'
  if (trigger.value?.query !== match[2]) {
    index.value = 0
  }
  range.setStart(node, match.index)
  trigger.value = { kind, query: match[2], range }
  palette.value = kind
}

function updateInput(): void {
  syncDraft()
  if (!composing) {
    updateTrigger()
  }
}

function startComposition() {
  composing = true
  closePalette()
}

function endComposition(): void {
  composing = false
  updateInput()
}

function clickEditor(event: MouseEvent): void {
  const remove = (event.target as Element).closest('.agent-inline-remove')
  if (remove?.parentElement && !props.busy) {
    removeChip(remove.parentElement)
    notice.value = ''
    closePalette()
  } else {
    updateTrigger()
  }
}

function paste(event: ClipboardEvent): void {
  event.preventDefault()
  if (props.busy || !event.clipboardData) {
    return
  }
  const value = event.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n')
  if (value) {
    insert([document.createTextNode(value)], currentRange())
    updateTrigger()
  }
}

function chooseReference(id: string): void {
  addReferences([id], trigger.value?.range)
}

function removeSkill(id: string): void {
  emit(
    'skills',
    props.skillIds.filter((entry) => entry !== id),
  )
}

function chooseSkill(id: string, toggle = true): void {
  if (props.busy) {
    return
  }
  if (props.skillIds.includes(id)) {
    if (toggle) {
      removeSkill(id)
    }
  } else if (props.skillIds.length < 3) {
    emit('skills', [...props.skillIds, id])
  } else {
    notice.value = '当前对话最多启用 3 个技能'
    closePalette()
    focus()
    return
  }
  const replacement = trigger.value?.range
  closePalette()
  if (replacement) {
    insert([], replacement)
  } else {
    focus()
  }
}

function referenceKeys(event: KeyboardEvent): boolean {
  if (palette.value !== 'reference' || event.isComposing || event.keyCode === 229) {
    return false
  }
  if (event.key === 'Enter' && !event.shiftKey) {
    event.stopPropagation()
    event.preventDefault()
    const item = options.value[index.value]
    if (item) {
      chooseReference(item.id)
    }
    return true
  }
  if (!['ArrowDown', 'ArrowUp'].includes(event.key) || !options.value.length) {
    return false
  }
  event.stopPropagation()
  event.preventDefault()
  const length = options.value.length
  const step = event.key === 'ArrowUp' ? -1 : 1
  index.value = (index.value + step + length) % length
  referenceList.value?.children[index.value]?.scrollIntoView({ block: 'nearest' })
  return true
}

function editorKeys(event: KeyboardEvent): void {
  if (composing || event.isComposing || event.keyCode === 229 || props.busy) {
    return
  }
  if (referenceKeys(event) || skillPicker.value?.handleKey(event)) {
    return
  }
  if (event.key === 'Backspace' && deletePreviousChip()) {
    notice.value = ''
    closePalette()
    event.preventDefault()
  } else if (event.key === 'Enter' && !event.shiftKey) {
    event.stopPropagation()
    event.preventDefault()
    send()
  }
}

function beforeInput(event: InputEvent): void {
  if (event.inputType.startsWith('format')) {
    event.preventDefault()
    return
  }
  if (
    !composing &&
    !event.isComposing &&
    ['insertParagraph', 'insertLineBreak'].includes(event.inputType)
  ) {
    event.preventDefault()
    insert([document.createTextNode('\n' + caretMarker)], currentRange())
    closePalette()
  }
}

function escape(event: KeyboardEvent): void {
  if (composing || event.isComposing || event.keyCode === 229) {
    event.stopPropagation()
    return
  }
  if (palette.value) {
    event.stopPropagation()
    closePalette()
    focus()
  }
}

function outside(event: PointerEvent): void {
  if (palette.value && !root.value?.contains(event.target as Node)) {
    closePalette()
  }
}

function openSettings(): void {
  closePalette()
  emit('settings')
}

function send(): void {
  if (!composing && !props.disabled && hasDraft.value && props.model.trim() && !props.busy) {
    closePalette()
    emit('send')
  }
}

onMounted(() => {
  window.addEventListener('pointerdown', outside, true)
})
onBeforeUnmount(() => window.removeEventListener('pointerdown', outside, true))
defineExpose({ addReferences, focus })
</script>

<template>
  <section
    ref="root"
    class="agent-composer"
    aria-label="撰写 AI 消息"
    @keydown.esc="escape"
  >
    <div
      v-if="techniqueIds.length"
      class="composer-selected-skills technique-chips"
      aria-label="已引用资料"
    >
      <span
        v-for="id in techniqueIds"
        :key="id"
        class="composer-skill"
      >
        <span>{{ libraryReferenceName(id) }}</span>
        <button
          type="button"
          :disabled="busy"
          :aria-label="'移除资料 ' + libraryReferenceName(id)"
          @click="emit('removeTechnique', id)"
        >
          <X :size="11" />
        </button>
      </span>
    </div>
    <div
      v-if="selectedSkills.length"
      class="composer-selected-skills"
      aria-label="已启用技能"
    >
      <span
        v-for="skill in selectedSkills"
        :key="skill.id"
        class="composer-skill"
        :title="skill.name"
      >
        <WandSparkles :size="12" /><span>{{ skill.name }}</span>
        <button
          type="button"
          :disabled="busy"
          :aria-label="'移除技能 ' + skill.name"
          @click="removeSkill(skill.id)"
        >
          <X :size="11" />
        </button>
      </span>
    </div>
    <div
      ref="editor"
      class="composer-editor"
      :class="{ 'is-empty': !draft.length }"
      :contenteditable="!busy"
      role="textbox"
      tabindex="0"
      aria-multiline="true"
      :aria-readonly="busy"
      aria-label="给画布 AI 的消息"
      data-placeholder="输入需求，按 @ 引用画布元素，按 / 选择技能"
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
    <p
      v-if="notice"
      class="composer-notice"
      role="status"
    >
      {{ notice }}
    </p>
    <div class="composer-controls">
      <button
        type="button"
        class="icon-button"
        aria-label="引用画布元素"
        title="引用画布元素"
        :disabled="busy"
        :aria-expanded="palette === 'reference'"
        @pointerdown.prevent
        @click="togglePalette('reference')"
      >
        <AtSign :size="17" />
      </button>
      <button
        type="button"
        class="icon-button"
        aria-label="技能"
        title="技能"
        :disabled="busy"
        :aria-expanded="palette === 'skill'"
        :aria-pressed="!!skillIds.length"
        @pointerdown.prevent
        @click="togglePalette('skill')"
      >
        <WandSparkles :size="17" />
      </button>
      <button
        type="button"
        class="icon-button"
        aria-label="AI 设置"
        title="AI 设置"
        :aria-expanded="settingsOpen"
        @click="openSettings"
      >
        <Settings2 :size="16" />
      </button>
      <button
        type="button"
        class="composer-model"
        :title="'切换对话模型 · ' + model"
        :aria-expanded="settingsOpen"
        @click="openSettings"
      >
        {{ model || '选择模型' }}
      </button>
      <button
        type="button"
        :disabled="busy"
        :aria-pressed="readOnly"
        title="切换只读问答与协助编辑"
        @click="readOnly = !readOnly"
      >
        {{ readOnly ? '只读问答' : '协助编辑' }}
      </button>
      <button
        v-if="busy"
        type="button"
        class="composer-send"
        aria-label="停止 AI 对话"
        title="停止 AI 对话"
        @click="emit('stop')"
      >
        <Square :size="13" />
      </button>
      <button
        v-else
        type="button"
        class="composer-send"
        aria-label="发送给画布 AI"
        title="发送给画布 AI"
        :disabled="disabled || !hasDraft || !model.trim()"
        @click="send"
      >
        <ArrowUp :size="18" />
      </button>
    </div>

    <div
      v-if="palette === 'reference'"
      class="composer-references"
      aria-label="引用画布元素"
    >
      <label class="composer-search">
        <Search :size="15" />
        <input
          v-if="!trigger"
          ref="search"
          v-model="query"
          type="search"
          placeholder="搜索画布元素"
          aria-label="搜索画布元素"
          @keydown="referenceKeys"
        />
        <span v-else>{{ trigger.query || '引用画布元素' }}</span>
      </label>
      <div
        ref="referenceList"
        class="composer-reference-list"
      >
        <button
          v-for="(item, optionIndex) in options"
          :key="item.id"
          type="button"
          :class="{ 'picker-current': index === optionIndex }"
          :disabled="referencedIds.size >= referenceLimit && !referencedIds.has(item.id)"
          @pointerdown.prevent
          @click="chooseReference(item.id)"
        >
          <img
            v-if="item.thumbnailUrl"
            :src="item.thumbnailUrl"
            alt=""
            loading="lazy"
          />
          <component
            :is="icons[item.kind]"
            v-else
            :size="17"
          />
          <span>{{ item.name }}</span
          ><small>{{ labels[item.kind] }}</small>
          <Check
            v-if="referencedIds.has(item.id)"
            :size="14"
          />
        </button>
      </div>
      <p
        v-if="!options.length"
        class="composer-notice"
      >
        {{ elements.length ? '没有匹配的元素' : '暂无画布元素' }}
      </p>
    </div>
    <AgentSkillPicker
      ref="skillPicker"
      :open="palette === 'skill'"
      :inline="trigger?.kind === 'skill'"
      :query="trigger?.query ?? ''"
      :skills="skills"
      :selected-ids="skillIds"
      @catalog="emit('catalog', $event)"
      @choose="chooseSkill"
      @imported="chooseSkill($event, false)"
      @close="closePalette"
      @focus-composer="focus()"
    />
  </section>
</template>

<style scoped lang="less">
.agent-composer {
  position: relative;
  display: grid;
  flex: none;
  gap: 6px;
  margin: 0 12px 12px;
  padding: 9px;
  background: #242229;
  border: 1px solid var(--workspace-line, var(--line));
  border-radius: 12px;
}

.composer-editor {
  min-height: 58px;
  max-height: min(24vh, 180px);
  padding: 4px 3px;
  overflow: auto;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
  caret-color: var(--text);
}

.composer-editor.is-empty::before {
  color: var(--text-muted);
  content: attr(data-placeholder);
  pointer-events: none;
}

.composer-selected-skills,
.composer-controls {
  display: flex;
  align-items: center;
  gap: 4px;
}

.technique-chips {
  flex-wrap: wrap;
}

.composer-selected-skills {
  min-width: 0;
}

.composer-skill {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 4px;
  padding: 1px 4px 1px 6px;
  color: var(--accent);
  background: #382d38;
  border-radius: 5px;
  font-size: 11px;
}

.composer-skill span,
.composer-model,
.composer-reference-list button span {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.composer-skill button {
  width: 16px;
  min-height: 16px;
  flex: none;
  padding: 0;
  color: inherit;
  background: transparent;
  border: 0;
}

.composer-controls > .icon-button {
  width: 28px;
  min-height: 28px;
  flex: none;
}

.composer-controls > button[aria-expanded='true'],
.composer-controls > button[aria-pressed='true'] {
  color: var(--accent);
  background: var(--surface-raised);
}

.composer-model {
  display: block;
  min-height: 26px;
  margin-left: auto;
  padding: 2px 7px;
  color: var(--text-muted);
  background: transparent;
  border: 0;
  font-size: 11px;
}

.composer-model:hover {
  background: var(--surface-raised);
}

.composer-send {
  width: 32px;
  height: 32px;
  flex: none;
  padding: 0;
  color: #252029;
  background: #f6e9f1;
  border: 0;
  border-radius: 50%;
}

.composer-send:disabled {
  color: var(--text-muted);
  background: var(--surface-raised);
}

.composer-send:hover:enabled {
  background: #fff;
}

.composer-notice {
  margin: 0;
  color: var(--text-muted);
  font-size: 11px;
}

.composer-references {
  position: absolute;
  z-index: 3;
  right: 0;
  bottom: calc(100% + 8px);
  left: 0;
  padding: 6px;
  background: var(--surface);
  border: 1px solid var(--workspace-line, var(--line));
  border-radius: 12px;
  box-shadow: 0 8px 24px #0006;
}

.composer-search {
  display: flex;
  min-height: 32px;
  flex-direction: row;
  align-items: center;
  gap: 8px;
  margin: 2px 2px 6px;
  padding: 0 8px;
  color: var(--text-muted);
  background: var(--surface-raised);
  border-radius: 7px;
}

.composer-search input {
  width: 100%;
  padding-inline: 0;
  background: transparent;
  border: 0;
}

.composer-reference-list {
  display: grid;
  max-height: min(240px, 33vh);
  overflow: auto;
}

.composer-reference-list button {
  min-width: 0;
  justify-content: flex-start;
  background: transparent;
  border: 0;
}

.composer-reference-list button:hover,
.composer-reference-list button.picker-current {
  background: var(--surface-raised);
}

.composer-reference-list button span {
  flex: 1;
  text-align: left;
}

.composer-reference-list button img {
  width: 22px;
  height: 22px;
  object-fit: cover;
  border-radius: 4px;
}

.composer-reference-list small {
  color: var(--text-muted);
}
</style>
