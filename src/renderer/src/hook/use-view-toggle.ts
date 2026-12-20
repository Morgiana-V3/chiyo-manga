/** 按画布开关名恢复并保存显示偏好，不能访问本地存储时保留本次选择。 */
import { ref, watch } from 'vue'

/**
 * 从本机偏好初始化视图开关，并记住后续选择。
 * @example const isVisible = useViewToggle({ name: 'guides', isInitial: true })
 */
export const useViewToggle = ({ name, isInitial }: { name: string; isInitial: boolean }) => {
  const key = 'chiyo.board.' + name
  const isEnabled = ref(isInitial)
  try {
    const saved = localStorage.getItem(key)
    if (saved !== null) {
      isEnabled.value = saved === 'true'
    }
  } catch {
    // 受限会话可能无法访问本机偏好，沿用默认开关。
  }
  watch(isEnabled, (value) => {
    try {
      localStorage.setItem(key, String(value))
    } catch {
      // 偏好写入失败时仍保留当前画布的选择。
    }
  })
  return isEnabled
}
