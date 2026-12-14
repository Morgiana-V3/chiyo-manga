import { computed, ref, shallowRef } from 'vue'
import { drawStarters, drawStrip, type Starter, type Frame } from './starter-art'
import type { WorkspaceAgentMessage, WorkspaceAgentSegment } from '../../../shared/workspace-agent'

export type ChatLine = WorkspaceAgentMessage & {
  applied?: number
  focusId?: string
  segments?: WorkspaceAgentSegment[]
  skills?: string[]
  skillIds?: string[]
  interrupted?: '已停止' | '回复中断'
}
export type Conversation = {
  id: string
  starters: Starter[]
  lines: ChatLine[]
  draft: WorkspaceAgentSegment[]
  modelChoice?: string
  error: string
  follow: boolean
  scrollTop: number
}

function createConversation(exclude: Frame[]): Conversation {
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
function newBoardChat() {
  const strip = shallowRef(drawStrip(lastStrip))
  lastStrip = strip.value
  const first = createConversation(strip.value)
  const conversations = ref<Conversation[]>([first])
  const activeId = ref(first.id)
  const conversation = computed(() =>
    conversations.value.find((entry) => entry.id === activeId.value)!,
  )
  function visibleFrames() {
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
export function boardChat(
  projectId: string | undefined,
  boardId: string | undefined,
  boardIds: string[],
) {
  if (projectId !== project) sessions.clear()
  project = projectId
  const live = new Set(['default', ...boardIds])
  for (const key of sessions.keys()) {
    if (!live.has(key)) sessions.delete(key)
  }
  const key = boardId ?? 'default'
  const session = sessions.get(key) ?? newBoardChat()
  sessions.set(key, session)
  return session
}
