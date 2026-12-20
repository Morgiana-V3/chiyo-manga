/** 为独立编辑面板保管可撤销的快照，支持撤销、重做和重置。 */
import { computed, shallowRef, type ShallowRef } from 'vue'

// 弹窗历史只保存独立快照。连续拖动或滚轮操作合并为一步，避免污染工程的撤销历史。
/**
 * 创建带长度上限的本地编辑历史，提供撤销和重做。
 * @example const history = useEditHistory(initial, 50)
 */
export const useEditHistory = <T>(initial: T, limit = 60) => {
  const value: ShallowRef<T> = shallowRef(initial)
  const past = shallowRef<T[]>([])
  const future = shallowRef<T[]>([])
  let series: string | undefined
  let lastTime = 0
  const update = (next: T, group?: string, now = performance.now()) => {
    if (JSON.stringify(next) === JSON.stringify(value.value)) return
    if (!group || group !== series || now - lastTime > 420) {
      past.value = [...past.value, value.value].slice(-Math.max(1, limit))
    }
    series = group
    lastTime = now
    future.value = []
    value.value = next
  }
  const step = ({ isUndo }: { isUndo: boolean }) => {
    const from = isUndo ? past : future
    const to = isUndo ? future : past
    if (!from.value.length) return
    series = undefined
    const previous = from.value[from.value.length - 1]
    from.value = from.value.slice(0, -1)
    to.value = [...to.value, value.value]
    value.value = previous
  }
  return {
    value: computed<T>(() => value.value),
    update,
    step,
    canUndo: computed(() => past.value.length > 0),
    canRedo: computed(() => future.value.length > 0),
    endGroup: () => {
      series = undefined
    },
  }
}
