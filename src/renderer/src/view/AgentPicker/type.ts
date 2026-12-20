/** AI 选择列表的分组、选项和可访问状态。 */

import type { Component } from 'vue'

export type AgentPickerItem = {
  /** 候选项标识，用于选取和定位。 */
  id: string
  /** 候选项显示名称。 */
  name: string
  /** 补充说明，未指定时隐藏。 */
  detail?: string
  /** 额外可搜索的词，省略时只使用已有文字。 */
  keywords?: string
  /** 候选项预览图地址，缺省时不渲染图片。 */
  thumbnail?: string
  /** 是否为当前已选项，默认否。 */
  selected?: boolean
  /** 是否禁止选择，默认允许。 */
  disabled?: boolean
}
export type AgentPickerGroup = {
  /** 候选分组的标题。 */
  label: string
  /** 分组标题图标。 */
  icon: Component
  /** 组内可展示的候选项。 */
  items: AgentPickerItem[]
  /** 找不到候选项时的可选提示。 */
  empty?: string
}
