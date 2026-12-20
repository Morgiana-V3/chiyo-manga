/** 将原始剧本文本拆成用于画页显示与拖放的行条目。 */
import type { Page } from '@/shared/schema/project'

import { scriptIndex } from './script-entries'
import { linkedScriptPosition, storyLinkIssue } from './story-links'

export { extractScriptEntries, type ScriptEntry } from './script-entries'

/**
 * 列出页面脚本中的台词及关联信息。
 * @example scriptEntries(page)
 */
export const scriptEntries = (page: Page) => {
  const ids = new Set(page.layers.map((l) => l.id))
  const links = new Map<number, NonNullable<Page['storyLinks']>[number]>()
  for (const link of page.storyLinks ?? []) {
    if (link.mode === 'visual' || !ids.has(link.targetId)) {
      continue
    }
    const offset = linkedScriptPosition(page, link)
    if (offset >= 0) {
      links.set(offset, link)
    }
  }
  return scriptIndex(page).rows.map((entry) => {
    const link = links.get(entry.from)
    return {
      ...entry,
      placed: !!link,
      targetId: link?.targetId,
      linkId: link?.id,
      issue: link ? storyLinkIssue(page, link) : '',
    }
  })
}
