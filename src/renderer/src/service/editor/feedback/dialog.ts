/** 管理工作台的全局弹窗及设置页签，统一工具栏、快捷键和画布入口。 */
import { computed, ref } from 'vue'

type SettingsTab = 'nai' | 'ai' | 'gpt' | 'banana' | 'storage'

const settingsTab = ref<SettingsTab>('ai')
const isSettingsOpen = ref(false)
const isMcpOpen = ref(false)
const isRecentOpen = ref(false)

const aiSettingsTab = computed(() => settingsTab.value)
const isAiSettingsOpen = computed(() => isSettingsOpen.value)
const isMcpDialogOpen = computed(() => isMcpOpen.value)
const isRecentProjectsOpen = computed(() => isRecentOpen.value)

/**
 * 打开设置并定位到指定标签页。
 * @example editorDialog.openSettings('nai')
 */
const openSettings = (tab: SettingsTab = settingsTab.value) => {
  settingsTab.value = tab
  isSettingsOpen.value = true
}

/**
 * 关闭设置窗口。
 * @example editorDialog.closeSettings()
 */
const closeSettings = () => {
  isSettingsOpen.value = false
}

/**
 * 打开外部助理连接配置窗口。
 * @example editorDialog.openMcp()
 */
const openMcp = () => {
  isMcpOpen.value = true
}

/**
 * 关闭外部助理连接配置窗口。
 * @example editorDialog.closeMcp()
 */
const closeMcp = () => {
  isMcpOpen.value = false
}

/**
 * 打开最近工程列表。
 * @example editorDialog.openRecent()
 */
const openRecent = () => {
  isRecentOpen.value = true
}

/**
 * 关闭最近工程列表。
 * @example editorDialog.closeRecent()
 */
const closeRecent = () => {
  isRecentOpen.value = false
}

/**
 * 统一控制工作台的设置、连接和最近工程窗口。
 * @example editorDialog.openSettings('nai')
 */
const editorDialog = { openSettings, closeSettings, openMcp, closeMcp, openRecent, closeRecent }

export { editorDialog, aiSettingsTab, isAiSettingsOpen, isMcpDialogOpen, isRecentProjectsOpen }
