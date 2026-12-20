/** 定义内置技能目录、可导入文档和自定义技能字段，解析名称、说明与提示正文。 */
import { z } from 'zod'

const fields = {
  /** 技能列表中的显示名称，最多 100 个字符。 */
  name: z.string().trim().min(1).max(100),
  /** 供作者挑选技能时查看的简述。 */
  description: z.string().trim().max(240),
  /** 调用技能时交给助手的指令正文。 */
  prompt: z
    .string()
    .trim()
    .min(1)
    .max(256 * 1024),
}
export const workspaceSkillIdSchema = z.string().trim().min(1).max(100)
export const workspaceSkillInputSchema = z.strictObject({
  ...fields,
  /** 修改已有技能时传入的标识，新建时省略。 */
  id: workspaceSkillIdSchema.optional(),
})
export const workspaceAgentSkillSchema = z.strictObject({
  /** 本轮启用的技能名称。 */
  name: fields.name,
  /** 交给助手执行的技能指令正文。 */
  prompt: fields.prompt,
})
export const workspaceSkillSchema = z.strictObject({
  ...fields,
  /** 在技能目录中区分各条记录的标识。 */
  id: workspaceSkillIdSchema,
  /** 是否是应用自带的技能。 */
  builtin: z.boolean().optional(),
  /** 用户技能最近一次修改时间。 */
  updatedAt: z.string().optional(),
})

export type WorkspaceSkill = z.infer<typeof workspaceSkillSchema>
export type WorkspaceSkillInput = z.infer<typeof workspaceSkillInputSchema>
export const workspaceSkillFileLimit = 256 * 1024

export const builtinWorkspaceSkills: readonly WorkspaceSkill[] = [
  {
    id: 'storyboard-composition',
    builtin: true,
    name: '分镜与版式策划',
    description: '按日漫读序规划主格、插格与逐格脚本',
    prompt:
      '先定转折与主格面积。four-grid 用于等拍，asymmetric-reveal 小格铺垫、大格揭示，staggered-tiers 错列换拍，diagonal-clash 斜格对冲，vertical-span 纵格跨行，middle-banner 通栏转场，pacing-pause 留白停顿，inset-focus 同刻放大接触点。页内从上到下、同排 R→L；画面左右、人物手别各自核对。逐格指定景别、机位、视线、可见身体边界及哪只手与同一物件接触或分离。同刻插格复用主格的动作状态。受托排版时用 layout.apply 和 shot.set 落地。',
  },
  {
    id: 'monochrome-rhythm',
    builtin: true,
    name: '黑白平面与视觉节奏',
    description: '诊断主次、网点与留白，配置格间明度',
    prompt:
      '按读序检查实黑剪影、中间灰网点与纸白脸部的面积权重。相邻格可用黑→灰→白释放张力，转折格保留最大对比。用负空间隔开字区和主体，让透视引导线通向动作接触点。黑发与黑背景交界处留发际白缝，线效与网点避让五官。按需写入画格明度要求或安放局部效果层。',
  },
  {
    id: 'dialogue-lettering',
    builtin: true,
    name: '对白与拟声字编排',
    description: '保留台词原文，安排气泡归属、列序与声音方向',
    prompt:
      '仅按原文排版时逐字符保留台词、标点与显式换行；只有作者明确要求润色时才调整措辞。创作新对白时，气泡和换列本身可以表示停顿。短对白、称呼、计数、拟声和跨泡接句通常省去末尾的句号或逗号。只在疑问、重音、余音或话被打断时按需使用问号、叹号、省略号或破折号。不要给每一格补标点。正式对白优先放矢量层。oval 用于平声，organic 随语气起伏，thought 配思考圆点，shout 锯齿喊叫，whisper 虚线耳语，caption 无尾旁白。同人连体泡右先左后，跨框泡遮住局部框线、尾尖留在所属格。窄泡字形直立，单列向下，双列先右后左；长句用宽泡横排。拟声字沿声源方向排弧线，避开脸与手部接触点。',
  },
  {
    id: 'visual-continuity',
    builtin: true,
    name: '角色与画面连续性审计',
    description: '逐格检查身份、服装、道具与动作状态',
    prompt:
      '沿分镜逐项核对发型、衣领、服饰、站位、手别与取景边界。同一物件分别核对身份、数量、形态与持有者；逐格追踪递出、接触、释放、空手，确保特写中只描述可见部分。未见成图只列风险；取得预览后指出具体格位、画面位置和可见证据，给出 Pin 局修的区域、最小改动与应保留的线条。',
  },
  {
    id: 'script-notes',
    builtin: true,
    name: '脚本拆解与分镜笔记',
    description: '把剧本和便签拆为可绘制的逐格节拍',
    prompt:
      '提取场景、人物和转折，按阅读顺序列出每格的时间节拍、景别与机位、可见动作和道具状态、说话者与逐字对白。区分下一时刻和同刻特写，标注跨格需要延续的服装与物件。把缺失设定单列为待确认项；仅在受托时将脚本写入画格。',
  },
  {
    id: 'manga-prompt-director',
    builtin: true,
    name: 'V5 / GPT 漫画提示词导演',
    description: '将分镜编译为可编辑的 V5 或 GPT 生图配方',
    prompt:
      'V5 Base 写清共享空间、画面左右、相互接触与画风材质。按画面从上到下、同排从左到右排列每次出场的 subjects[]，用 subjects[].center 的归一化坐标定位；人物正向写可见服装动作，局部 UC 只排除串入特征。精确参考按人物、服装、画风分配并在对应提示词中明确归属。GPT 用自然语言逐格叙述构图、读序与动作，多参考图按输入顺序逐张点名人物与用途。两种配方均预留白泡或无字区给矢量对白；仅当作者明确要求模型画字时，把 Text: 加原文置于所属字段末尾。创建或优化节点只编辑配方。',
  },
]

/**
 * 读取技能文件的元信息和正文，校验后返回可保存的自定义技能。
 * @example parseImportedSkillDocument('镜头检查.md', content)
 */
export const parseImportedSkillDocument = (
  filename: string,
  content: string,
): WorkspaceSkillInput => {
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
