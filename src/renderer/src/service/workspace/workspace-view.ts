/** 校验外部工作台视图请求。所有选项通过检查后，才切换候选图、画布工具和侧栏。 */
import type { ViewOptions, WorkspacePanel } from '@/shared/desktop/view'
import { outcome, UserIssue, type Outcome } from '@/shared/outcome'
import type { CanvasFocus } from '@/shared/agent/workspace-agent'
import { compositionService, composition } from '@/renderer/src/store/composition-context'
import { isRegionReady, isRegionBusy } from '@/renderer/src/hook/artwork'
import { activeTab } from '@/renderer/src/store/workspace'
import { isRegionTool } from '@/renderer/src/service/artwork'
import {
  editorReview,
  editorSelection,
  state,
  selected,
  page,
  activeRegionId,
} from '@/renderer/src/service/editor'

type WorkspaceControls = {
  /** 左侧正在显示的工作面板，未打开时可省略。 */
  panel?: WorkspacePanel
  /** 画布当前缩放倍数，一对应原始比例。 */
  zoom?: number
  /** 读取当前画布的选择集和正在编辑的节点。 */
  canvasSelection: () => Pick<CanvasFocus, 'selectedId' | 'selectedIds' | 'editingItemId'>
  /** 切换到指定的左侧面板。 */
  switchPanel: (panel: WorkspacePanel) => void
  /** 按缩放倍数修改当前视口。 */
  setZoom: (zoom: number) => void
  /** 将工作区内容缩放到可见范围。 */
  fit: () => void
}

const validateTool = ({ tool, regionId }: ViewOptions) => {
  if (!tool) return
  if (!composition.itemId) {
    throw new UserIssue('请先打开画布中的构图')
  }
  if (tool === 'layout' && !page.value?.storyboard) {
    throw new UserIssue('请先打开分镜稿')
  }
  if (!isRegionTool(tool)) return tool
  if (!isRegionReady.value || isRegionBusy.value) {
    throw new UserIssue('请先选择可编辑的原始画稿')
  }
  // 同一请求可以选中区域再挖空，校验必须使用本次准备选中的区域。
  const target = regionId === undefined ? activeRegionId.value : regionId
  if (
    tool === 'region-erase' &&
    !selected.value?.regions?.some((region) => region.id === target && !region.inverted)
  ) {
    throw new UserIssue('请先选择要挖空的正选区域')
  }
  return tool
}

const validateView = (options: ViewOptions) => {
  const { reviewAssetId, regionId, leftTab } = options
  if (reviewAssetId && !state.value?.project.assets.some((asset) => asset.id === reviewAssetId)) {
    throw new UserIssue('候选素材不存在', 'PROJECT_CHANGED')
  }
  if (regionId && !selected.value?.regions?.some((region) => region.id === regionId)) {
    throw new UserIssue('当前画稿中没有这个选区', 'PROJECT_CHANGED')
  }
  const tool = validateTool(options)
  return { tool, leftTab }
}

/**
 * 汇总当前编辑目标和工程版本，画布尚未挂载时返回 undefined。
 * @example const focus = workspaceViewService.readFocus(workspace)
 */
const readFocus = (workspace?: WorkspaceControls): CanvasFocus | undefined => {
  const tab = activeTab.value
  const current = state.value
  if (!tab || !current) return
  const status = {
    projectId: current.project.id,
    revision: current.project.revision,
    documentSession: current.documentSession,
  }
  if (tab.kind === 'board') {
    if (!workspace) return
    return { ...status, kind: 'board', boardId: tab.boardId, ...workspace.canvasSelection() }
  }
  return {
    ...status,
    kind: tab.kind === 'boards-overview' || tab.kind === 'asset' ? tab.kind : 'other',
  }
}

/**
 * 提交已校验的视图变更并返回实际视图，失败时返回跨进程可用的错误结果。
 * @example workspaceViewService.setView(workspace, { leftTab: 'layers', fit: true })
 */
const setView = (
  workspace: WorkspaceControls | undefined,
  options: ViewOptions,
): Outcome<ViewOptions> => {
  try {
    const { tool, leftTab } = validateView(options)
    if (!workspace && (leftTab || options.zoom !== undefined || options.fit)) {
      throw new UserIssue('请先打开画布')
    }
    if (options.reviewAssetId !== undefined) {
      editorReview.setCandidate(
        options.reviewAssetId
          ? {
              assetId: options.reviewAssetId,
              targetLayerId: selected.value?.id,
              sourceAssetId: selected.value?.assetId,
            }
          : undefined,
      )
    }
    if (options.regionId !== undefined) {
      editorSelection.selectRegion(options.regionId ?? undefined)
    }
    if (tool) {
      compositionService.selectTool(tool)
    }
    if (leftTab) {
      workspace?.switchPanel(leftTab)
    }
    if (options.zoom !== undefined) {
      workspace?.setZoom(options.zoom)
    }
    if (options.fit) {
      workspace?.fit()
    }
    if (options.showGuides !== undefined) {
      compositionService.changeGuides({ isVisible: options.showGuides })
    }
    return outcome.success({
      tool: composition.tool,
      leftTab: workspace?.panel,
      rightTab: 'properties',
      zoom: workspace?.zoom,
      showGuides: composition.showGuides,
    })
  } catch (cause) {
    return outcome.fromIssue(cause, '无法切换画布视图，请核对当前工具和页面。')
  }
}

/**
 * 为桌面界面和外部助理提供统一的画布焦点及视图切换入口。
 * @example workspaceViewService.setView(workspace, { leftTab: 'layers', fit: true })
 */
const workspaceViewService = { readFocus, setView }
export { workspaceViewService }
export type { WorkspaceControls }
