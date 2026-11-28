import { z } from 'zod'

const fields = {
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(240),
  prompt: z
    .string()
    .trim()
    .min(1)
    .max(256 * 1024),
}
export const workspaceSkillIdSchema = z.string().trim().min(1).max(100)
export const workspaceSkillInputSchema = z.strictObject({
  ...fields,
  id: workspaceSkillIdSchema.optional(),
})
export const workspaceAgentSkillSchema = z.strictObject({
  name: fields.name,
  prompt: fields.prompt,
})
export const workspaceSkillSchema = z.strictObject({
  ...fields,
  id: workspaceSkillIdSchema,
  builtin: z.boolean().optional(),
  updatedAt: z.string().optional(),
})

export type WorkspaceSkill = z.infer<typeof workspaceSkillSchema>
export type WorkspaceSkillInput = z.infer<typeof workspaceSkillInputSchema>
export const workspaceSkillFileLimit = 256 * 1024

export const builtinWorkspaceSkills: readonly WorkspaceSkill[] = [
  {
    id: 'storyboard-composition',
    builtin: true,
    name: '分镜与构图策划',
    description: '规划格框节奏、景别变化与视线动线',
    prompt:
      '根据叙事目的规划页内格框、大小比例、景别和镜头顺序。说明阅读方向、视线引导、关键转折与跨页衔接。',
  },
  {
    id: 'dialogue-lettering',
    builtin: true,
    name: '对白润色与排版',
    description: '精炼对白、区分角色口吻并安排气泡',
    prompt:
      '保留原意和角色口吻，精炼对白并分配气泡。结合阅读顺序给出气泡位置、断行、横竖排与避让重点画面的建议。',
  },
  {
    id: 'visual-continuity',
    builtin: true,
    name: '角色与画面连续性检查',
    description: '核对角色服饰、特征和分镜空间连贯性',
    prompt:
      '对照引用的参考图和分镜，逐项核对角色服饰、显著特征、道具、动作方向和空间关系。指出证据与不确定处。',
  },
  {
    id: 'monochrome-rhythm',
    builtin: true,
    name: '黑白网点与节奏诊断',
    description: '检查黑白灰层次、留白与重点格权重',
    prompt:
      '评估黑、白、灰面积与网点密度，检查视觉焦点、留白与相邻格对比。按影响大小给出具体调整建议。',
  },
  {
    id: 'script-notes',
    builtin: true,
    name: '脚本拆解与笔记整理',
    description: '把画布便签与参考素材整理成分镜草稿',
    prompt:
      '汇总画布笔记、脚本和参考素材，按场景和叙事节拍拆成分镜笔记，列出每格动作、景别和对白，并标明缺失信息。',
  },
]

export function parseImportedSkillDocument(filename: string, content: string): WorkspaceSkillInput {
  const source = content
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .trim()
  const frontmatter = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/.exec(source)
  const body = source.slice(frontmatter?.[0].length ?? 0).trim()
  const heading = /^#[ \t]+([^\n]+)(?:\n|$)/.exec(body)
  const metadata = new Map<string, string>()
  for (const line of frontmatter?.[1].split('\n') ?? []) {
    const field = /^(name|description):[ \t]*(.*)$/.exec(line)
    if (field) {
      metadata.set(field[1], field[2].trim().replace(/^(['"])(.*)\1$/, '$2'))
    }
  }
  const fileTitle =
    filename
      .split(/[\\/]/)
      .at(-1)
      ?.replace(/\.(?:md|txt)$/i, '') || '导入技能'
  const name = metadata.get('name')
  return workspaceSkillInputSchema.parse({
    name: name || heading?.[1] || fileTitle,
    description: metadata.get('description') ?? '',
    prompt: !name && heading ? body.slice(heading[0].length) : body,
  })
}
