/** 复制包含 Vue 响应式对象的漫画页或图层，构造独立的编辑快照。 */
import { toRaw } from 'vue'

import type { Layer, Page } from '@/shared/model'

/**
 * 复制页面或图层的独立快照，避免修改预览时污染原工程。
 * @example const draft = cloneEditorSnapshot(page)
 */
const cloneEditorSnapshot = <T extends Page | Layer>(source: T): T => {
  try {
    return structuredClone(toRaw(source))
  } catch (failure) {
    if (!(failure instanceof DOMException) || failure.name !== 'DataCloneError') {
      throw failure
    }
    return unwrapSnapshot(source) as T
  }
}

const unwrapSnapshot = (value: unknown): unknown => {
  const raw = toRaw(value)
  if (Array.isArray(raw)) {
    return raw.map(unwrapSnapshot)
  }
  if (raw && typeof raw === 'object') {
    return Object.fromEntries(
      Object.entries(raw).map(([key, child]) => [key, unwrapSnapshot(child)]),
    )
  }
  return raw
}

export { cloneEditorSnapshot }
