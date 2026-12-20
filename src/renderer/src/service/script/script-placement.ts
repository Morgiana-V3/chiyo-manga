/** 解析拖到画页上的剧本行，把放置位置交给排字规划并提交动作。 */
import { computed } from 'vue'

import { defaultBinding } from '@/shared/book/book-spreads'
import type { Layer } from '@/shared/model'
import { scriptEntries } from '@/shared/script/script-lines'
import { editorFeedback, error, page, state, commandService } from '@/renderer/src/service/editor'

import { planScriptLines } from './script-plan'

export const scriptLineMime = 'application/x-chiyo-script-line'
export const scriptLines = computed(() => (page.value ? scriptEntries(page.value) : []))

/**
 * 把指定偏移处的脚本台词放入目标画格，并报告是否成功。
 * @example await placeScriptLine(offset, panel, point)
 */
export const placeScriptLine = async (
  offset: number,
  panel: Layer,
  point?: { x: number; y: number },
) => {
  const target = page.value
  const row = scriptLines.value.find((item) => item.from === offset && !item.placed)
  const host = state.value
  if (!target || !row || !host || host.busy) return
  const plan = planScriptLines({
    page: target,
    requests: [{ row, panelId: panel.id, point }],
    direction: (host.project.binding ?? defaultBinding).direction,
  })
  const item = plan.entries[0]
  if (!item) {
    editorFeedback.reportError(plan.failed.get(offset) ?? '这句台词无法放入当前画格')
    return
  }
  const operationResult = await commandService.execute(
    { type: 'story.place', pageId: target.id, ...item },
    host.project.revision,
  )
  if (operationResult.success) {
    editorFeedback.notifyUndo('已将台词放入「' + panel.name + '」')
  }
  return !error.value
}
