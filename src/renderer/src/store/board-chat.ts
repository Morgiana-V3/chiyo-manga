/** 按画布管理对话线程、消息和输入草稿，保留引用关系及当前会话。 */
import { computed, ref, shallowRef } from 'vue'

import type { WorkspaceAgentMessage, WorkspaceAgentSegment } from '@/shared/workspace-agent'
import {
  drawStarters,
  drawStrip,
  type Starter,
  type Frame,
} from '@/renderer/src/service/starter-art'

export type ChatLine = WorkspaceAgentMessage & {
  /** 本轮成功应用的修改数量，未应用时省略。 */
  applied?: number
  /** 对话中希望定位的画布节点标识。 */
  focusId?: string
  /** 原始消息中的文字和引用片段，旧消息可省略。 */
  segments?: WorkspaceAgentSegment[]
  /** 本轮引用技能的显示名称。 */
  skills?: string[]
  /** 本轮引用技能的稳定标识。 */
  skillIds?: string[]
  /** 回复未正常结束时展示的原因。 */
  interrupted?: '已停止' | '回复中断'
}
export type Conversation = {
  /** 画布对话会话的唯一标识。 */
  id: string
  /** 没有历史消息时展示的开场示例。 */
  starters: Starter[]
  /** 按发送顺序保存的用户和助理消息。 */
  lines: ChatLine[]
  /** 输入框中尚未发送的文字与引用。 */
  draft: WorkspaceAgentSegment[]
  /** 该对话偏好的模型标识，省略时使用默认模型。 */
  modelChoice?: string
  /** 最近的对话错误提示，正常时为空字符串。 */
  error: string
  /** 新消息到来时是否自动滚动到底部。 */
  follow: boolean
  /** 上次离开会话时的滚动位置，单位为界面像素。 */
  scrollTop: number
}

const createConversation = (exclude: Frame[]): Conversation => {
  return {
    id: crypto.randomUUID(),
    starters: drawStarters(exclude),
    lines: [],
    draft: [],
    error: '',
    follow: true,
    scrollTop: 0,
  }
}

let lastStrip: Frame[] = []
const newBoardChat = () => {
  const strip = shallowRef(drawStrip(lastStrip))
  lastStrip = strip.value
  const first = createConversation(strip.value)
  const conversations = ref<Conversation[]>([first])
  const activeId = ref(first.id)
  const conversation = computed(() =>
    conversations.value.find((entry) => entry.id === activeId.value)!,
  )
  const visibleFrames = () => {
    return [...strip.value, ...conversation.value.starters]
  }
  return {
    conversations,
    activeId,
    conversation,
    strip,
    newThread: () => createConversation(visibleFrames()),
    shuffleStarters() {
      conversation.value.starters = drawStarters(visibleFrames())
    },
    shuffleStrip() {
      const used = conversations.value
        .filter((thread) => !thread.lines.length)
        .flatMap((thread) => thread.starters)
      strip.value = drawStrip(visibleFrames(), used)
      lastStrip = strip.value
    },
  }
}

const sessions = new Map<string, ReturnType<typeof newBoardChat>>()
let project: string | undefined

/**
 * 读取当前画布专属的对话会话，切换工程时清空上一工程的会话。
 * @example boardChat(projectId, boardId, boardIds)
 */
export const boardChat = (
  projectId: string | undefined,
  boardId: string | undefined,
  boardIds: string[],
) => {
  if (projectId !== project) {
    sessions.clear()
  }
  project = projectId
  const live = new Set(['default', ...boardIds])
  for (const key of sessions.keys()) {
    if (!live.has(key)) {
      sessions.delete(key)
    }
  }
  const key = boardId ?? 'default'
  const session = sessions.get(key) ?? newBoardChat()
  sessions.set(key, session)
  return session
}
