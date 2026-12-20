/** 定义工程会话、桌面命令、文件预览与连接状态在进程之间传递的字段。 */
import type { Project } from '@/shared/schema/project'
import type { Action } from '@/shared/schema/action'

export type AiConnectionInput = {
  /** 要测试的对话配置标识，未指定时使用对应服务的当前设置。 */
  profileId?: string
  /** 要测试的服务商，缺省时沿用配置。 */
  provider?: import('@/shared/agent/chat-profiles').AiProvider
  /** 当前测试的服务类别。 */
  service: 'nai' | 'openai' | 'gpt-image'
  /** 临时输入的 NovelAI 令牌，省略时读取本机设置。 */
  naiToken?: string
  /** 临时输入的 API 密钥，省略时读取本机设置。 */
  apiKey?: string
  /** 目标服务基础地址，缺省时使用该配置已保存的地址。 */
  baseUrl?: string
  /** 本次检查要使用的模型名，缺省时沿用已有设置。 */
  model?: string
  /** 本次测试所用对话模型，缺省时使用配置中的模型。 */
  chatModel?: string
}

export type AiConnectionResult = {
  /** 服务返回的可用模型名称，未取得列表时省略。 */
  models?: string[]
  /** 本次连接检查是否成功。 */
  ok: boolean
  /** 可以向用户展示的检查结果说明。 */
  message: string
  /** 从发起检查到得到结果的时间，单位为毫秒。 */
  latencyMs: number
}

export type Activity = {
  /** 工程活动的唯一标识。 */
  id: string
  /** 活动发生时间，采用 ISO 8601 日期时间格式。 */
  time: string
  /** 发起操作的用户、工具或系统模块。 */
  source: string
  /** 显示在活动记录中的说明。 */
  message: string
  /** 操作当前处于执行、完成、失败或待审核状态。 */
  status: 'running' | 'done' | 'failed' | 'proposal'
  /** 活动对应的工程版本号。 */
  revision: number
}
export type Proposal = {
  /** 待审核方案的唯一标识。 */
  id: string
  /** 方案列表中的标题。 */
  title: string
  /** 提出这些修改的原因。 */
  reason: string
  /** 创建方案时的工程版本，采纳时用来核对内容是否仍然有效。 */
  revision: number
  /** 采纳时按顺序执行的工程动作。 */
  actions: Action[]
  /** 作者对方案的处理状态，新建时为待审核。 */
  status: 'pending' | 'adopted' | 'rejected'
}
export type HostState = {
  /** 本次进程的快照顺序，不写入工程文件。 */
  snapshotSequence?: number
  /** 当前工程会话编号，重新打开同一文件也会变化。 */
  documentSession?: number
  /** 同步前的会话编号，仅在磁盘同步替换时提供。 */
  syncedFromSession?: number
  /** 本次同步说话人样式实际修改的气泡数量，其他操作省略。 */
  updatedBalloons?: number
  /** 当前会话的工程数据快照。 */
  project: Project
  /** 当前工程的操作记录。 */
  activities: Activity[]
  /** 待审及已处理的工作方案。 */
  proposals: Proposal[]
  /** 主进程是否正在执行独占操作。 */
  busy: boolean
  /** 作者是否正在输入或拖动。 */
  editing: boolean
  /** 当前版本是否有可撤销的历史记录。 */
  canUndo: boolean
  /** 撤销后是否还有可重做的动作。 */
  canRedo: boolean
  /** 关联的工程文件路径，新建未保存时为 null。 */
  filePath: string | null
  /** 内存中的工程是否有未保存变更。 */
  dirty: boolean
  /** 已关联工程文件的 SHA-256 摘要，尚未保存时省略。 */
  fileSha256?: string
  /** 需要作者处理的文件状态，无异常时省略。 */
  fileIssue?: {
    /** 是否需要审核磁盘更新，或目标文件当前不可用。 */
    kind: 'review' | 'unavailable'
    /** 面向作者的文件状态说明。 */
    message: string
  }
  /** 文件差异审核内容，当前无需核对时省略。 */
  fileReview?: import('./file-review').FileReview
  /** 尚未应用到工程的文字草稿条数，缺省视为零。 */
  pendingDrafts?: number
  /** 当前进程的运行位置和外部连接设置。 */
  runtime: {
    /** 桌面应用的安装或源码根目录。 */
    root: string
    /** 当前用户的本机数据目录。 */
    dataDirectory: string
    /** 区分开发运行和正式打包运行。 */
    mode: string
    /** 外部客户端可使用的 MCP 配置，采用 JSON 文本。 */
    mcpConfig: string
    /** 仅连接当前桌面实例的配置，未单列时使用通用配置。 */
    mcpInstanceConfig?: string
  }
}
export type CommandRequest = {
  /** 创建请求时的工程会话编号，防止跨文档误写。 */
  documentSession: number
  /** 需要执行的一次工程修改。 */
  action: Action
  /** 命令所基于的工程版本号，过期时拒绝提交。 */
  expectedRevision: number
  /** 本次操作的唯一标识，重发同一操作时保持一致。 */
  operationId: string
}
export type PsdPreview = {
  /** 关联预览和导入的票据。 */
  ticket: string
  /** 用户选中的 PSD 文件名。 */
  name: string
  /** PSD 画布宽度，单位为像素。 */
  width: number
  /** PSD 画布高度，单位为像素。 */
  height: number
  /** 文件物理分辨率，单位为每英寸点数。 */
  dpi: number
  /** 识别出的图层数量。 */
  layerCount: number
  /** 是否支持按图层导入该文件。 */
  canImportLayers: boolean
  /** 按图层归类的导入注意事项，无问题时为空数组。 */
  warnings: {
    /** 存在兼容性问题的图层名称。 */
    name: string
    /** 该图层需要核对的效果和属性。 */
    issues: string[]
  }[]
}

export type RecentProject = {
  /** 最近工程记录标识，打开和移除时使用。 */
  id: string
  /** 工程列表中的作品名。 */
  name: string
  /** 最近一次成功访问的本地工程路径。 */
  path: string
  /** 最近成功打开或保存的 Unix 时间戳，单位为毫秒。 */
  usedAt: number
  /** 记录是否对应当前窗口已打开的工程。 */
  current: boolean
  /** 目标文件在本次检查时是否可访问。 */
  available: boolean
}

export type McpHealth = {
  /** 本机 MCP 服务当前登记的工具数量，启动前为零。 */
  tools: number
  /** 最近初始化时刻，Unix 毫秒时间戳，尚未初始化时省略。 */
  initializedAt?: number
  /** 最近列举工具的时刻，Unix 毫秒时间戳，尚未列举时省略。 */
  listedAt?: number
  /** 最近调用工具的时刻，Unix 毫秒时间戳，尚未调用时省略。 */
  lastCallAt?: number
}
/** 素材独立保存。首个失败用选择顺序定位，避免把完整磁盘路径带到前台或日志。 */
export type AssetImportSummary = {
  /** 已经完整导入的图片数量，初始为零。 */
  imported: number
  /** 导入失败的图片数量，初始为零。 */
  failed: number
  /** 按选择顺序遇到的首个失败，全部成功时省略。 */
  firstFailure?: {
    /** 失败图片在选择列表中的位置，从一开始。 */
    position: number
    /** 可直接显示的失败说明，不包含原始路径和密钥。 */
    message: string
  }
}

export type ReprintPage = {
  /** 新版中的顺序编号，从一开始。 */
  number: number
  /** 新版对应的页面名称。 */
  name: string
  /** 该页在上一版中的顺序编号，从一开始，新增页省略。 */
  previous?: number
  /** 区分沿用原页、修改后重绘和新增页。 */
  result: 'retained' | 'changed' | 'new'
  /** 新旧成稿之间的差异像素数，未比较时为零。 */
  differingPixels: number
}
