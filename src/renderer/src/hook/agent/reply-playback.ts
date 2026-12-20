/** 按显示节奏播放增量回复，协调流结束、跳过动画和会话切换。 */
import { ref, onScopeDispose } from 'vue'

// 回复的末段动画与请求完成分开处理，即使窗口停止绘制也能提交已校验的文本和画布变更。
/**
 * 按动画帧平滑显示流式回复并管理播放进度。
 * @example useReplyPlayback()
 */
export const useReplyPlayback = () => {
  const index = ref(-1)
  const text = ref('')
  let target = ''
  let frame = 0
  let last = 0
  let credit = 0
  let deadline = 0
  let timeout: ReturnType<typeof setTimeout> | undefined
  const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

  const stop = () => {
    cancelAnimationFrame(frame)
    clearTimeout(timeout)
    frame = 0
    deadline = 0
    credit = 0
    index.value = -1
    target = ''
    text.value = ''
  }

  const begin = (lineIndex: number) => {
    stop()
    index.value = lineIndex
  }

  const tick = (now: number) => {
    frame = 0
    const remaining = target.length - text.value.length
    const dt = Math.max(0, now - last)
    last = now
    const rate = deadline
      ? (remaining * 1000) / Math.max(1, deadline - now + dt)
      : Math.max(32 + Math.min(60, remaining * 0.4), remaining * 2.5)
    credit += (dt * rate) / 1000
    const count = Math.floor(credit)
    credit -= count
    let end = reduced() ? target.length : Math.min(target.length, text.value.length + count)
    // 即使本帧只分配了一个 UTF-16 单元，也要完整显示当前码点。
    const isWaitingForPair = end === target.length && /[\uD800-\uDBFF]/.test(target.charAt(end - 1))
    if (isWaitingForPair) {
      end--
    } else if (/[\uDC00-\uDFFF]/.test(target.charAt(end))) {
      end++
    }
    text.value = target.slice(0, end)
    if (text.value !== target && !isWaitingForPair) {
      frame = requestAnimationFrame(tick)
    } else if (deadline) {
      stop()
    }
  }

  const schedule = () => {
    if (!frame) {
      last = performance.now()
      frame = requestAnimationFrame(tick)
    }
  }

  const append = (delta: string) => {
    target += delta
    if (reduced()) {
      text.value = target.replace(/[\uD800-\uDBFF]$/, '')
    } else {
      schedule()
    }
  }

  const finish = (finalText: string) => {
    if (reduced() || text.value === finalText || !finalText.startsWith(text.value)) {
      stop()
      return
    }
    target = finalText
    const duration = Math.min(520, (target.length - text.value.length) * 18)
    deadline = performance.now() + duration
    timeout = setTimeout(stop, duration)
    schedule()
  }
  onScopeDispose(stop, true)
  return { index, text, begin, append, finish, stop }
}
