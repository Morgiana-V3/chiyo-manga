/** 处理选项组的方向键、首尾导航与激活，保留输入框和输入法的编辑按键。 */
// 输入框优先处理自己的编辑按键，尤其是标签重命名时的方向键。
/**
 * 按选项排列方向处理键盘移动，可同时激活目标选项。
 * @example navigateChoices({ event, isVertical, isActivationRequested })
 */
export const navigateChoices = ({
  event,
  isVertical = false,
  isActivationRequested = true,
}: {
  event: KeyboardEvent
  isVertical?: boolean
  isActivationRequested?: boolean
}) => {
  if (
    event.defaultPrevented ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey ||
    event.shiftKey ||
    event.isComposing
  )
    return
  const root = event.currentTarget
  const active = event.target
  if (!(root instanceof HTMLElement && active instanceof HTMLElement)) return
  const selector = root.matches('[role="tablist"]') ? '[role="tab"]' : 'button'
  if (!active.matches(selector)) return
  const back = isVertical ? 'ArrowUp' : 'ArrowLeft'
  const forward = isVertical ? 'ArrowDown' : 'ArrowRight'
  if (![back, forward, 'Home', 'End'].includes(event.key)) return
  const options = Array.from(root.querySelectorAll<HTMLElement>(selector)).filter(
    (option) =>
      !option.matches(':disabled,[aria-disabled="true"]') && option.getClientRects().length,
  )
  const i = options.indexOf(active)
  if (i === -1) return
  event.preventDefault()
  event.stopPropagation()
  let index = (i + (event.key === back ? -1 : 1) + options.length) % options.length
  if (event.key === 'Home') {
    index = 0
  }
  if (event.key === 'End') {
    index = options.length - 1
  }
  const next = options[index]
  if (next === active) return
  next.focus({ preventScroll: true })
  next.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  if (isActivationRequested) {
    next.click()
  }
}
