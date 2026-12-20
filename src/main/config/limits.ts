/** 管理桌面应用的文件、媒体与网络上限，使用二进制字节单位和毫秒。 */

const megabyte = 1024 ** 2
const maxImageBytes = 30 * megabyte
const imageBase64Length = Math.ceil(maxImageBytes / 3) * 4

const fileLimits = {
  /** 最近工程最大记录数，默认保留 10 条。 */
  recentProjects: 10,
  /** 外部工程变化的检测间隔，默认 500 毫秒。 */
  pollMs: 500,
  /** 工程 ZIP 每个成员允许解压的字节数，默认 1 GiB。 */
  archiveMemberBytes: 1024 ** 3,
  /** 单个字体文件字节上限，默认 64 MiB。 */
  fontBytes: 64 * megabyte,
  /** PSD 文件的字节上限，默认 160 MiB。 */
  psdBytes: 160 * megabyte,
  /** PSD 解析内存的字节上限，默认 256 MiB。 */
  psdMemoryBytes: 256 * megabyte,
}

const mediaLimits = {
  /** 单张导入或生成图片允许的字节数，默认 30 MiB。 */
  imageBytes: maxImageBytes,
  /** 兼容现有提示上的 MB 写法，由实际字节上限推导。 */
  imageSizeMb: maxImageBytes / megabyte,
  /** 将单图上限换算为 Base64 文本长度，含末尾补齐。 */
  imageBase64Length,
  /** 为图片之外的 JSON 字段预留 64 KiB。 */
  imageJsonBytes: imageBase64Length + 64 * 1024,
  /** 图片解码上限，默认 8000 万像素。 */
  imagePixels: 80_000_000,
  /** 去底和测量人物的解码上限，默认 1200 万像素。 */
  cutoutPixels: 12_000_000,
  /** V5 原始归档上限，默认 32 MiB。 */
  novelResponseBytes: 32 * megabyte,
  /** Banana 事件流上限，默认 48 MiB。 */
  bananaResponseBytes: 48 * megabyte,
}

const networkLimits = {
  /** 试连和模型查询超时，默认 15 秒。 */
  testMs: 15_000,
  /** 生图和局部修稿超时，默认 4 分钟。 */
  imageMs: 240_000,
  /** 批注修图超时，默认 10 分钟。 */
  annotationMs: 600_000,
  /** 单条非流式对话回包上限，默认 1 MiB。 */
  messageBytes: megabyte,
  /** 单条流式可见文本的长度上限，默认 1048576 个 UTF-16 代码单元。 */
  replyCharacters: 1_048_576,
  /** 对话事件流的字节上限，默认 16 MiB。 */
  replyBytes: 16 * megabyte,
  /** 连接检测回包上限，默认 8 MiB。 */
  modelListBytes: 8 * megabyte,
  /** 失败时最多读取 16 KiB 用于判断服务状态。 */
  diagnosticBytes: 16 * 1024,
  /** 明确被服务拒绝的并发请求至少等待 15 秒。 */
  minRetrySeconds: 15,
  /** 服务要求的重试间隔超过 60 秒时交由作者决定。 */
  maxRetrySeconds: 60,
  /** 按推理级别设定对话超时，单位为毫秒，默认档为 2 分钟。 */
  chatMs: {
    auto: 120_000,
    none: 120_000,
    minimal: 120_000,
    enabled: 240_000,
    low: 180_000,
    medium: 240_000,
    high: 240_000,
    xhigh: 360_000,
    max: 600_000,
    ultra: 600_000,
  },
}

export { fileLimits, mediaLimits, networkLimits, megabyte }
