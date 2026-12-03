<script setup lang="ts">
import { provide, computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
import { AtSign, Check, ChevronDown, Plus, Sparkles, Undo2, WandSparkles, X } from 'lucide-vue-next'
import { elementKinds, elementLabels } from '../board/use-composer-field'
import { findCanvasBoard, outputAsset } from '../../../shared/board'
import type { WorkspaceAgentReference } from '../../../shared/workspace-agent'
import { builtinWorkspaceSkills, type WorkspaceSkill } from '../../../shared/workspace-skills'
import { openMenu, type MenuItem } from '../context-menu'
import { chatModel as model } from '../board/workspace-chat-model'
import {
  confirmation,
  run,
  aiSettingsTab,
  aiSettingsOpen,
  assetUrl,
  execute,
  state,
} from '../editor'
import { contextIds, serializeSegments } from '../board/agent-segments'
import {
  stylePreset,
  libraryReferenceName,
  techniqueDragType,
  techniqueReferenceLimit,
} from '../../../shared/technique-reference'
import {
  boardChat,
  createConversation,
  type ChatLine,
  type Conversation,
} from '../board/board-chat'
import AgentComposer from './AgentComposer.vue'
import AgentMarkdown from './AgentMarkdown.vue'

const props = defineProps<{
  boardId?: string
  selectedId?: string
  selectedIds?: string[]
  open: boolean
}>()
const emit = defineEmits<{ close: []; focus: [itemId: string] }>()

const { conversations, activeId, readOnly } = boardChat(
  state.value?.project.id,
  props.boardId,
  state.value?.project.boards?.map((board) => board.id) ?? [],
)
const conversation = computed(() =>
  conversations.value.find((entry) => entry.id === activeId.value)!,
)
const pending = ref<{ id: string; conversationId: string; line: ChatLine }>()
const historyOpen = ref(false)
const skills = ref<WorkspaceSkill[]>([...builtinWorkspaceSkills])
const heading = ref<HTMLElement>()
const historyButton = ref<HTMLButtonElement>()
const historyList = ref<HTMLElement>()
const transcript = ref<HTMLElement>()
const composer = ref<InstanceType<typeof AgentComposer>>()
const historyId = 'agent-history-' + useId()

const canvas = computed(() => {
  const project = state.value?.project
  return project ? findCanvasBoard(project, props.boardId) : undefined
})
const elements = computed<WorkspaceAgentReference[]>(() => {
  const project = state.value?.project
  return (canvas.value?.items ?? []).map((item) => {
    let sourceName: string | undefined
    if (item.kind === 'image') {
      sourceName = project?.assets.find((asset) => asset.id === item.assetId)?.name
    } else if (item.kind === 'page') {
      sourceName = project?.pages.find((page) => page.id === item.pageId)?.name
    }
    const assetId = outputAsset(item)
    return {
      type: 'ref',
      id: item.id,
      kind: item.kind,
      name: item.title || sourceName || elementLabels[item.kind],
      thumbnailUrl: assetId ? assetUrl(assetId) : undefined,
    }
  })
})
const byId = computed(() => new Map(elements.value.map((item) => [item.id, item])))
const isPendingHere = computed(() => pending.value?.conversationId === activeId.value)
const turns = computed(() => {
  const lines = conversation.value.lines
  const current = pending.value
  return (current && isPendingHere.value ? [...lines, current.line] : lines).map((line) => ({
    ...line,
    target: line.focusId ? byId.value.get(line.focusId) : undefined,
  }))
})

watch(
  [activeId, () => props.open],
  () => {
    const element = transcript.value
    if (props.open && element) {
      element.scrollTop = conversation.value.follow
        ? element.scrollHeight
        : conversation.value.scrollTop
    }
  },
  { flush: 'post' },
)
watch([() => conversation.value.lines.length, isPendingHere], followBottom, { flush: 'post' })
function conversationTitle(entry: Conversation): string {
  const first =
    entry.lines.find((line) => line.role === 'user') ??
    (pending.value?.conversationId === entry.id ? pending.value.line : undefined)
  if (!first) {
    return '新对话'
  }
  const text = first.segments ? serializeSegments(first.segments, false) : first.text
  const summary = text.replace(/\s+/g, ' ').trim()
  return summary.length > 40 ? `${summary.slice(0, 40)}…` : summary
}

function switchConversation(id: string): void {
  historyOpen.value = false
  if (activeId.value !== id) {
    stop()
    activeId.value = id
  }
  historyButton.value?.focus({ preventScroll: true })
}

function newConversation(): void {
  stop()
  historyOpen.value = false
  const entry = createConversation()
  conversations.value.unshift(entry)
  activeId.value = entry.id
  void nextTick(() => composer.value?.focus())
}

async function toggleHistory(): Promise<void> {
  historyOpen.value = !historyOpen.value
  if (historyOpen.value) {
    await nextTick()
    historyList.value?.querySelector<HTMLButtonElement>('[aria-current="true"]')?.focus()
  }
}

function historyKeys(event: KeyboardEvent): void {
  if (event.key === 'Tab') {
    historyOpen.value = false
    return
  }
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
    return
  }
  const buttons = Array.from(historyList.value?.querySelectorAll('button') ?? [])
  const index = buttons.findIndex((button) => button === document.activeElement)
  let next = index + (event.key === 'ArrowUp' ? -1 : 1)
  if (event.key === 'Home') {
    next = 0
  } else if (event.key === 'End') {
    next = buttons.length - 1
  }
  event.preventDefault()
  const button = buttons[Math.max(0, Math.min(buttons.length - 1, next))]
  button?.focus()
}

function onOutsidePointer(event: PointerEvent): void {
  if (historyOpen.value && !heading.value?.contains(event.target as Node)) {
    historyOpen.value = false
  }
}

function stop(): void {
  const request = pending.value
  if (request) {
    // The draft and explicit references stay on the thread until the request succeeds.
    pending.value = undefined
    void window.chiyo.workspaceAgentCancel(request.id).catch(() => {})
  }
}

function stopAndFocus(): void {
  stop()
  void nextTick(() => composer.value?.focus())
}

function close(): void {
  historyOpen.value = false
  emit('close')
}

function escape(event: KeyboardEvent): void {
  if (event.isComposing || event.keyCode === 229) {
    return
  }
  event.stopPropagation()
  if (historyOpen.value) {
    historyOpen.value = false
    historyButton.value?.focus({ preventScroll: true })
  } else {
    close()
  }
}

const manageSkills = ref(0)
provide('workspace-manage-skills', manageSkills)
function chatMenu(event: MouseEvent, line?: ChatLine) {
  const selectedText = window.getSelection()?.toString()
  if (selectedText) {
    openMenu(event, [
      {
        label: '复制所选文字',
        run: () => run(() => navigator.clipboard.writeText(selectedText)),
      },
    ])
    return
  }
  const entries: MenuItem[] = [{ label: '新建对话', run: newConversation }]
  if (line?.role === 'assistant') {
    entries.unshift({
      label: '复制 Markdown 原文',
      run: () => run(() => navigator.clipboard.writeText(line.text)),
    })
  } else {
    entries.push(
      {
        label: '管理技能',
        dividerBefore: true,
        run: () => {
          manageSkills.value++
        },
      },
      {
        label: '模型与 API 设置',
        run: openSettings,
      },
    )
    if (conversation.value.lines.length) {
      entries.push({
        label: '清空当前对话',
        dividerBefore: true,
        danger: true,
        run: () => {
          const target = conversation.value
          confirmation.value = {
            title: '清空当前对话',
            message: '清空当前对话中的全部消息？',
            action: '清空消息',
            confirm: () => {
              if (conversation.value.id === target.id) {
                stop()
                target.lines = []
                target.error = ''
              }
            },
          }
        },
      })
    }
    entries.push({ label: '收起 AI 侧栏', run: close })
  }
  openMenu(event, entries)
}
function addReferences(ids: string[]): void {
  composer.value?.addReferences(ids)
}

let catalogRevision = 0
function updateCatalog(next: WorkspaceSkill[]): void {
  catalogRevision++
  skills.value = next
  const ids = new Set(next.map((skill) => skill.id))
  for (const entry of conversations.value) {
    entry.skillIds = entry.skillIds.filter((id) => ids.has(id))
  }
}

function onScroll(): void {
  const element = transcript.value
  if (props.open && element) {
    conversation.value.follow =
      element.scrollHeight - element.clientHeight - element.scrollTop <= 20
    conversation.value.scrollTop = element.scrollTop
  }
}

function followBottom(): void {
  const element = transcript.value
  if (props.open && element && conversation.value.follow) {
    element.scrollTop = element.scrollHeight
  }
}

function addTechnique(id: string) {
  const thread = conversation.value
  if (pending.value || !libraryReferenceName(id)) return
  if (!thread.techniqueIds.includes(id)) {
    if (thread.techniqueIds.length >= techniqueReferenceLimit) {
      thread.error = '每条消息最多引用 ' + techniqueReferenceLimit + ' 项资料'
      return
    }
    thread.techniqueIds.push(id)
  }
  thread.error = ''
  composer.value?.focus()
}
function dragOverTechnique(event: DragEvent) {
  if (event.dataTransfer?.types.includes(techniqueDragType)) {
    event.preventDefault()
    event.dataTransfer.dropEffect = pending.value ? 'none' : 'copy'
  }
}
function dropTechnique(event: DragEvent) {
  if (!event.dataTransfer?.types.includes(techniqueDragType)) return
  event.preventDefault()
  event.stopPropagation()
  addTechnique(event.dataTransfer.getData(techniqueDragType))
}

async function send(): Promise<void> {
  const project = state.value?.project
  const thread = conversation.value
  const segments = thread.draft
  let text = serializeSegments(segments).trim()
  if (!text && thread.techniqueIds.length) {
    text = thread.techniqueIds.includes(stylePreset.id)
      ? '请参考所附资料，为当前画布提供 V5 提示词。'
      : '请结合所附技法为当前画布提供分镜思路。'
  }
  if (!project || !text || pending.value || !model.value.trim()) {
    return
  }
  if (text.length > 8000) {
    thread.error = '消息含引用最多支持 8000 字符'
    return
  }
  const references = segments.filter((segment) => segment.type === 'ref')
  if (references.some(({ id }) => !byId.value.has(id))) {
    thread.error = '部分引用已不在当前画布，请移除后重试'
    return
  }
  const selectedSkills = thread.skillIds.flatMap((id) =>
    skills.value.filter((skill) => skill.id === id),
  )
  thread.follow = true
  thread.error = ''
  const line: ChatLine = {
    role: 'user',
    text,
    segments: segments.length ? segments : [{ type: 'text', text }],
    techniqueIds: [...thread.techniqueIds],
    skills: selectedSkills.map(({ name }) => name),
  }
  const request = { id: crypto.randomUUID(), conversationId: thread.id, line }
  pending.value = request
  void nextTick(() => {
    if (props.open && document.activeElement === document.body) {
      focusConversation()
    }
  })
  const context = contextIds(
    segments,
    (props.selectedIds ?? []).filter((id) => id !== props.selectedId && byId.value.has(id)),
  )
  try {
    const answer = await window.chiyo.workspaceAgentSend({
      requestId: request.id,
      projectId: project.id,
      revision: project.revision,
      boardId: props.boardId,
      selectedId:
        props.selectedId && byId.value.has(props.selectedId) ? props.selectedId : undefined,
      contextIds: context,
      model: model.value.trim(),
      mode: readOnly.value ? 'ask' : 'edit',
      skills: selectedSkills.map(({ name, prompt }) => ({ name, prompt })),
      messages: [
        ...thread.lines.slice(-10).map(({ role, text: messageText, techniqueIds }) => ({
          role,
          text: messageText,
          techniqueIds,
        })),
        { role: 'user', text, techniqueIds: line.techniqueIds },
      ],
    })
    if (pending.value?.id === request.id) {
      thread.lines.push(line, { role: 'assistant', ...answer })
      thread.draft = []
      thread.techniqueIds = []
    }
  } catch (error) {
    if (pending.value?.id === request.id) {
      thread.error =
        error instanceof Error
          ? error.message.replace(/^Error invoking remote method '[^']+': Error: /, '')
          : 'AI 对话失败，请重新发送'
    }
  } finally {
    if (pending.value?.id === request.id) {
      pending.value = undefined
    }
  }
}

onMounted(() => {
  window.addEventListener('pointerdown', onOutsidePointer, true)
  const revision = catalogRevision
  void window.chiyo
    .workspaceSkillsList?.()
    .then((catalog) => {
      if (revision === catalogRevision) {
        updateCatalog(catalog)
      }
    })
    .catch(() => {})
})
onBeforeUnmount(() => {
  catalogRevision++
  window.removeEventListener('pointerdown', onOutsidePointer, true)
  stop()
})
function focusConversation() {
  if (isPendingHere.value) {
    transcript.value?.focus({ preventScroll: true })
  } else {
    composer.value?.focus()
  }
}
const isRunning = computed(() => !!pending.value)
defineExpose({ addReferences, addTechnique, focusConversation, isRunning })
function openSettings() {
  historyOpen.value = false
  aiSettingsTab.value = 'ai'
  aiSettingsOpen.value = true
}
</script>

<template>
  <section
    class="canvas-agent"
    aria-label="画布 AI 对话"
    @dragover="dragOverTechnique"
    @drop.capture="dropTechnique"
    @keydown.esc="escape"
  >
    <header
      ref="heading"
      class="agent-heading"
    >
      <Sparkles
        :size="16"
        class="agent-heading-icon"
        aria-hidden="true"
      />
      <button
        ref="historyButton"
        type="button"
        class="agent-history-trigger"
        aria-label="切换 AI 对话"
        :aria-expanded="historyOpen"
        :aria-controls="historyOpen ? historyId : undefined"
        :title="conversationTitle(conversation)"
        @click="toggleHistory"
      >
        <span>{{ conversationTitle(conversation) }}</span>
        <ChevronDown :size="13" />
      </button>
      <button
        type="button"
        class="icon-button"
        aria-label="新建对话"
        title="新建对话"
        @click="newConversation"
      >
        <Plus :size="16" />
      </button>
      <button
        type="button"
        class="icon-button"
        aria-label="关闭 AI 对话"
        title="关闭 AI 对话"
        @click="close"
      >
        <X :size="15" />
      </button>
      <Transition name="agent-popover">
        <div
          v-if="historyOpen"
          :id="historyId"
          ref="historyList"
          class="agent-history-list"
          role="group"
          aria-label="对话历史"
          @contextmenu.stop="chatMenu($event)"
          @keydown="historyKeys"
        >
          <button
            v-for="entry in conversations"
            :key="entry.id"
            type="button"
            class="agent-history-row"
            tabindex="-1"
            :aria-current="entry.id === activeId ? 'true' : undefined"
            :title="conversationTitle(entry)"
            @click="switchConversation(entry.id)"
          >
            <span>{{ conversationTitle(entry) }}</span>
            <Check
              v-if="entry.id === activeId"
              :size="13"
            />
          </button>
        </div>
      </Transition>
    </header>

    <div
      ref="transcript"
      class="agent-transcript"
      :class="{ 'is-empty': !turns.length && !conversation.error }"
      role="log"
      tabindex="-1"
      aria-label="对话消息"
      @contextmenu.stop="chatMenu($event)"
      @scroll="onScroll"
    >
      <p
        v-if="!turns.length"
        class="agent-empty"
      >
        暂无消息
      </p>
      <article
        v-for="(line, index) in turns"
        :key="`${activeId}-${index}`"
        class="agent-turn"
        :class="{ 'is-user': line.role === 'user' }"
        @contextmenu.stop="chatMenu($event, line)"
      >
        <template v-if="line.role === 'user'">
          <div
            v-if="line.techniqueIds?.length"
            class="agent-sent-skills"
            aria-label="已引用资料"
          >
            <span
              v-for="id in line.techniqueIds"
              :key="id"
              >{{ libraryReferenceName(id) }}</span
            >
          </div>
          <div
            v-if="line.skills?.length"
            class="agent-sent-skills"
          >
            <WandSparkles :size="12" />
            <span
              v-for="skill in line.skills"
              :key="skill"
              >/{{ skill }}</span
            >
          </div>
          <p class="agent-user-text">
            <template
              v-for="(segment, segmentIndex) in line.segments ?? [
                { type: 'text', text: line.text },
              ]"
              :key="segmentIndex"
              ><template v-if="segment.type === 'text'">{{ segment.text }}</template
              ><span
                v-else
                class="agent-inline-chip"
                :title="segment.name"
                ><img
                  v-if="segment.thumbnailUrl"
                  :src="segment.thumbnailUrl"
                  alt=""
                /><component
                  :is="elementKinds[segment.kind]"
                  v-else
                  :size="13"
                /><span class="agent-inline-name">{{ segment.name }}</span></span
              ></template
            >
          </p>
        </template>
        <template v-else>
          <AgentMarkdown :content="line.text" />
          <div
            v-if="line.target || line.applied"
            class="agent-result"
          >
            <div
              v-if="line.target"
              class="agent-result-row"
            >
              <button
                type="button"
                class="agent-result-target"
                :title="`定位到 ${line.target.name}`"
                @click="emit('focus', line.target.id)"
              >
                <img
                  v-if="line.target.thumbnailUrl"
                  :src="line.target.thumbnailUrl"
                  class="agent-thumbnail"
                  alt=""
                  loading="lazy"
                />
                <component
                  :is="elementKinds[line.target.kind]"
                  v-else
                  class="agent-element-icon"
                  :size="15"
                />
                <span
                  >{{ line.target.name
                  }}<small>{{ elementLabels[line.target.kind] }} · 定位到画布</small></span
                >
              </button>
              <button
                type="button"
                class="icon-button agent-result-quote"
                aria-label="引用并追问"
                title="@ 引用并追问"
                :disabled="isPendingHere"
                @click="addReferences([line.target.id])"
              >
                <AtSign :size="15" />
              </button>
            </div>
            <div
              v-if="line.applied"
              class="agent-result-status"
            >
              <span>已应用 {{ line.applied }} 项修改</span>
              <button
                v-if="state?.canUndo && !state?.busy"
                type="button"
                title="撤销上一次画布修改"
                @click="execute({ type: 'history.undo' })"
              >
                <Undo2 :size="13" />撤销
              </button>
            </div>
          </div>
        </template>
      </article>
      <div
        v-if="isPendingHere"
        class="agent-working"
        role="status"
      >
        <span
          class="agent-working-dots"
          aria-hidden="true"
          ><i /><i /><i
        /></span>
        正在生成回复…
      </div>
      <p
        v-if="conversation.error"
        class="agent-error"
        role="alert"
      >
        {{ conversation.error }}
      </p>
    </div>

    <AgentComposer
      :key="activeId"
      ref="composer"
      v-model:read-only="readOnly"
      :draft="conversation.draft"
      :technique-ids="conversation.techniqueIds"
      :elements="elements"
      :skills="skills"
      :skill-ids="conversation.skillIds"
      :model="model"
      :busy="isPendingHere"
      :disabled="!state?.project"
      :settings-open="aiSettingsOpen && aiSettingsTab === 'ai'"
      @remove-technique="
        conversation.techniqueIds = conversation.techniqueIds.filter((id) => id !== $event)
      "
      @draft="conversation.draft = $event"
      @skills="conversation.skillIds = $event"
      @catalog="updateCatalog"
      @settings="openSettings"
      @send="send"
      @stop="stopAndFocus"
    />
  </section>
</template>

<style scoped lang="less">
.canvas-agent {
  display: flex;
  width: 100%;
  min-width: 0;
  height: 100%;
  min-height: 0;
  flex-direction: column;
  background: var(--surface);
}

.agent-heading {
  position: relative;
  z-index: 3;
  display: flex;
  height: 40px;
  flex: none;
  align-items: center;
  gap: 8px;
  padding: 6px 9px 6px 13px;
  border-bottom: 1px solid var(--line);
}

.agent-heading-icon {
  flex: none;
  color: var(--accent);
}

.agent-history-trigger {
  justify-content: space-between;
  flex: 1;
  min-width: 0;
  padding-inline: 5px;
  background: transparent;
  border-color: transparent;
  font-weight: 600;
}

.agent-history-trigger span,
.agent-history-list span {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.agent-history-trigger svg,
.agent-history-list svg {
  flex: none;
  color: var(--accent);
}

.agent-history-list {
  position: absolute;
  top: calc(100% + 4px);
  right: 9px;
  left: 9px;
  display: grid;
  gap: 2px;
  max-height: min(240px, 36vh);
  padding: 5px;
  overflow: auto;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 7px;
  box-shadow: 0 6px 20px #0006;
}

.agent-history-row {
  justify-content: space-between;
  min-width: 0;
  background: transparent;
  border-color: transparent;
  text-align: left;
}

.agent-history-row[aria-current='true'],
.agent-history-row:hover,
.agent-history-row:focus {
  background: var(--surface-raised);
}

.agent-transcript {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  min-height: 0;
  flex: 1;
  align-content: start;
  gap: 10px;
  padding: 12px 13px;
  overflow: auto;
  overscroll-behavior: contain;
  overflow-anchor: none;

  &.is-empty {
    align-content: center;
    justify-items: center;
  }
}

.agent-user-text,
.agent-error {
  margin: 0;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}

.agent-turn {
  width: min(100%, 68ch);
  min-width: 0;
  line-height: 1.65;
}

.agent-empty {
  padding: 10px 14px;
  color: var(--text-muted);
  text-align: center;
}

.agent-turn.is-user {
  width: fit-content;
  max-width: 92%;
  justify-self: end;
  padding: 8px 12px;
  border-radius: 14px 14px 5px;
  background: color-mix(in srgb, var(--accent) 15%, var(--surface-raised));
}

.agent-sent-skills {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 2px 7px;
  margin-bottom: 4px;
  color: var(--accent);
  font-size: 11px;
}

.agent-sent-skills span {
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.agent-result {
  display: grid;
  gap: 5px;
  margin-top: 6px;
}

.agent-result-row,
.agent-result-status {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 5px;
  padding: 4px;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 6px;
}

.agent-result-target {
  flex: 1;
  min-width: 0;
  justify-content: flex-start;
  padding: 3px 5px;
  border: 0;
  background: transparent;
  text-align: left;
}

.agent-result-target span {
  display: grid;
  min-width: 0;
  overflow-wrap: anywhere;
}

.agent-result-target small,
.agent-result-status {
  color: var(--text-muted);
  font-size: 11px;
}

.agent-result-quote {
  flex: none;
  color: var(--accent);
}

.agent-result-status {
  justify-content: space-between;
  padding-inline-start: 8px;
}

.agent-result-status button {
  min-height: 24px;
  padding: 3px 6px;
}

.agent-working,
.agent-working-dots {
  display: flex;
  align-items: center;
  gap: 8px;
}

.agent-working {
  color: var(--text-muted);
}

.agent-working-dots {
  gap: 4px;
  padding-inline-start: 2px;
}

.agent-working-dots i {
  width: 4px;
  height: 4px;
  background: var(--accent);
  border-radius: 50%;
  animation: agent-pulse var(--motion-pulse) var(--ease-standard) infinite both;
}

.agent-working-dots i:nth-child(2) {
  animation-delay: var(--motion-fast);
}

.agent-working-dots i:nth-child(3) {
  animation-delay: calc(2 * var(--motion-fast));
}

@keyframes agent-pulse {
  0%,
  100% {
    opacity: 0.35;
  }

  45% {
    opacity: 1;
    transform: translateY(-2px);
  }
}

.agent-error {
  color: #f6a4ac;
}

.agent-thumbnail,
.agent-element-icon {
  width: 24px;
  height: 24px;
  flex: none;
  object-fit: cover;
  border-radius: 4px;
}

.agent-element-icon {
  padding: 4px;
  color: var(--text-muted);
  background: var(--surface-raised);
}

.agent-popover-enter-active,
.agent-popover-leave-active {
  transition:
    opacity var(--motion-fast) var(--ease-out),
    transform var(--motion-panel) var(--ease-out);
}

.agent-popover-enter-from,
.agent-popover-leave-to {
  opacity: 0;
  transform: translateY(4px);
}

.agent-popover-leave-active {
  pointer-events: none;
}

@media (prefers-reduced-motion: reduce) {
  .agent-popover-enter-active,
  .agent-popover-leave-active {
    transition: none;
  }

  .agent-working-dots i {
    animation: none;
  }
}
</style>
