/** 解析导入的 NovelAI 提示词及角色描述，生成可编辑的配方草稿。 */
import type { GenerationInput, GenerationSubject } from '@/shared/schema/project'
import { UserIssue } from '@/shared/outcome'
import { subjectCaptions } from '@/shared/agent/subject-captions'

/**
 * 合并画风、本格描述和角色提示，生成草稿用的提示词结构。
 * @example draftCaptions(input)
 */
export const draftCaptions = (
  input: Pick<GenerationInput, 'prompt' | 'artistPrompt' | 'negative' | 'subjects'>,
) => {
  const artist = input.artistPrompt?.trim().replace(/,\s*$/, '')
  const base = artist ? [artist, input.prompt.trim()].filter(Boolean).join(', ') : input.prompt
  const chars = subjectCaptions(input.subjects)
  return {
    input: base,
    negative_prompt: input.negative,
    v4_prompt: {
      caption: { base_caption: base, char_captions: chars.positive },
      use_coords: chars.useCoords,
      use_order: true,
    },
    v4_negative_prompt: {
      caption: { base_caption: input.negative, char_captions: chars.negative },
      legacy_uc: false,
    },
  }
}

// “复制完整提示词” exports one bracketed header per section, including sparse character numbers.
/**
 * 从粘贴的 NovelAI 提示词中解析基础描述、负面提示和分角色描述。
 * @example importNovelPrompt(text)
 */
export const importNovelPrompt = (text: string) => {
  const subjects = new Map<number, GenerationSubject>()
  let base = ''
  let negative = ''
  let append: ((s: string) => void) | undefined
  let lines: string[] = []
  const flush = () => {
    if (append) {
      append(lines.join('\n').trim())
    } else if (lines.some((s) => s.trim())) {
      throw new UserIssue('请粘贴 NovelPrompt「复制完整提示词」的分节文本')
    }
    lines = []
  }
  const seen = new Set<string>()
  for (const line of text.split(/\r?\n/)) {
    const header =
      /^\s*\[(Prompt|Undesired Content|Character\s+(\d+)(?:\s+(@\s*(.+)|Undesired Content))?)\]\s*$/i.exec(
        line,
      )
    if (!header) {
      if (/^\s*\[(?:character\b|undesired content\b|prompt\b)[^\]]*\]\s*$/i.test(line)) {
        throw new UserIssue('无法识别分节标题：' + line.trim())
      }
      lines.push(line)
      continue
    }
    flush()
    const id = Number(header[2])
    let field = header[1].toLowerCase()
    if (header[2]) {
      field = /^undesired/i.test(header[3] ?? '') ? 'negative' : 'prompt'
    }
    const key = [id || 0, field].join('/')
    if (seen.has(key)) {
      throw new UserIssue('分节标题重复，请核对原提示词')
    }
    seen.add(key)
    if (!header[2]) {
      append =
        field === 'prompt'
          ? (s) => {
              base = s
            }
          : (s) => {
              negative = s
            }
      continue
    }
    if (!Number.isSafeInteger(id) || id < 1) {
      throw new UserIssue('角色编号无效', 'INVALID_INPUT')
    }
    const role = subjects.get(id) ?? { prompt: '', negative: '' }
    subjects.set(id, role)
    const position = header[4]?.trim()
    if (position) {
      const grid = /^([A-E])([1-5])$/i.exec(position)
      if (grid) {
        role.position = [grid[1].toUpperCase().charCodeAt(0) - 64, Number(grid[2])]
      } else {
        const xy = position.split(/[,，]/).map((v) => v.trim())
        if (xy.length !== 2 || xy.some((v) => !/^(?:0(?:\.\d+)?|1(?:\.0+)?|\.\d+)$/.test(v))) {
          throw new UserIssue('角色位置须为 A1 至 E5 或一对 0 至 1 的坐标')
        }
        role.center = [Number(xy[0]), Number(xy[1])]
      }
    }
    append =
      field === 'prompt'
        ? (s) => {
            role.prompt = s
          }
        : (s) => {
            role.negative = s
          }
  }
  flush()
  if (!seen.size) {
    throw new UserIssue('请粘贴含 [Prompt] 或 [Character 1] 的完整分节文本')
  }
  if (subjects.size > 6) {
    throw new UserIssue(
      '当前 V4.5 每页最多支持 6 个角色出场位置，请拆页或精简出场位置',
      'INVALID_INPUT',
    )
  }
  const cast = [...subjects].sort(([a], [b]) => a - b).map(([, v]) => v)
  if (cast.some((v) => !v.prompt)) {
    throw new UserIssue('有角色缺少正面描述')
  }
  if (!base && !cast.length) {
    throw new UserIssue('请填写总提示词或出场角色')
  }
  return { prompt: base, negative, subjects: cast }
}
