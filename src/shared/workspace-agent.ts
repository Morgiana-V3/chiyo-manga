import { z } from 'zod'
import { libraryReferenceName, techniqueReferenceLimit } from './technique-reference'
import { workspaceAgentSkillSchema } from './workspace-skills'

export const workspaceAgentRequest = z.strictObject({
  requestId: z.string().uuid(),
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
export type WorkspaceAgentMessage = WorkspaceAgentRequest['messages'][number]
export type WorkspaceAgentReference = {
  type: 'ref'
  id: string
  name: string
  kind: 'image' | 'page' | 'text' | 'nai-v5' | 'gpt-image'
  thumbnailUrl?: string
}
export type WorkspaceAgentSegment = { type: 'text'; text: string } | WorkspaceAgentReference
export interface WorkspaceAgentReply {
  text: string
  applied: number
  focusId?: string
}
