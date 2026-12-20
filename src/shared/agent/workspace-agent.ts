/** 校验画布助手的提问、聚焦对象和引用上下文，约定消息与操作提案结构。 */
import { z } from 'zod'

import { libraryReferenceName, techniqueReferenceLimit } from '@/shared/library/technique-reference'

import { profileIdSchema } from './chat-profiles'
import { workspaceAgentSkillSchema } from './workspace-skills'

const selection = {
  /** 当前主选的画布节点标识。 */
  selectedId: z.string().uuid().optional(),
  /** 多选时的节点标识集合，最多 300 个。 */
  selectedIds: z.array(z.string().uuid()).max(300).optional(),
  /** 正在进入内部编辑的节点标识。 */
  editingItemId: z.string().uuid().optional(),
}

export const canvasFocusSchema = z.strictObject({
  /** 当前窗口中的作品标识。 */
  projectId: z.string().uuid(),
  /** 获取焦点信息时的工程版本。 */
  revision: z.number().int().nonnegative(),
  /** 桌面端工程会话号，同一作品重新打开时变化。 */
  documentSession: z.number().int().optional(),
  /** 当前标签页所属的界面类型。 */
  kind: z.enum(['board', 'boards-overview', 'asset', 'other']),
  /** 正在查看的画布，默认画布可省略。 */
  boardId: z.string().uuid().optional(),
  ...selection,
})
export type CanvasFocus = z.infer<typeof canvasFocusSchema>

export const workspaceAgentRequest = z.strictObject({
  /** 区分并发对话和取消操作的请求标识。 */
  requestId: z.string().uuid(),
  /** 本轮使用的助手服务配置。 */
  profileId: profileIdSchema.optional(),
  /** 此对话所针对的工程标识。 */
  projectId: z.string().uuid(),
  /** 发起请求时的工程版本，用于拒绝过期修改。 */
  revision: z.number().int().nonnegative(),
  /** 助手读取和提案所在的画布，默认画布可省略。 */
  boardId: z.string().uuid().optional(),
  ...selection,
  /** 本轮额外引用的画布节点标识，最多 12 个。 */
  contextIds: z.array(z.string().uuid()).max(12).optional(),
  /** 助手服务接收的模型名称。 */
  model: z.string().trim().min(1).max(150),
  /** ask 用于问答，edit 允许提出编辑方案。 */
  mode: z.enum(['ask', 'edit']),
  /** 本轮附带的技能指令，最多三项。 */
  skills: z.array(workspaceAgentSkillSchema).max(3).optional(),
  /** 按对话顺序提交的上下文，最多 12 条。 */
  messages: z
    .array(
      z.strictObject({
        /** 这条消息引用的资料库技法标识。 */
        techniqueIds: z
          .array(z.string().refine((id) => !!libraryReferenceName(id)))
          .max(techniqueReferenceLimit)
          .optional(),
        /** 消息来自作者还是助手。 */
        role: z.enum(['user', 'assistant']),
        /** 去除两端空白后的对话正文。 */
        text: z.string().trim().min(1).max(8000),
      }),
    )
    .min(1)
    .max(12),
})

export type WorkspaceAgentRequest = z.infer<typeof workspaceAgentRequest>
// 助手要求继续检查时，用 null 撤回临时回复。
export type WorkspaceReplyListener = (delta: string | null) => void
export type WorkspaceAgentMessage = WorkspaceAgentRequest['messages'][number]
export type WorkspaceAgentReference = {
  /** 用于识别画布节点引用的片段类型。 */
  type: 'ref'
  /** 所引用的画布节点标识。 */
  id: string
  /** 引用标记中显示的名称。 */
  name: string
  /** 被引用节点的种类，决定图标和上下文解释。 */
  kind:
    'image' | 'page' | 'text' | 'nai-v5' | 'gpt-image' | 'portal' | 'blocking' | 'camera' | 'review'
  /** 用于在输入框预览引用的图片地址，无图片时省略。 */
  thumbnailUrl?: string
}
export type WorkspaceAgentChip =
  | WorkspaceAgentReference
  | {
      /** 用于识别助手技能引用的片段类型。 */
      type: 'skill'
      /** 内置或自定义技能标识。 */
      id: string
      /** 输入框中显示的技能名称。 */
      name: string
    }
  | {
      /** 用于识别资料库引用的片段类型。 */
      type: 'technique'
      /** 所选技法、指引或流程的标识。 */
      id: string
      /** 输入框中显示的资料名称。 */
      name: string
    }
export type WorkspaceAgentSegment =
  | {
      /** 普通文字片段标记。 */
      type: 'text'
      /** 用户输入的原始文字。 */
      text: string
    }
  | WorkspaceAgentChip
export type WorkspaceAgentReply = {
  /** 本轮助理最终回复的正文。 */
  text: string
  /** 本轮已成功应用的操作数量，纯问答时为零。 */
  applied: number
  /** 回复后建议定位的节点标识，未指定时保持当前焦点。 */
  focusId?: string
}
