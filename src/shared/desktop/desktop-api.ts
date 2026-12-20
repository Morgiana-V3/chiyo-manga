/** 约定隔离窗口可以调用的桌面接口和返回值，兼容原有位置参数。 */
import type { Asset, SampleView, SampleRequest } from '@/shared/schema/project'
import type { TextDrafts } from '@/shared/schema/action'
import type { AiSettingsPublic, AiSettings } from '@/shared/review/annotations'
import type { PressBook, PrintSettings } from '@/shared/export/print-edition'
import type { Matte } from '@/shared/artwork/foreground'
import type { StandingInk } from '@/shared/asset/standing-figure'

import type {
  AiConnectionInput,
  AiConnectionResult,
  HostState,
  CommandRequest,
  PsdPreview,
  RecentProject,
  McpHealth,
  AssetImportSummary,
  ReprintPage,
} from './desktop-state'

/** 窗口端统一使用具名输入。预加载层同时接收旧版参数，保持已接入的桌面调用可用。 */
type DesktopArgs<Input extends object, Legacy extends unknown[]> = [options: Input] | Legacy

export type ChiyoApi = {
  /**
   * 查看桌面 MCP 的工具数量和最近连接时间。
   * @example await window.chiyo.mcpHealth()
   */
  mcpHealth(): Promise<McpHealth>
  /**
   * 回复文件冲突确认窗口，票据只能用于对应的待处理请求。
   * @example window.chiyo.decideFile(ticket, choice)
   */
  decideFile(ticket: string, choice: import('./file-review').FileDecision): void
  /**
   * 选择并检查 PSD，取消选择时返回 null。
   * @example await window.chiyo.previewPsd()
   */
  previewPsd(): Promise<PsdPreview | null>
  /**
   * 按预览票据和指定的图层处理方式导入 PSD。
   * @example await window.chiyo.importPsd(ticket, 'layers')
   */
  importPsd(ticket: string, mode: 'layers' | 'merged'): Promise<HostState>
  /**
   * 按当前卡片配方排队生成 GPT 图片。
   * @example await window.chiyo.boardRunGptImage(card.id)
   */
  boardRunGptImage(cardId: string): Promise<HostState>
  /**
   * 提交局部修稿并返回供确认的图片数据地址。
   * @example await window.chiyo.repairPreview(request)
   */
  repairPreview(request: import('@/shared/artwork/ink-repair').InkRepair): Promise<string>
  /**
   * 核对修稿任务后将预览贴回工程。
   * @example await window.chiyo.repairApply(jobId)
   */
  repairApply(jobId: string): Promise<HostState>
  /**
   * 取消指定的修稿任务。
   * @example await window.chiyo.repairCancel(jobId)
   */
  repairCancel(jobId: string): Promise<void>
  /**
   * 取消指定 GPT 任务，省略卡片标识时取消全部 GPT 任务。
   * @example await window.chiyo.boardCancelGptImage(card.id)
   */
  boardCancelGptImage(cardId?: string): Promise<HostState>
  /**
   * 按卡片配方将 NovelAI V5 任务加入队列。
   * @example await window.chiyo.boardRunNaiV5(card.id)
   */
  boardRunNaiV5(cardId: string): Promise<HostState>
  /**
   * 取消指定 V5 任务，省略卡片标识时取消全部 V5 任务。
   * @example await window.chiyo.boardCancelNaiV5(card.id)
   */
  boardCancelNaiV5(cardId?: string): Promise<HostState>
  /**
   * 用拖入的文件填充图片节点，未传文件时打开选图窗口。
   * @example await window.chiyo.fillBoardImage(item.id, boardId, file)
   */
  fillBoardImage(itemId: string, boardId?: string, file?: File): Promise<HostState>
  /**
   * 将选择的图片放到画布坐标指定的位置。
   * @example await window.chiyo.importBoardImage(320, 240, boardId)
   */
  importBoardImage(x: number, y: number, boardId?: string): Promise<HostState>
  /**
   * 将技法示例放入指定工程和画布，位置使用画布坐标。
   * @example await window.chiyo.importBoardTechnique({ projectId, techniqueId, x: 0, y: 100, boardId })
   */
  importBoardTechnique(
    ...args: DesktopArgs<
      {
        projectId: string
        techniqueId: string
        x: number
        y: number
        boardId?: string
      },
      [projectId: string, techniqueId: string, x: number, y: number, boardId?: string]
    >
  ): Promise<HostState>
  /**
   * 将拖入文件按画布坐标整组放置，省略画布标识时使用默认画布。
   * @example await window.chiyo.importBoardFiles({ files, x, y, boardId })
   */
  importBoardFiles(
    ...args: DesktopArgs<
      {
        files: File[]
        x: number
        y: number
        boardId?: string
      },
      [files: File[], x: number, y: number, boardId?: string]
    >
  ): Promise<HostState>
  /**
   * 清理未被引用的工作图，返回移除数量和新的工程状态。
   * @example await window.chiyo.pruneUnusedAssets()
   */
  pruneUnusedAssets(): Promise<{ removed: number; state: HostState }>
  /**
   * 读取本机保存的凭据供设置页编辑，避免记录或转发返回值。
   * @example await window.chiyo.aiSettingsSecrets()
   */
  aiSettingsSecrets(): Promise<
    Pick<AiSettings, 'naiToken' | 'apiKey' | 'gptImageApiKey' | 'agentKeys'>
  >
  /**
   * 向当前服务查询可用模型，返回可展示的连接结果。
   * @example await window.chiyo.aiSettingsModels(input)
   */
  aiSettingsModels(input: AiConnectionInput): Promise<AiConnectionResult>
  /**
   * 使用当前配置或尚未保存的输入测试服务连接。
   * @example await window.chiyo.aiSettingsTest({ service: 'nai' })
   */
  aiSettingsTest(input: AiConnectionInput): Promise<AiConnectionResult>
  /**
   * 读取隐藏了密钥的设置摘要。
   * @example await window.chiyo.aiSettingsGet()
   */
  aiSettingsGet(): Promise<AiSettingsPublic>
  /**
   * 保存指定设置，返回可供界面展示的配置。
   * @example await window.chiyo.aiSettingsSave(patch)
   */
  aiSettingsSave(patch: Partial<AiSettings>): Promise<AiSettingsPublic>
  /**
   * 发送画布问题并按请求标识接收回复片段，回调收到 null 时撤回临时回复。
   * @example await window.chiyo.workspaceAgentSend(request, onReply)
   */
  workspaceAgentSend(
    request: import('@/shared/agent/workspace-agent').WorkspaceAgentRequest,
    onReply?: import('@/shared/agent/workspace-agent').WorkspaceReplyListener,
  ): Promise<import('@/shared/agent/workspace-agent').WorkspaceAgentReply>
  /**
   * 中止指定对话请求，保留同一窗口中的其他对话。
   * @example await window.chiyo.workspaceAgentCancel(request.requestId)
   */
  workspaceAgentCancel(id: string): Promise<void>
  /**
   * 读取内置及自定义助理技能，加载失败时可重试。
   * @example await window.chiyo.workspaceSkillsList()
   */
  workspaceSkillsList(): Promise<import('@/shared/agent/workspace-skills').WorkspaceSkill[]>
  /**
   * 保存一条自定义技能并返回保存结果。
   * @example await window.chiyo.workspaceSkillsSave(skill)
   */
  workspaceSkillsSave(
    input: import('@/shared/agent/workspace-skills').WorkspaceSkillInput,
  ): Promise<import('@/shared/agent/workspace-skills').WorkspaceSkill>
  /**
   * 删除指定自定义技能并返回剩余列表。
   * @example await window.chiyo.workspaceSkillsDelete(skill.id)
   */
  workspaceSkillsDelete(
    id: string,
  ): Promise<import('@/shared/agent/workspace-skills').WorkspaceSkill[]>
  /**
   * 从本机文件导入技能，取消时不返回新增标识。
   * @example await window.chiyo.workspaceSkillsImport()
   */
  workspaceSkillsImport(): Promise<{
    skills: import('@/shared/agent/workspace-skills').WorkspaceSkill[]
    importedId?: string
  }>
  /**
   * 选择字体并应用到目标文字图层，提交前核对工程版本。
   * @example await window.chiyo.importFont(page.id, layer.id, revision)
   */
  importFont(pageId: string, layerId: string, revision: number): Promise<HostState>
  /**
   * 导入整页底稿，通过 draftImported 判断是否实际导入。
   * @example await window.chiyo.importDraftPage()
   */
  importDraftPage(): Promise<HostState & { draftImported: boolean }>
  /**
   * 将同一页的批注加入修稿队列。
   * @example await window.chiyo.annotationEnqueue(page.id, [annotation.id])
   */
  annotationEnqueue(pageId: string, annotationIds: string[]): Promise<HostState>
  /**
   * 取消目标批注的修稿任务，不传标识时取消全部。
   * @example await window.chiyo.annotationCancel(annotation.id, page.id)
   */
  annotationCancel(annotationId?: string, pageId?: string): Promise<HostState>
  /**
   * 导出批注修稿资料包，取消时返回 null。
   * @example await window.chiyo.annotationExportPack(page.id, annotation.id)
   */
  annotationExportPack(pageId: string, annotationId: string): Promise<string | null>
  /**
   * 导入批注修稿结果，取消时保留原工程状态。
   * @example await window.chiyo.annotationImportResult(page.id, annotation.id)
   */
  annotationImportResult(pageId: string, annotationId: string): Promise<HostState>
  /**
   * 将画格预览保存为 PNG，取消时返回 null。
   * @example await window.chiyo.exportPanelPng(dataUrl, '第 1 格')
   */
  exportPanelPng(dataUrl: string, defaultName?: string): Promise<string | null>
  /**
   * 报告用户是否正在编辑或拖动，供外部操作判断当前能否写入。
   * @example window.chiyo.setEditing({ isEditing: true })
   */
  setEditing(
    ...args: DesktopArgs<
      {
        isEditing: boolean
      },
      [isEditing: boolean]
    >
  ): void
  /**
   * 报告本会话未应用的文字草稿数量，提交后传入零。
   * @example window.chiyo.setDraftsPending(project.id, session, 0)
   */
  setDraftsPending(projectId: string, session: number, count: number): void
  /**
   * 保存当前会话的文字草稿，以便意外退出后恢复。
   * @example await window.chiyo.cacheDrafts(session, drafts)
   */
  cacheDrafts(session: number, drafts: TextDrafts): Promise<void>
  /**
   * 取得编辑器初始状态，附带属于当前工程的可恢复草稿。
   * @example await window.chiyo.state()
   */
  state(): Promise<HostState & { recoveredDrafts?: TextDrafts }>
  /**
   * 按会话和版本提交编辑动作，使用操作标识识别重复请求。
   * @example await window.chiyo.execute(command)
   */
  execute(request: CommandRequest): Promise<HostState>
  /**
   * 执行新建、打开或保存命令，打开最近工程时传入记录标识。
   * @example await window.chiyo.file('openRecent', entry.id)
   */
  file(
    command: 'new' | 'open' | 'save' | 'saveAs' | 'openRecent',
    recentId?: string,
  ): Promise<HostState & { documentChanged?: boolean }>
  /**
   * 列出最近工程，可选择仅移除一条或清空记录，磁盘工程保持不变。
   * @example await window.chiyo.recentProjects()
   */
  recentProjects(
    action?: { type: 'remove'; id: string } | { type: 'clear' },
  ): Promise<RecentProject[]>
  /**
   * 测量去底人物的可见范围和脚底位置。
   * @example await window.chiyo.measureFigure(asset.id)
   */
  measureFigure(assetId: string): Promise<StandingInk>
  /**
   * 为目标图层保存透明前景，局部越框时将 isPartial 设为 true。
   * @example await window.chiyo.extractForeground({ recipe, revision, pageId, layerId, isPartial: true })
   */
  extractForeground(
    ...args: DesktopArgs<
      {
        recipe: Matte
        revision: number
        pageId: string
        layerId: string
        isPartial?: boolean
      },
      [recipe: Matte, revision: number, pageId: string, layerId: string, isPartial?: boolean]
    >
  ): Promise<{ assetId?: string }>
  /**
   * 按去底配方预览或保存前景，只预览时使用 isSaving 为 false。
   * @example await window.chiyo.foreground({ recipe, revision, isSaving: false })
   */
  foreground(
    ...args: DesktopArgs<
      {
        recipe: Matte
        revision: number
        isSaving: boolean
      },
      [recipe: Matte, revision: number, isSaving: boolean]
    >
  ): Promise<{ url?: string; assetId?: string }>
  /**
   * 从文件选择器批量导入素材，取消选择时没有导入汇总。
   * @example await window.chiyo.importAssets({ kind: 'character' })
   */
  importAssets(
    ...args: DesktopArgs<
      {
        kind: Asset['kind']
        familyId?: string
        role?: Asset['libraryRole']
        originBoardId?: string
      },
      [kind: Asset['kind'], familyId?: string, role?: Asset['libraryRole'], originBoardId?: string]
    >
  ): Promise<HostState & { importSummary?: AssetImportSummary }>
  /**
   * 导出指定图层的选区蒙版，取消时返回 null。
   * @example await window.chiyo.exportMask(layer.id, region.id)
   */
  exportMask(layerId: string, regionId: string): Promise<string | null>
  /**
   * 将整页数据地址保存为 PNG，取消时返回 null。
   * @example await window.chiyo.exportPng(dataUrl)
   */
  exportPng(dataUrl: string): Promise<string | null>
  /**
   * 按指定版本截取构图并存为工作图，省略画格标识时截取整页。
   * @example await window.chiyo.captureComposition({ pageId, revision, view: 'visible' })
   */
  captureComposition(
    ...args: DesktopArgs<
      {
        pageId: string
        revision: number
        panelId?: string
        view?: 'visible' | 'draft' | SampleView
        sample?: SampleRequest
      },
      [
        pageId: string,
        revision: number,
        panelId?: string,
        view?: 'visible' | 'draft' | SampleView,
        sample?: SampleRequest,
      ]
    >
  ): Promise<Asset>
  /**
   * 选择印刷用成稿并检查尺寸，取消时返回 null。
   * @example await window.chiyo.choosePressBook(project.id, revision)
   */
  choosePressBook(projectId: string, revision: number): Promise<PressBook | null>
  /**
   * 按校样票据和毫米制出稿选项导出印刷 PDF，取消时返回 null。
   * @example await window.chiyo.exportPressPdf({ projectId, revision, ticket, options })
   */
  exportPressPdf(
    ...args: DesktopArgs<
      {
        projectId: string
        revision: number
        ticket: string
        options: PrintSettings & { direction?: 'rtl' | 'ltr' }
      },
      [
        projectId: string,
        revision: number,
        ticket: string,
        options: PrintSettings & { direction?: 'rtl' | 'ltr' },
      ]
    >
  ): Promise<string | null>
  /**
   * 将书稿导出为整册文件，取消时返回 null。
   * @example await window.chiyo.exportBook()
   */
  exportBook(): Promise<string | null>
  /**
   * 按指定版本和出稿设置导出正稿，取消时返回 null。
   * @example await window.chiyo.exportManuscript(project.id, revision, settings)
   */
  exportManuscript(
    projectId: string,
    revision: number,
    settings: import('@/shared/export/print-edition').ManuscriptExportSettings,
  ): Promise<string | null>
  /**
   * 根据旧版成稿生成再版文件和逐页差异，取消时返回 null。
   * @example await window.chiyo.exportReprint(project.id, revision)
   */
  exportReprint(
    id: string,
    revision: number,
  ): Promise<{ file: string; pages: ReprintPage[] } | null>
  /**
   * 导出指定页或整册的灰度版本，取消时返回 null。
   * @example await window.chiyo.exportGrayEdition({ projectId, revision, pageId })
   */
  exportGrayEdition(
    ...args: DesktopArgs<
      {
        projectId: string
        revision: number
        pageId?: string
        isFromBook?: boolean
      },
      [projectId: string, revision: number, pageId?: string, isFromBook?: boolean]
    >
  ): Promise<string | null>
  /**
   * 由作者采纳或拒绝指定提案，返回处理后的工程状态。
   * @example await window.chiyo.proposal({ id, isAdoptionRequested: false })
   */
  proposal(
    ...args: DesktopArgs<
      {
        id: string
        isAdoptionRequested: boolean
      },
      [id: string, isAdoptionRequested: boolean]
    >
  ): Promise<HostState>
  /**
   * 订阅工程状态推送，返回解除订阅的函数。
   * @example window.chiyo.onState(receive)
   */
  onState(listener: (state: HostState) => void): () => void
}
