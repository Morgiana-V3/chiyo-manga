import { ref } from 'vue'
import type { WorkspaceAgentMessage, WorkspaceAgentSegment } from '../../../shared/workspace-agent'

export type ChatLine = WorkspaceAgentMessage & {
  applied?: number
  focusId?: string
  segments?: WorkspaceAgentSegment[]
  skills?: string[]
}
export type Conversation = {
  id: string
  lines: ChatLine[]
  draft: WorkspaceAgentSegment[]
  techniqueIds: string[]
  skillIds: string[]
  error: string
  follow: boolean
  scrollTop: number
}

export function createConversation(): Conversation {
  return {
    id: crypto.randomUUID(),
    lines: [],
    draft: [],
    techniqueIds: [],
    skillIds: [],
    error: '',
    follow: true,
    scrollTop: 0,
  }
}

function newBoardChat() {
  const first = createConversation()
  return {
    conversations: ref<Conversation[]>([first]),
    activeId: ref(first.id),
    readOnly: ref(false),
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
