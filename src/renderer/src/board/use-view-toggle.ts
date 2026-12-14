import { ref, watch } from 'vue'

export function useViewToggle(name: string, initial: boolean) {
  const key = 'chiyo.board.' + name
  const enabled = ref(initial)
  try {
    const saved = localStorage.getItem(key)
    if (saved !== null) enabled.value = saved === 'true'
  } catch {
    // Storage may be unavailable in a private session.
  }
  watch(enabled, (value) => {
    try {
      localStorage.setItem(key, String(value))
    } catch {
      // Keep the current board usable without persistent preferences.
    }
  })
  return enabled
}
