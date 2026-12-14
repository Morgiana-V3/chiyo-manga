import { ref } from 'vue'

// Keep the visual tail independent of request completion. The validated reply
// and any canvas edits can be committed even if the window stops painting.
export function useReplyPlayback() {
  const index = ref(-1)
  const text = ref('')
  let target = ''
  let frame = 0
  let last = 0
  let credit = 0
  let deadline = 0
  let timeout: ReturnType<typeof setTimeout> | undefined
  const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

  function stop() {
    cancelAnimationFrame(frame)
    clearTimeout(timeout)
    frame = 0
    deadline = 0
    credit = 0
    index.value = -1
    target = ''
    text.value = ''
  }

  function begin(lineIndex: number) {
    stop()
    index.value = lineIndex
  }

  function tick(now: number) {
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
    // Paint a whole code point even when the budget is one UTF-16 unit.
    const waitingForPair = end === target.length && /[\uD800-\uDBFF]/.test(target.charAt(end - 1))
    if (waitingForPair) end--
    else if (/[\uDC00-\uDFFF]/.test(target.charAt(end))) end++
    text.value = target.slice(0, end)
    if (text.value !== target && !waitingForPair) frame = requestAnimationFrame(tick)
    else if (deadline) stop()
  }

  function schedule() {
    if (!frame) {
      last = performance.now()
      frame = requestAnimationFrame(tick)
    }
  }

  function append(delta: string) {
    target += delta
    if (reduced()) text.value = target.replace(/[\uD800-\uDBFF]$/, '')
    else schedule()
  }

  function finish(finalText: string) {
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
  return { index, text, begin, append, finish, stop }
}
