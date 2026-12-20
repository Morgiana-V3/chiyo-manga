/** 独占渲染端工程快照，统一处理主进程通知、会话切换和异步回复的先后关系。 */
import { computed, effectScope, ref, type EffectScope } from 'vue'

import type { HostState } from '@/shared/model'
import { UserIssue } from '@/shared/outcome'

const current = ref<HostState>()
const observers = new Set<() => void>()
let scope: EffectScope | undefined
const state = computed(() => current.value)
const documentKey = computed(() => {
  const host = current.value
  if (!host) return undefined
  return host.project.id + ':' + (host.documentSession ?? 0)
})

const isCurrent = (previous: HostState, next: HostState) => {
  return (
    previous.project.id === next.project.id &&
    (previous.documentSession ?? 0) === (next.documentSession ?? 0)
  )
}

const isBehind = (previous: HostState, next: HostState) => {
  if (next.project.revision !== previous.project.revision)
    return next.project.revision < previous.project.revision
  // 选择、忙碌与保存状态可能拥有相同的内容版本，用主进程快照顺序防止旧回执覆盖它们。
  return (next.snapshotSequence ?? 0) < (previous.snapshotSequence ?? 0)
}

/** 注册模块的会话监听。仅在收到首份快照后工作，关闭编辑器时由会话统一释放。
 * @example editorSession.registerEffects(() => watch(documentKey,clearPreview))
 */
const registerEffects = (setup: () => void) => {
  if (observers.has(setup)) return
  observers.add(setup)
  scope?.run(setup)
}

const startEffects = () => {
  if (scope) return
  // 注册顺序与导入顺序无关，独立作用域也不会随任意一个临时弹窗销毁。
  scope = effectScope(true)
  try {
    for (const setup of observers) {
      scope.run(setup)
    }
  } catch (cause) {
    scope.stop()
    scope = undefined
    throw cause
  }
}

/**
 * 接收主进程推送或打开结果，通知已被更新的状态取代时返回 false。
 * @example editorSession.receive(await window.chiyo.state())
 */
const receive = (next: HostState) => {
  const previous = current.value
  if (previous) {
    if (isCurrent(previous, next)) {
      if (isBehind(previous, next)) return false
    } else if ((next.documentSession ?? 0) <= (previous.documentSession ?? 0)) {
      return false
    }
  }

  startEffects()
  current.value = next
  return true
}

/**
 * 只将编辑、导入和生成的回复应用到发起请求的会话。
 * @example editorSession.applyReply(next)
 */
const applyReply = (next: HostState) => {
  const previous = current.value
  if (!previous || !isCurrent(previous, next)) {
    throw new UserIssue('工程已经切换，本次结果未应用到新工程。', 'PROJECT_CHANGED')
  }
  // 先到达的推送可能已经包含本次修改，保留更新的快照即可。
  if (isBehind(previous, next)) return
  current.value = next
}

/**
 * 在编辑器宿主销毁时释放当前文档与会话绑定。
 * @example editorSession.clear()
 */
const clear = () => {
  current.value = undefined
  scope?.stop()
  scope = undefined
}

/**
 * 控制工程状态的接收、会话切换和编辑器资源释放。
 * @example editorSession.receive(await window.chiyo.state())
 */
const editorSession = { receive, applyReply, registerEffects, clear }

export { state, documentKey, editorSession }
