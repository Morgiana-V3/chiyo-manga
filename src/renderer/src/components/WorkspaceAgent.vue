<script setup lang="ts">
import { provide, computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
import {
  ArrowUp,
  AtSign,
  Check,
  ChevronRight,
  Pencil,
  MessageSquarePlus,
  Sparkles,
  PanelRightClose,
  Trash2,
  Undo2,
} from 'lucide-vue-next'
import { chipIcon, elementKinds, elementLabels } from '../board/use-composer-field'
import { findCanvasBoard, outputAsset } from '../../../shared/board'
import type {
  WorkspaceAgentReference,
  WorkspaceAgentSegment,
} from '../../../shared/workspace-agent'
import { builtinWorkspaceSkills, type WorkspaceSkill } from '../../../shared/workspace-skills'
import { openMenu, type MenuItem } from '../context-menu'
import { chatModel, conversationModel } from '../board/workspace-chat-model'
import {
  confirmation,
  run,
  aiSettingsTab,
  aiSettingsOpen,
  assetUrl,
  execute,
  state,
} from '../editor'
import { chipIds, contextIds, segmentRequest, serializeSegments } from '../board/agent-segments'
import { libraryReferenceName, techniqueDragType } from '../../../shared/technique-reference'
import type { boardChat, ChatLine, Conversation } from '../board/board-chat'
import AgentComposer from './AgentComposer.vue'
import AgentMarkdown from './AgentMarkdown.vue'
import AgentStarters from './AgentStarters.vue'
import { useReplyPlayback } from '../board/reply-playback'

const props = defineProps<{
  chat: ReturnType<typeof boardChat>
  boardId?: string
  selectedId?: string
  selectedIds?: string[]
  open: boolean
}>()
const emit = defineEmits<{ close: []; focus: [itemId: string] }>()

const { conversations, activeId, conversation, newThread } = props.chat
const model = computed(() => conversationModel(conversation.value.modelChoice))
const pending = ref<{
  id: string
  conversationId: string
  line: ChatLine
  draft: WorkspaceAgentSegment[]
}>()
const playback = useReplyPlayback()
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
function messageSegments(line: ChatLine): WorkspaceAgentSegment[] {
  const parts = line.segments ?? [{ type: 'text' as const, text: line.text }]
  if (parts.some((part) => part.type === 'technique' || part.type === 'skill')) return parts
  const techniques = (line.techniqueIds ?? []).flatMap((id) => {
    const name = libraryReferenceName(id)
    return name ? [{ type: 'technique' as const, id, name }] : []
  })
  const enabled = skills.value.filter(
    (skill) =>
      line.skillIds?.includes(skill.id) || (!line.skillIds && line.skills?.includes(skill.name)),
  )
  return [
    ...techniques,
    ...enabled.map(({ id, name }) => ({ type: 'skill' as const, id, name })),
    ...parts,
  ]
}

const turns = computed(() => {
  const lines = conversation.value.lines
  const current = pending.value
  const visible = current && isPendingHere.value ? [...lines, current.line] : lines
  if (current && isPendingHere.value && playback.text.value) {
    visible.push({ role: 'assistant', text: playback.text.value })
  }
  return visible.map((line, index) => ({
    ...line,
    segments: line.role === 'user' ? messageSegments(line) : line.segments,
    streaming: index === playback.index.value,
    text: index === playback.index.value ? playback.text.value : line.text,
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
watch([() => conversation.value.lines.length, isPendingHere, playback.text], followBottom, {
  flush: 'post',
})
watch(
  () => props.open,
  (open) => {
    if (!open) composer.value?.closePalette()
  },
)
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
  const entry = newThread()
  conversations.value.unshift(entry)
  activeId.value = entry.id
  void nextTick(() => composer.value?.focus())
}

function deleteConversation(entry: Conversation): void {
  if (pending.value?.conversationId === entry.id) return
  historyOpen.value = false
  confirmation.value = {
    title: '删除对话',
    message: '删除「' + conversationTitle(entry) + '」及其中的消息？',
    action: '删除对话',
    confirm: () => {
      if (pending.value?.conversationId === entry.id) return
      const remaining = conversations.value.filter((thread) => thread.id !== entry.id)
      if (!remaining.length) remaining.push(newThread())
      conversations.value = remaining
      if (activeId.value === entry.id) {
        playback.stop()
        activeId.value = remaining[0].id
      }
    },
  }
}

async function toggleHistory(): Promise<void> {
  historyOpen.value = !historyOpen.value
  if (historyOpen.value) {
    await nextTick()
    historyList.value?.querySelector<HTMLButtonElement>('[aria-current="true"]')?.focus()
  }
}

function leaveHistory(event: FocusEvent): void {
  if (event.relatedTarget instanceof Node && !heading.value?.contains(event.relatedTarget)) {
    historyOpen.value = false
  }
}

function historyKeys(event: KeyboardEvent): void {
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
    return
  }
  const buttons = Array.from(
    historyList.value?.querySelectorAll<HTMLButtonElement>('.ai-history-row') ?? [],
  )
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

function hasNextDraft(thread: Conversation) {
  return thread.draft.some((segment) => segment.type !== 'skill')
}

function interruptReply(status: NonNullable<ChatLine['interrupted']>) {
  const request = pending.value
  const thread = conversations.value.find((entry) => entry.id === request?.conversationId)
  if (thread && request) {
    const currentSkills = chipIds(thread.draft, 'skill')
    const sentSkills = request.line.skillIds ?? []
    const hasDraft =
      hasNextDraft(thread) ||
      currentSkills.length !== sentSkills.length ||
      currentSkills.some((id) => !sentSkills.includes(id))
    const partial = playback.text.value
    if (hasDraft || partial) {
      thread.lines.push({ ...request.line, interrupted: status })
      if (partial) thread.lines.push({ role: 'assistant', text: partial, interrupted: status })
    }
    if (!hasDraft) {
      thread.draft = reconcileDraftSkills(request.draft)
    }
  }
  pending.value = undefined
  playback.stop()
}

function stop(): void {
  const request = pending.value
  interruptReply('已停止')
  if (request) void window.chiyo.workspaceAgentCancel(request.id).catch(() => {})
}

function restoreQuestion(line: ChatLine) {
  const thread = conversation.value
  if (hasNextDraft(thread)) return
  thread.draft = reconcileDraftSkills(messageSegments(line))
  thread.error = ''
  void nextTick(() => composer.value?.focus())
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
    const entries: MenuItem[] = [
      {
        label: '复制所选文字',
        run: () => run(() => navigator.clipboard.writeText(selectedText)),
      },
    ]
    if (line?.role === 'assistant' && selectedText.trim()) {
      entries.push({
        label: '引用选中内容追问',
        run: () => composer.value?.quoteSelection(selectedText),
      })
    }
    openMenu(event, entries)
    return
  }
  const entries: MenuItem[] = [{ label: '新建对话', run: newConversation }]
  if (line?.role === 'assistant') {
    entries.unshift({
      label: '复制 Markdown 原文',
      run: () => run(() => navigator.clipboard.writeText(line.text)),
    })
  } else {
    if (line?.role === 'user') {
      entries.unshift({
        label: '放回草稿修改',
        disabled: hasNextDraft(conversation.value),
        run: () => restoreQuestion(line),
      })
    }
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
function reconcileDraftSkills(draft: WorkspaceAgentSegment[]): WorkspaceAgentSegment[] {
  const catalog = skills.value
  const changed = draft.some(
    (part) =>
      part.type === 'skill' && catalog.find((skill) => skill.id === part.id)?.name !== part.name,
  )
  if (!changed) return draft
  return draft.flatMap((part): WorkspaceAgentSegment[] => {
    if (part.type !== 'skill') return [part]
    const skill = catalog.find((entry) => entry.id === part.id)
    return skill ? [{ ...part, name: skill.name }] : []
  })
}

function updateCatalog(next: WorkspaceSkill[]): void {
  catalogRevision++
  skills.value = next
  for (const entry of conversations.value) entry.draft = reconcileDraftSkills(entry.draft)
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

function jumpToLatest() {
  conversation.value.follow = true
  followBottom()
  transcript.value?.focus({ preventScroll: true })
}

function chooseStarter(id: string, prompt: string) {
  const thread = conversation.value
  if (pending.value || !addTechnique(id)) return
  if (!thread.draft.some((segment) => segment.type === 'text' && segment.text.includes(prompt))) {
    const text = thread.draft.length ? '\n' + prompt : prompt
    thread.draft = [...thread.draft, { type: 'text', text }]
  }
  void nextTick(() => composer.value?.focus())
}

function addTechnique(id: string) {
  return composer.value?.addTechnique(id) ?? false
}
function dragOverTechnique(event: DragEvent) {
  if (event.dataTransfer?.types.includes(techniqueDragType)) {
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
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
  const text = segmentRequest(segments)
  const techniqueIds = chipIds(segments, 'technique')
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
  const selectedSkills = chipIds(segments, 'skill').flatMap((id) =>
    skills.value.filter((skill) => skill.id === id),
  )
  thread.follow = true
  thread.error = ''
  const line: ChatLine = {
    role: 'user',
    text,
    segments: segments.length ? segments : [{ type: 'text', text }],
    techniqueIds,
    skills: selectedSkills.map(({ name }) => name),
    skillIds: selectedSkills.map(({ id }) => id),
  }
  const request = { id: crypto.randomUUID(), conversationId: thread.id, line, draft: segments }
  const replyIndex = thread.lines.length + 1
  playback.begin(replyIndex)
  pending.value = request
  thread.draft = segments.filter((segment) => segment.type === 'skill')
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
    const answer = await window.chiyo.workspaceAgentSend(
      {
        requestId: request.id,
        projectId: project.id,
        revision: project.revision,
        boardId: props.boardId,
        selectedId:
          props.selectedId && byId.value.has(props.selectedId) ? props.selectedId : undefined,
        contextIds: context,
        model: chatModel(model.value)?.name ?? model.value,
        profileId: chatModel(model.value)?.profileId,
        mode: 'edit',
        skills: selectedSkills.map(({ name, prompt }) => ({ name, prompt })),
        messages: [
          ...thread.lines
            .filter((line) => !line.interrupted)
            .slice(-10)
            .map(({ role, text: messageText, techniqueIds }) => ({
              role,
              text: messageText,
              techniqueIds: techniqueIds ? [...techniqueIds] : undefined,
            })),
          { role: 'user', text, techniqueIds: line.techniqueIds },
        ],
      },
      (delta) => {
        if (pending.value?.id !== request.id) return
        if (delta === null) playback.begin(replyIndex)
        else playback.append(delta)
      },
    )
    if (pending.value?.id === request.id) {
      thread.lines.push(line, { role: 'assistant', ...answer })
      playback.finish(answer.text)
    }
  } catch (error) {
    if (pending.value?.id === request.id) {
      interruptReply('回复中断')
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
  composer.value?.focus()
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
      class="ai-header"
      @focusout="leaveHistory"
    >
      <Sparkles
        class="ai-header-mark"
        :size="18"
      />
      <div class="ai-history-anchor">
        <button
          ref="historyButton"
          type="button"
          class="ai-thread-trigger"
          aria-label="切换 AI 对话"
          :aria-expanded="historyOpen"
          :aria-controls="historyOpen ? historyId : undefined"
          :title="conversationTitle(conversation)"
          @click="toggleHistory"
        >
          <span class="truncate">{{
            turns.length ? conversationTitle(conversation) : '画布 AI'
          }}</span>
          <ChevronRight
            class="ai-thread-chevron"
            :size="13"
          />
        </button>
        <div
          v-if="historyOpen"
          :id="historyId"
          ref="historyList"
          class="ai-popover ai-history"
          role="group"
          aria-label="对话历史"
          @contextmenu.stop="chatMenu($event)"
          @keydown="historyKeys"
        >
          <div
            v-for="entry in conversations"
            :key="entry.id"
            class="ai-history-entry"
          >
            <button
              type="button"
              class="ai-history-row"
              :aria-current="entry.id === activeId ? 'true' : undefined"
              :title="conversationTitle(entry)"
              @click="switchConversation(entry.id)"
            >
              <span class="truncate">{{ conversationTitle(entry) }}</span>
              <small>{{ entry.lines.length }} 条消息</small>
              <Check
                v-if="entry.id === activeId"
                :size="12"
              />
            </button>
            <button
              type="button"
              class="ai-icon-btn ai-history-delete"
              :aria-label="'删除对话 ' + conversationTitle(entry)"
              title="删除对话"
              :disabled="pending?.conversationId === entry.id"
              @click="deleteConversation(entry)"
            >
              <Trash2 :size="13" />
            </button>
          </div>
        </div>
      </div>
      <button
        type="button"
        class="ai-icon-btn"
        aria-label="新建对话"
        title="新建对话"
        @click="newConversation"
      >
        <MessageSquarePlus :size="16" />
      </button>
      <button
        type="button"
        class="ai-icon-btn"
        aria-label="收起画布 AI"
        data-tooltip="收起画布 AI"
        data-shortcut="Esc"
        @click="close"
      >
        <PanelRightClose :size="16" />
      </button>
    </header>
    <div class="ai-transcript">
      <div
        ref="transcript"
        class="ai-messages"
        role="log"
        tabindex="-1"
        aria-label="对话消息"
        @contextmenu.stop="chatMenu($event)"
        @scroll="onScroll"
      >
        <div class="ai-message-flow">
          <AgentStarters
            v-if="!turns.length"
            :starters="conversation.starters"
            @shuffle="chat.shuffleStarters()"
            @choose="chooseStarter"
          />

          <article
            v-for="(line, index) in turns"
            :key="`${activeId}-${index}`"
            class="agent-turn"
            :class="{ 'chat-user': line.role === 'user' }"
            @contextmenu.stop="chatMenu($event, line)"
          >
            <template v-if="line.role === 'user'">
              <p class="ai-message-content">
                <template
                  v-for="(segment, segmentIndex) in line.segments ?? [
                    { type: 'text', text: line.text },
                  ]"
                  :key="segmentIndex"
                  ><template v-if="segment.type === 'text'">{{ segment.text }}</template
                  ><span
                    v-else
                    class="agent-inline-chip"
                    :data-kind="segment.type"
                    :title="segment.name"
                    ><img
                      v-if="segment.type === 'ref' && segment.thumbnailUrl"
                      :src="segment.thumbnailUrl"
                      alt=""
                    /><component
                      :is="chipIcon(segment)"
                      v-else
                      :size="13"
                    /><span class="agent-inline-name">{{ segment.name }}</span></span
                  ></template
                >
              </p>
              <button
                v-if="!line.interrupted && !(isPendingHere && index === conversation.lines.length)"
                type="button"
                class="ai-icon-btn ai-restore"
                aria-label="放回草稿修改"
                title="放回草稿修改"
                :disabled="hasNextDraft(conversation)"
                @click="restoreQuestion(line)"
              >
                <Pencil :size="13" />
              </button>
            </template>
            <template v-else>
              <AgentMarkdown
                :content="line.text"
                :streaming="line.streaming"
                :elements="byId"
                @locate="emit('focus', $event)"
              />
              <details
                v-if="line.applied"
                class="ai-applied-list"
              >
                <summary>
                  <Check :size="13" /><strong>已应用 {{ line.applied }} 项修改</strong
                  ><ChevronRight
                    class="ai-applied-chevron"
                    :size="13"
                  />
                </summary>
                <button
                  v-if="state?.canUndo && !state?.busy"
                  type="button"
                  class="ai-retry"
                  title="撤销上一次画布修改"
                  @click="execute({ type: 'history.undo' })"
                >
                  <Undo2 :size="12" /> 撤销上一次画布修改
                </button>
              </details>
              <div
                v-if="line.target"
                class="ai-applied-card"
              >
                <button
                  type="button"
                  class="ai-applied-target"
                  :title="'定位到 ' + line.target.name"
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
                    :size="16"
                  />
                  <span class="ai-applied-detail"
                    ><span class="ai-applied-heading"
                      >{{ line.target.name
                      }}<small>{{ elementLabels[line.target.kind] }}</small></span
                    >定位到画布</span
                  >
                </button>
                <button
                  type="button"
                  class="ai-icon-btn"
                  aria-label="引用并追问"
                  title="@ 引用并追问"
                  @click="addReferences([line.target.id])"
                >
                  <AtSign :size="15" />
                </button>
              </div>
            </template>
            <div
              v-if="line.interrupted"
              class="interrupted-turn"
            >
              <small>{{ line.interrupted }}</small>
              <button
                v-if="line.role === 'user'"
                type="button"
                :disabled="hasNextDraft(conversation)"
                class="ai-retry"
                title="将原提问放入空草稿"
                @click="restoreQuestion(line)"
              >
                放回草稿
              </button>
            </div>
          </article>

          <div
            v-if="isPendingHere && !playback.text.value"
            class="ai-pending"
            role="status"
          >
            <span
              class="ai-pending-dots"
              aria-hidden="true"
              ><i /><i /><i /></span
            ><span>正在生成回复…</span>
          </div>
        </div>
      </div>
      <Transition name="dialog-popup">
        <button
          v-if="turns.length && !conversation.follow"
          type="button"
          class="ai-jump"
          aria-label="回到最新"
          title="回到底部"
          @click="jumpToLatest"
        >
          <ArrowUp :size="15" />
        </button>
      </Transition>
    </div>

    <AgentComposer
      :key="activeId"
      ref="composer"
      :draft="conversation.draft"
      :elements="elements"
      :skills="skills"
      :model="model"
      :busy="isPendingHere"
      :error="conversation.error"
      :disabled="!state?.project"
      @draft="conversation.draft = $event"
      @model="conversation.modelChoice = $event"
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
  height: 100%;
  min-width: 0;
  min-height: 0;
  flex-direction: column;
  background: var(--surface);
  color: var(--text);
}

.ai-header {
  position: relative;
  z-index: 2;
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 4px;
  min-height: 50px;
  padding: 6px 12px 6px 17px;
  border-bottom: 1px solid var(--line);
}

.ai-header-mark {
  flex: 0 0 auto;
  color: var(--accent);
}

.ai-history-anchor {
  position: relative;
  flex: 1;
  min-width: 0;
}

.ai-thread-trigger,
.ai-history-row {
  min-height: 0;
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  min-width: 0;
  padding: 5px 7px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--text);
  font-size: 13px;
  text-align: left;
  cursor: pointer;
}

.ai-thread-trigger {
  justify-content: flex-start;
  font-size: 14px;
  font-weight: 600;
}

.ai-history-row {
  flex: 1;
  justify-content: space-between;
}

.ai-thread-trigger:hover,
.ai-history-row:hover,
.ai-history-row[aria-current='true'] {
  background: var(--control-hover);
}

.ai-thread-chevron {
  flex-shrink: 0;
  color: var(--text-muted);
  transform: rotate(90deg);
}

.ai-popover {
  position: absolute;
  z-index: 4;
  display: grid;
  overflow: hidden;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--surface-raised);
  box-shadow: var(--popover-shadow);
}

.ai-history {
  top: calc(100% + 5px);
  left: 0;
  width: 100%;
  max-height: min(230px, 45vh);
  padding: 4px;
  overflow-y: auto;
}

.ai-history-entry {
  display: flex;
  align-items: center;
  gap: 2px;
  min-width: 0;
}

.ai-history-delete,
.ai-restore {
  opacity: 0;
}

.truncate {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ai-history-row .truncate {
  margin-right: auto;
}

.ai-history-row small {
  flex: none;
  font-size: 10.5px;
  color: var(--text-muted);
}

.ai-transcript {
  position: relative;
  display: flex;
  flex: 1;
  min-height: 0;
}

.ai-jump {
  padding: 0;
  position: absolute;
  right: 14px;
  bottom: 8px;
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  border: 1px solid var(--line);
  border-radius: 50%;
  background: var(--surface);
  color: var(--text-muted);
  box-shadow: 0 2px 8px #0003;
  cursor: pointer;
}

.ai-jump svg {
  transform: rotate(180deg);
}

.ai-message-flow {
  display: flow-root;
  min-height: 100%;
}

.ai-messages {
  overflow-anchor: none;
  flex: 1;
  min-width: 0;
  overscroll-behavior: contain;
  min-height: 0;
  padding: 16px 14px;
  overflow-y: auto;
}

.ai-messages article {
  min-width: 0;
  margin-bottom: 13px;
  padding: 5px 1px;
  font-size: 13px;
  line-height: 1.65;
}

.ai-messages article.chat-user {
  position: relative;
  width: fit-content;
  max-width: 89%;
  margin-left: auto;
  padding: 8px 11px;
  border-radius: 8px 8px 2px;
  background: var(--surface-raised);
}

.ai-restore {
  position: absolute;
  right: 2px;
  top: calc(100% - 2px);
  max-height: 22px;
}

.ai-history-entry:is(:hover, :focus-within) .ai-history-delete,
.chat-user:is(:hover, :focus-within) .ai-restore {
  opacity: 1;
}

.ai-retry {
  display: block;
  padding: 2px 0;
  border: 0;
  background: transparent;
  color: inherit;
  text-decoration: underline;
  text-underline-offset: 3px;
  font: inherit;
  cursor: pointer;
}

.ai-message-content {
  margin: 0;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  user-select: text;
  cursor: text;
}

.ai-applied-list {
  min-width: 0;
  margin-top: 9px;
  padding: 7px 10px;
  border: 1px solid color-mix(in srgb, var(--success-text) 22%, var(--line));
  border-radius: 9px;
  background: color-mix(in srgb, var(--success-text) 5%, var(--surface));
}

.ai-applied-list summary {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px;
  width: 100%;
  cursor: pointer;
  list-style: none;
  color: var(--text-muted);
  font-size: 11px;
}

.ai-applied-list summary::-webkit-details-marker {
  display: none;
}

.ai-applied-list summary > svg:first-child {
  color: var(--success-text);
}

.ai-applied-list summary strong {
  color: var(--success-text);
  font-size: 12px;
}

.ai-applied-chevron {
  margin-left: auto;
  transition: transform var(--motion-fast) var(--ease-out);
}

.ai-applied-list[open] .ai-applied-chevron {
  transform: rotate(90deg);
}

@media (prefers-reduced-motion: reduce) {
  .ai-applied-chevron {
    transition: none;
  }
}

.ai-applied-card {
  margin-top: 5px;
  display: flex;
  align-items: center;
  border: 1px solid var(--line);
  border-radius: 9px;
  background: var(--surface-raised);
}

.ai-applied-card:focus-within,
.ai-applied-card:hover {
  background: var(--control-hover);
}

.ai-applied-target {
  justify-content: flex-start;
  display: flex;
  flex: 1;
  align-items: center;
  gap: 8px;
  min-width: 0;
  padding: 8px 10px;
  border: 0;
  background: transparent;
  color: var(--text-muted);
  text-align: left;
}

.ai-applied-detail {
  display: grid;
  gap: 3px;
  min-width: 0;
  font-size: 11px;
}

.ai-applied-heading {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  color: var(--text);
  font-size: 12px;
}

.ai-applied-heading small {
  flex: none;
  padding: 0 5px;
  border-radius: 4px;
  background: var(--accent-soft);
  color: var(--accent);
  font-size: 10px;
}

.ai-pending {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 1px 12px;
  color: var(--text-muted);
  font-size: 12px;
}

.ai-pending-dots {
  display: flex;
  gap: 3px;
}

.ai-pending-dots i {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: currentcolor;
  animation: pending-pulse 1.1s var(--ease-out) infinite;
}

.ai-pending-dots i:nth-child(2) {
  animation-delay: 150ms;
}

.ai-pending-dots i:nth-child(3) {
  animation-delay: 300ms;
}

@keyframes pending-pulse {
  0%,
  60%,
  100% {
    opacity: 0.35;
    translate: 0 0;
  }

  30% {
    opacity: 1;
    translate: 0 -3px;
  }
}

.ai-message-flow:has(> .ai-empty) {
  height: 100%;
}

.ai-applied-list .ai-retry {
  margin-top: 6px;
}

.agent-thumbnail {
  width: 24px;
  height: 24px;
  border-radius: 4px;
  object-fit: cover;
}

.interrupted-turn {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--text-muted);
  font-size: 11px;
}
</style>

<style lang="less">
.canvas-agent .ai-icon-btn,
.canvas-agent .icon-button {
  display: inline-grid;
  place-items: center;
  width: 26px;
  height: 26px;
  min-height: 0;
  padding: 0;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--text-muted);
}

.canvas-agent .ai-action-icon {
  width: 28px;
  height: 28px;
}

.canvas-agent :is(.ai-icon-btn, .icon-button):hover:enabled {
  background: var(--control-hover);
  color: var(--text);
}

.canvas-agent .ai-icon-btn[aria-expanded='true'] {
  color: var(--accent);
  background: var(--accent-soft);
}
</style>
