import { computed } from 'vue'
import { defaultBinding } from '../../../shared/book-spreads'
import type { Layer } from '../../../shared/model'
import { scriptEntries } from '../../../shared/script-lines'
import { error, execute, page, state, notifyUndo } from '../editor'
import { planScriptLines } from './script-plan'

export const scriptLineMime = 'application/x-chiyo-script-line'
export const scriptLines = computed(() => (page.value ? scriptEntries(page.value) : []))

export async function placeScriptLine(
  offset: number,
  panel: Layer,
  point?: { x: number; y: number },
) {
  const target = page.value
  const row = scriptLines.value.find((item) => item.from === offset && !item.placed)
  const host = state.value
  if (!target || !row || !host || host.busy) return
  const plan = planScriptLines(
    target,
    [{ row, panelId: panel.id, point }],
    (host.project.binding ?? defaultBinding).direction,
  )
  const item = plan.entries[0]
  if (!item) {
    error.value = plan.failed.get(offset) ?? '这句台词无法放入当前画格'
    return
  }
  await execute({ type: 'story.place', pageId: target.id, ...item }, host.project.revision)
  if (!error.value) notifyUndo('已将台词放入「' + panel.name + '」')
  return !error.value
}
