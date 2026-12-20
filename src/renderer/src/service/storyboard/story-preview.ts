/** 将待确认的分镜修改应用到预览副本，供提交前查看整页效果。 */
import { parseStory, type ScriptShot } from '@/shared/script/story-layout'

// 保留编辑区前后的镜头标识，防止插入段落抢走后面原有的分页标记。
/**
 * 重新解析脚本预览，同时复用首尾没有变化的镜头记录。
 * @example updateStoryPreview(previous, source)
 */
export const updateStoryPreview = (previous: ScriptShot[], source: string) => {
  const next = parseStory(source)
  let start = 0
  let oldEnd = previous.length
  let end = next.length
  while (start < oldEnd && start < end && previous[start].source === next[start].source) {
    next[start] = previous[start]
    start++
  }
  while (start < oldEnd && start < end && previous[oldEnd - 1].source === next[end - 1].source) {
    next[--end] = previous[--oldEnd]
  }
  // 原位置改写一个或多个段落时保留手动分页。
  if (end === oldEnd) {
    for (let i = start; i < end; i++) {
      next[i].id = previous[i].id
    }
  } else if (
    start < end &&
    start < oldEnd &&
    (next[start].source.startsWith(previous[start].source) ||
      previous[start].source.startsWith(next[start].source))
  ) {
    next[start].id = previous[start].id
  }
  return next
}
