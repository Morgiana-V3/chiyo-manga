import { z } from 'zod'
import { profileIdSchema } from './chat-profiles'
import { libraryReferenceName, techniqueReferenceLimit } from './technique-reference'
import { workspaceAgentSkillSchema } from './workspace-skills'

export const workspaceAgentRequest = z.strictObject({
  requestId: z.string().uuid(),
  profileId: profileIdSchema.optional(),
  projectId: z.string().uuid(),
  revision: z.number().int().nonnegative(),
  boardId: z.string().uuid().optional(),
  selectedId: z.string().uuid().optional(),
  contextIds: z.array(z.string().uuid()).max(12).optional(),
  model: z.string().trim().min(1).max(150),
  mode: z.enum(['ask', 'edit']),
  skills: z.array(workspaceAgentSkillSchema).max(3).optional(),
  messages: z
    .array(
      z.strictObject({
        techniqueIds: z
          .array(z.string().refine((id) => !!libraryReferenceName(id)))
          .max(techniqueReferenceLimit)
          .optional(),
        role: z.enum(['user', 'assistant']),
        text: z.string().trim().min(1).max(8000),
      }),
    )
    .min(1)
    .max(12),
})

export type WorkspaceAgentRequest = z.infer<typeof workspaceAgentRequest>
// null discards a provisional reply when the agent requests another inspection.
export type WorkspaceReplyListener = (delta: string | null) => void
export type WorkspaceAgentMessage = WorkspaceAgentRequest['messages'][number]
export type WorkspaceAgentReference = {
  type: 'ref'
  id: string
  name: string
  kind:
    'image' | 'page' | 'text' | 'nai-v5' | 'gpt-image' | 'portal' | 'blocking' | 'camera' | 'review'
  thumbnailUrl?: string
}
export type WorkspaceAgentChip =
  | WorkspaceAgentReference
  | { type: 'skill'; id: string; name: string }
  | { type: 'technique'; id: string; name: string }
export type WorkspaceAgentSegment = { type: 'text'; text: string } | WorkspaceAgentChip
export interface WorkspaceAgentReply {
  text: string
  applied: number
  focusId?: string
}
