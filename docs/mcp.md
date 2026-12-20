# 前台 MCP 契约 v0.6.0

协议入口为 `scripts/mcp-bridge.mjs <bridge.json绝对路径>`，stdio JSON-RPC，一行一条消息。支持 initialize、notifications/initialized、ping、tools/list、tools/call。工具清单给出调用入口和动作类型，复杂参数通过 `chiyo_describe_action` 按需获取。清单与执行校验都从服务端实际定义生成。

| 工具                     | 作用                                                                       |
| ------------------------ | -------------------------------------------------------------------------- |
| chiyo_comic_skills       | 按主题搜索漫画技巧，唯一命中时附 Markdown 全文与关联 ID |
| chiyo_comic_guides       | 查询原有的前后对照，可按唯一条目读取修改前与修改后示例图                   |
| chiyo_get_canvas | 当前画布、选区、镜头、分镜轮廓、图层和可选节点实图 |
| chiyo_describe_action | 读取画布操作和底层动作的参数结构 |
| chiyo_plan_canvas | 预检一批画布操作或提交一份待采纳方案 |
| chiyo_get_context        | 当前工程、revision、素材与生成记录、方案、宿主路径/模式/目录、busy/editing |
| chiyo_sync_project       | 读取当前工程的磁盘更新，或把已核验的整册暂存稿发布到当前原路径并同步窗口 |
| chiyo_save_project       | 保存前台已应用的编辑，检查磁盘文件是否被其他写入者替换 |
| chiyo_view_image         | 真实素材 PNG 与元数据，预览最长边 1600 像素                                |
| chiyo_view_workspace     | 当前 Electron 可见工作区截图                                               |
| chiyo_import_image       | 导入真实本地图片；可传 family_id 创建候选版本                              |
| chiyo_propose            | 基于 expected_revision 验证动作并展示前台方案                              |
| chiyo_adopt_proposal     | 采纳方案，step_delay_ms 为 100–2000，默认 600                              |
| chiyo_frontend_action    | 人工共用的单步动作；需要 revision 和唯一 operation_id                      |
| [页面验收](#页面验收) | 列出各版进度、建单、查看连续页面实图和填写五项结论 |
| [站位图与镜头](#站位图与镜头) | 建站位、改走位、续格、建镜头、调机位、查看 PNG 和分析越轴的 7 个专用工具 |
| chiyo_get_operation      | 读取编辑回执或生成记录；未找到不代表从未执行                               |
| chiyo_export_png / chiyo_export_page | 当前页、指定纸页或单格导出到绝对 PNG 路径，分镜稿可去字，不覆盖已有文件 |
| chiyo_export_mask | 导出局部选区蒙版 |
| chiyo_canvas_drag / chiyo_set_view | 操作当前前台画布、工具和视图 |
| chiyo_close_window | 工程已保存且无输入或未完成任务时关闭窗口 |

## 回执与失败

通过 `tools/list` 读取当前实例的实际参数。业务工具的成功数据在 `content` 中，图片工具也可能返回图片块。若 `tools/call` 返回 `isError: true`，先读取 `structuredContent.code` 判断原因，再用 `structuredContent.message` 向作者说明。兼容客户端可以直接展示文本块。JSON-RPC 层的 `error` 需单独处理。

```json
{
  "isError": true,
  "content": [{ "type": "text", "text": "输入的字段缺失或格式有误，请核对参数。" }],
  "structuredContent": {
    "success": false,
    "code": "INVALID_INPUT",
    "message": "输入的字段缺失或格式有误，请核对参数。"
  }
}
```

| 错误码 | 调用方如何处理 |
| --- | --- |
| `INVALID_INPUT` | 检查工具参数、动作定义与操作编号，同一编号不能改成另一组拖动参数 |
| `PROJECT_CHANGED`、`WORKSPACE_BUSY` | 等待当前编辑或方案结束，重新读取会话、工程版本与目标对象 |
| `FILE_NOT_FOUND`、`FILE_CONFLICT`、`ACCESS_DENIED` | 核对目标与权限，保留已有文件，必要时换一个未使用的导出位置 |
| `DISK_FULL`、`UNSUPPORTED_STORAGE` | 腾出空间或选择支持安全写入的目录，再核对原文件 |
| `ACTION_REJECTED`、`REQUEST_CANCELLED` | 查看当前选择和提示，等作者决定是否继续 |
| `SERVICE_UNAVAILABLE`、`INTERNAL_ERROR` | 核对操作记录和当前作品，避免重复提交结果未知的请求 |

前台显示方案时只预览当前步骤。全部步骤完成后才更新工程版本并纳入一次撤销。演示期间若后台交回新素材，原方案会停止提交并返回 `PROJECT_CHANGED`。请读取新版本并重新核对方案。

## 本机接入与排查

1. 打开千代，在「文件 → MCP 连接」复制 JSON。默认配置可重复使用。需要只连接这一次运行时，选「仅本次启动」。
2. 将 JSON 中的 `mcpServers.chiyo` 合并到受信任的本机客户端。保留客户端已有服务。客户端须支持 stdio 并能启动 Node.js，项目开发环境要求 Node.js 22.12 或更高。仅支持其他配置格式的客户端，请分别填写配置中的 `command` 和两个 `args`。不要分享运行目录中的连接文件。
3. 在客户端连接服务。千代面板显示本次启动以来最近的握手、清单读取或工具调用记录。这些时间说明有过请求，无法证明某个客户端目前仍在线。重启千代后，重新启动客户端的 MCP 连接。旧会话不会自动把未完成的写入送进新实例。
4. 先让客户端调用 `chiyo_get_canvas`，报出画布名称、选中节点、当前编辑格和镜头。空白画布可正常返回空数组。前台停在总览或素材页时，返回画布列表和 `canvas: null`，请在查询中显式选择画布。
5. 开发版在项目根目录运行 `node scripts/mcp-client.mjs --check` 可只读验证握手、ping、工具列表和画布查询。它仅输出连接状态、版本、工具数和视图类型，不保存作品内容。此命令验证本仓库正在运行的桌面端，第三方客户端的权限和配置仍需在对应客户端验证。

如果一直显示尚无客户端握手，核对软件是否打开、客户端能否找到 Node.js、脚本路径是否仍有效。程序文件移动或开发版与发行版切换后重新复制配置。握手后仍没有工具时，重载客户端的工具列表。出现工程或版本冲突时重新读画布，等待人工编辑完成。写入结果未知时先查回执或待审方案，避免重复提交。

该服务连接运行中的桌面工程。可信客户端可能调用写入、导入、导出及保存工具。预检和提交待审方案是可选择的协作流程，已有的直接编辑工具仍然可用。连接配置对话框不会安装或修改其他客户端。

## 和画布 AI 一起做分镜

两端共用画布清单、节点详情、节点预览生成器和画布操作。画布 AI 还接收用户问题、明确引用、聊天记录和本次选用的技能。外部客户端可以自行选择读取的节点，可另读全工程、工作区截图和原始动作参数。工具不会随画布清单附送聊天草稿或最近工程列表。两端获取的数据范围和模型结论仍可能有差别。

| 字段 | 含义 |
| --- | --- |
| `projectId` / `documentSession` / `revision` | 当前工程、打开会话和版本，预检或提交时原样传入对应的 `expected_*` 字段 |
| `canvas.boardId` | 主画布为 `null`，命名画布为 UUID。新接口 `chiyo_get_canvas` 省略 `board_id` 时跟随前台，`chiyo_plan_canvas` 需显式填写。旧场景工具的主画布仍省略此字段 |
| `canvas.selection` / `selectedIds` / `editing` | 主选节点、多选节点、当前编辑节点及其纸页和图层。原始工程中的 `project.selectedId` 是图层 ID |
| `canvas.items[].id` / `pageId` | 画布节点 ID 用于排格、绑定和检查。纸页 ID 用于底层图层编辑或指定导出页 |
| `storyboard` / `panels` | 分镜稿标志和可阅读画格，采用试读顺序。无框格仍有裁切范围 |
| `details[].layers[]` | 图层详情含纸页像素坐标、旋转、父层、可印刷状态及画格的 `paperVertices`。椭圆用框和旋转描述 |
| `storyboardShot` / `shotSubjects` | 3D 镜头的节点 ID 和仅人物选项，以及经该格投影和裁切估算的人物范围。机位预览与格内画幅可不同 |

`chiyo_get_canvas` 携带 `item_ids` 可指定最多 12 个节点，空数组仅取清单。省略时优先给出正在编辑和选中的节点。加 `include_preview: true` 可同时取得最多 4 张预览，`previewIndex` 从 0 对应响应中图片的顺序，非图像节点可能没有预览。页面和素材预览最长边 512 像素。验收请用 `chiyo_review_inspect` 核对更高分辨率的成页。

### 先看参数，再预检，最后提交

`chiyo_describe_action` 省略 `type` 时列出可用类型，传入类型时返回该种操作的参数结构。`family: "canvas"` 对应画布 AI 使用的操作，`family: "action"` 对应底层动作。查询 `board.edit` 后可再按各子步骤的 `type` 查参数。清单仅公布类型和入口，执行时依旧完整校验。能看到动作参数不代表可以代替作者确认底稿。

以下示例中 `call` 负责调用工具并解析成功响应的首个文本块。遇到 `isError` 或 JSON-RPC 错误时立即停止。先读画布并向用户确认目标工程，示例第一段只预检。

```js
const c = await call('chiyo_get_canvas', {})
if (!c.canvas || c.busy || c.editing) throw new Error('请先打开画布或完成手动编辑')
const plan = {
  board_id: c.canvas.boardId,
  expected_project_id: c.projectId,
  expected_session: c.documentSession,
  expected_revision: c.revision,
  operations: [
    { type: 'storyboard.create', title: '车站 · 追问', ref: 'story' },
    { type: 'layout.apply', id: 'story', templateId: 'four-grid', slotRefs: ['a','b','c','d'] },
    { type: 'camera.create', title: '月台的两个人', setup: 'dialogue', ref: 'cam' },
    { type: 'storyboard.bind', id: 'story', panelRefOrId: 'a', cameraId: 'cam', subjectsOnly: true },
    { type: 'shot.set', id: 'story', panelRefOrId: 'a', name: '追问', prompt: '两人面对面。中远景。' },
    { type: 'lettering.place', id: 'story', panelRefOrId: 'a', kind: 'balloon', text: '等等我！', vertical: true }
  ]
}
const preview = await call('chiyo_plan_canvas', plan)
```

预检返回 `steps`、`changed`、`removed` 和 `layerChanges`。预检中的新 ID 只在本次模拟中有效。提交时继续使用同一批内的 `ref`、`slotRefs` 或 `newRef`。下列调用将待采纳方案显示在前台。

```js
const proposal = await call('chiyo_plan_canvas', {
  ...plan, mode: 'propose', title: '新建车站分镜', reason: '先在第一格布置两人和对白，其余三格留空。'
})
```

采纳后重新读取节点 ID 和版本。一次画布操作批次可以整体撤销。预检和提交均不会主动发起付费生图。确认验收结果前使用专门的验收工具看实图。

- `storyboard.create` 新建独立分镜稿。传 `sourceCardId` 只借用来源构图的纸张和格框。新分镜稿不会继承原画稿、对白、审稿结论或镜头绑定。
- `storyboard.bind` 的 `id` 是分镜稿节点，`panelRefOrId` 是画格，`cameraId` 是同画布镜头或 `null`。同一镜头可由作者主动绑定到多个格。
- `storyboard.split` 从纸页左上角计算 `from`、`to`，默认格距 20 像素。较大一格保留原镜头，面积相同按阅读方向决定。设置 `swapShot: true` 等同于按住 Alt 换边。`newRef` 指新生成的格，可以在同一批内继续使用。
- `lettering.place` 在有镜头的分镜格上自动放气泡时，会尝试避开人物与已有对白。手动给定位置、尾尖或跨框意图优先。空间有限时需查看预览调整。
- `chiyo_export_page` 和 `chiyo_export_png` 支持 `page_id` 与可选 `panel_id`。分镜稿可加 `omit_text: true` 隐藏文字层并保留空白气泡，已烘焙到图片像素的文字仍会保留。提供绝对路径和 `expected_revision`，建议同时传 `expected_project_id` 和 `expected_session`。省略 `page_id` 时使用工程活动纸页，可能与画布选中节点不同。

### 保存和同步原工程

单格或少量画布编辑优先用前台工具，操作应用后窗口会立即显示。完成一轮修改时，核对最新上下文再用 `chiyo_save_project` 保存。切页、选择或撤销回保存点不会使画稿变为未保存。

在窗口外制作整册时，先读取 `chiyo_get_context`，记录原路径、工程 ID、会话、版本和 `fileSha256`。在独立的临时目录准备整册，保留原工程 ID、画布、旧构图和素材。不要用脚本直接替换正在打开的原文件。完成后核对前台变化，调用 `chiyo_sync_project`。

| 参数 | 取值 |
| --- | --- |
| `expected_project_id` | 当前上下文的 `project.id` |
| `expected_path` | 当前上下文的 `filePath` 绝对路径 |
| `expected_session` | 当前上下文的 `documentSession` |
| `expected_revision` | 当前上下文的 `project.revision` |
| `source` | 省略时只核对并读取原文件。发布时传入下面三个字段 |
| `source.path` | 已完成的独立暂存稿的绝对 `.chiyo` 路径 |
| `source.sha256` | 暂存稿的 SHA-256，64 位十六进制 |
| `source.base_sha256` | **开始制作时**原文件的 `fileSha256`。不要用后来读取的值强行通过检查 |

调用前核对制作开始时的工程和会话。会话已更换时重新读取原件并确认起点。千代只接受当前基准，或同一次打开、同一路径下最近四次保存前的基准。发布会核对原件、暂存稿、工程身份、素材和字体。

| 回执 | 下一步 |
| --- | --- |
| `changed: true`、`awaitingReview: false` | 原路径和窗口已同步。核对 `dirty: false`、正式页数（含跨页）、素材数和会话。整册发布时 `fileSha256` 应等于暂存稿的指纹。千代在用户数据目录保留最近一次直接发布前的 `previous-publication.chiyo.bak` |
| `awaitingReview: true` | 尚未发布。窗口有本地修改，或作者在制作期间保存过新版本。千代已经接收了暂存稿，作者按 Ctrl+S 可对比、合并或选择整版。保留当前进度，等待作者确认，不要重复提交、代选或调用其他保存命令绕过对比 |
| 仅拉取且 `changed: false` | 没有需要切换的画稿内容，按回执复核当前状态 |

请求超时或前台变化时先查上下文。输入、拖动、待应用文稿、待审方案和进行中的任务会推迟同步。千代在空闲时读取同一工程的外部更新，文件缺失、损坏或属于其他工程时保留窗口。对比保存的选择和备份见[画布制作流程](page-workspaces.md#和-agent-一起改同一份工程)。

### 页面验收

按书稿顺序取单，核对实图后按项写回。验收单关联当前画布的一版构图，不创建连线。换正稿时结论留在原版。

| 工具 | 参数 | 结果 |
| --- | --- | --- |
| `chiyo_review_list` | `board_id?` | 只读。省略列全书，传 `null` 只看主画布，传 UUID 只看指定画布。每版给出页码、采用状态、构图卡片和已有验收单进度。未关联单在 `unlinked` |
| `chiyo_review_create` | `sourceCardId`、`title?`、`x?`、`y?` | 创建五项均未审的验收单。用构图卡片 ID，不用页面 ID |
| `chiyo_review_inspect` | `id`、`edge?`、`linked?` | 只读。传验收单或构图卡片 ID。首块 JSON 含版本、结论、格序、对白和图像顺序。后续各 PNG 对应 `pages` 中实际存在的 `previous`、`current`、`next`，本页最长边默认 1600，邻页至多 960 |
| `chiyo_review_update` | `id`、`checks?`、`sourceCardId?` | 传验收单 ID。只提交变化项，也可给无结论的单据指定构图。写入结果含 `progress` 和最新卡片 `node` |

后三个工具在命名画布上都需传 `board_id`，主画布省略。两项写操作都需传 `expected_revision` 和唯一的 `operation_id`。先查已有单据，避免重复建单。用本轮看图时返回的版本号写入，版本冲突后重新取图。重试同一请求沿用原操作编号。

默认取本版和相邻正稿。若 `chiyo_review_list` 的构图卡片有 `linkedPages`，其中两个页面 ID 依次对应同组联动的前一版面和后一版面。另调一次 `chiyo_review_inspect` 并传 `linked: true` 可以核对[三页连读](page-workspaces.md#三页连读)。返回的 `linked` 为真，`pages` 中逐张标明实际版本和采用状态。缺少明确链接时会报错。此选项只改变看的画稿，写入结论仍针对本页。

`story` 分镜与阅读、`character` 人物与服饰、`space` 场景与方位、`action` 动作与衔接、`expression` 对白与画面。每项只提交一次。状态为 `pass`、`pending` 或 `reject`。只在打回时传非空 `reason`，最多 1000 字。审备选时以 `current` 的实际版本和相邻正稿为准，缺少资料就保留未审。不得改写人工结论。验收不触发生图或选稿。

下面是一份局部更新，假定实图已核对，页面、画布和操作编号由调用方提供。

```js
await call('chiyo_review_update', {
  board_id: card.board_id,
  id: checklist.id,
  expected_revision: report.revision,
  operation_id: crypto.randomUUID(),
  checks: [
    { key: 'story', status: 'pass' },
    { key: 'action', status: 'reject', reason: '第 2 格右手持票，第 3 格变成左手。统一用右手，连读两格核对。' },
  ],
})
```

### 站位图与镜头

先用 `chiyo_get_context` 核对当前工程和 `project.revision`。主画布省略 `board_id`，其他画布传 `project.boards[].id`。一次调用涉及的节点须在同一画布。站位图与镜头都能直接连到 V5 或 GPT，工具不会发起生图。

| 工具 | 关键参数 | 结果 |
| --- | --- | --- |
| `chiyo_blocking_create` | `actors?`、`obstacles?`、`camera?` | 新站位图。省略人物会放入相向双人 |
| `chiyo_blocking_update` | `id` 和要改的字段 | 按人物 `slot`、阻挡物 `id` 局部修改，其余内容保持原样 |
| `chiyo_blocking_continue` | `sourceCardId` 和本格的变化 | 复制布局并保留上一格对照连线，返回新 `id` 和 `movement` |
| `chiyo_camera_create` | `sourceCardId?` 或 `setup?`，可加 `preset`、`lens` | 新镜头。传站位图 ID 跟随其变化，省略时可独立试拍 |
| `chiyo_camera_adjust` | `id` 和 `lens`、`preset`、`sourceCardId` 或 `setup` | 修改部分参数或切换来源，`sourceCardId: null` 解除连线 |
| `chiyo_camera_preview` | `id`、`edge?`、`labels?`、试拍与对照参数 | 只读。首个内容块是 JSON 报告，第二个是 PNG 图像 |
| `chiyo_camera_analyze` | `id`、`compareTo?`、`pair?`、`preset?`、`lens?` | 只读。返回人物位置、视线、遮挡、构图和越轴风险 |

**写入与撤销**

前五个工具每次都要传 `expected_revision` 和唯一的 `operation_id`（UUID）。创建时可以传 `title` 和卡片的画布坐标 `x`、`y`，省略坐标会自动寻找空位。可选的 `targetCardId` 会把结果接到尚未绑定站位的生图卡。创建或编辑与连线一起成功，一次撤销即可恢复。锁定、正在编辑、版本冲突或不合法的连线会阻止整次写入。

回执含节点 `id`、当前 `node`、工程 `revision` 和首次写入的 `applied_revision`。结果未知时用 `chiyo_get_operation` 查 `tool.cardId` 并核对工程。保存于操作记录中的相同请求再次到达会返回 `replayed: true`，不会重新放置或应用增量。节点若已被撤销或删除，回执中 `node` 为 `null`。操作记录有容量上限。

**连续分镜示例**

以下示例使用 JavaScript 表示调用顺序。`call` 代表已有客户端的 `tools/call`，返回首个文本块解析出的 JSON，预览图从原响应的 `content[1].data` 读取。开始前先确认当前项目与用户授权的编辑范围。

```js
let { project } = await call('chiyo_get_context', {})
let revision = project.revision
async function write(name, args) {
  const result = await call(name, {
    ...args,
    operation_id: crypto.randomUUID(),
    expected_revision: revision,
  })
  revision = result.revision
  return result
}

const a = await write('chiyo_blocking_create', {
  title: '01 相遇',
  actors: [
    { slot: 1, name: '林夏', x: 0.3, y: 0.6, face: 2 },
    { slot: 2, name: '迟川', x: 0.7, y: 0.5, face: 1 },
  ],
})
await write('chiyo_blocking_update', {
  id: a.id,
  obstacles: [{ id: 1, kind: 'table', x: 0.41, y: 0.47, width: 0.18, height: 0.14 }],
})
const first = await write('chiyo_camera_create', { sourceCardId: a.id, preset: 'level' })
const b = await write('chiyo_blocking_continue', {
  sourceCardId: a.id, title: '02 转身', actors: [{ slot: 1, x: 0.23, heading: 180 }],
})
const second = await write('chiyo_camera_create', { sourceCardId: b.id })
await call('chiyo_camera_preview', { id: second.id, preset: 'high', edge: 800 })
await write('chiyo_camera_adjust', { id: second.id, preset: 'high', lens: { focalMm: 40 } })
await call('chiyo_camera_analyze', { id: second.id, compareTo: first.id, pair: [1, 2] })
```

**坐标与取景**

- 人物落点和矩形占地使用俯视图坐标，左上角为 (0, 0)，右下角为 (1, 1)。`camera` 为 `bottom/left/top/right`。人物 `slot` 在 1–22 内保持跨格一致，`heading` 从正上方顺时针计 0–359°，`face` 持续朝向另一人物。传 `face: null` 可保留解除跟随时的方向，单设 `heading` 可转向固定角度。
- 障碍物 `id` 为 1–26，对应 A–Z。`kind` 为 `crate/table/counter/wall`。矩形 `x,y` 为左上角，`width,height` 为占地尺寸，`heightCm` 为离地高度。更新或续格时可用 `removeActors`、`removeObstacles` 传要删除的编号数组。
- 独立布局 `setup` 为 `dialogue/single/parallel/depth`。预设 `level/high/low/overhead` 分别平视、俯拍、仰拍、顶拍。`opposite` 绕到对面，双人过肩与同侧反打分别用 `shoulder/reverse`。先应用预设，再覆盖所传的 `lens` 字段。对焦用 `focus` 指定人物编号，传 `null` 恢复全体。
- 只读工具可用镜头 ID 或直接用站位图 ID。用 `preset` 或 `lens` 临时试拍不会改变工程。PNG 最长边 `edge` 支持 160–1600，默认 640，`labels: false` 关闭编号。
- `subjects[].position` 是俯视图落点，`center` 是观众看到的可见轮廓中心。完全遮挡或画外的人物没有 `center`。画面遮挡看 `occludedBy`，人物之间视线被挡看 `sightBlockedBy`。
- 显式 `compareTo` 优先。试拍默认对照原机位。续格镜头自动对照上一格唯一关联的镜头，若有多个则返回 `candidates`。多人场面建议指定 `pair`，缺省取两格共有编号中最小的两位。`axis.crossed` 表示机位是否换到人物轴线另一侧，`axis.screenReversed` 单独表示画面左右是否互换。缺少对照、人物换位导致轴线变化、压线或垂直顶拍时，`crossed` 可为 `null`，原因见 `axis.reason`。

**内置画布 Agent**

编辑模式的 `operations` 支持 `blocking.create`、`blocking.update`、`blocking.continue`、`camera.create` 和 `camera.adjust`。创建时可起批内短名 `ref`，后续用 `id` 或 `sourceCardId` 引用。生图连线用已有的 `reference.bind` 配合 `mode: "blocking"`。整批共用一次撤销。问答和编辑模式都可用 `inspect` 请求 `{"type":"camera.preview","id":"镜头 UUID","preset":"low"}` 或 `{"type":"camera.analyze","id":"镜头 UUID","pair":[1,2]}`。查看和编辑分开返回。

### 漫画技巧

`chiyo_comic_skills` 提供[漫画技巧](comic-skills.md)的统一只读目录，无需工程版本号。传入空对象可以查看六个分类和专题名称。传入 `category` 或 `topic` 缩小范围，`query` 支持用空格组合关键词。结果含总数及摘要，`offset` 从 0 起算，`limit` 默认为 10，可取 1 至 40。

```json
{ "category": "分镜连续性", "topic": "连读与补格", "query": "补格" }
```

用结果里的 ID 单独查询。只有总命中数为 1 时才返回 `markdown` 全文和 `related` 关联 ID。文字版保留图注和参考来源。若条目类型是 `comparison`，也可用同一 ID 调用下方接口查看前后两图。

```json
{ "query": "note-one-moment" }
```

### 前后对照

`chiyo_comic_guides` 只读检索[制作指南](comic-guides.md)，无需工程版本号。第一次查询可用多个词缩小范围。

```json
{ "query": "道具 交接", "group": "动作接触", "limit": 5 }
```

返回总命中数、分类和条目，包含问题、步骤、复核、例外与示例图注。默认返回 5 条，可以取 1 至 40 条。要取图时请用上次返回的唯一标识。

```json
{ "query": "guide-exchange", "images": true }
```

只有总命中数为 1 且显式请求图片时才附修改前、修改后两张 JPEG，每张前面都有文字标签。多条匹配即使设为 `limit=1` 也只返回文字和提示。示例与当前作品分开。审阅实际场景时需要另看作品的画面。

### 工程动作

动作：layer.add/update/remove/order、selection.set、page.add/select/update、project.rename、asset.update、history.undo/redo。图层 ID、素材 ID、页面 ID 和操作 ID 为 UUID。坐标是页面像素；局部重绘区域为原图像素。更新仅包含想改动的字段；裁切 parentId=null 表示解除。

目录动作：`layer.add` 可创建 `kind=group`；`folderId` 表示同页文件夹，省略或 null 为页面根目录。`layer.move {id,targetId,placement}` 的 placement 为 above/below/inside（按前台显示顺序），inside 只能指向文件夹，targetId=null/inside 表示移到根目录最上方。移动文件夹带整个子树；保留画稿坐标与 parentId。`layer.order` 在同级排序。`layer.ungroup {id}` 解除分组并保留内容；`layer.remove` 删除文件夹包含后代，支持撤销。文件夹锁定/显隐向子层传递，不能通过子层动作绕开祖先锁定。layer.update 不接受 folderId，目录变更必须通过 layer.move。

协作流程：先 get_context 核实宿主 → view_image / view_workspace 亲自看图 → propose 展示与观察相符的具体方案 → 在用户任务授权内 adopt → 看执行结果并按新 revision 继续。使用合适延迟让用户能看清操作。不得使用脚本固定回答代替观察。

editing=true 时外部写入拒绝；busy=true 时等当前操作结束。陈旧 revision 拒绝，不能覆盖用户草稿。操作去重有限容量且属于当前打开工程，未知结果先查询、核对状态，不自动重试。导入和导出若连接断开同样先检查实际素材/文件。

跨页粘贴：`layer.paste {sourceProjectId,layers,selectedId}` 将同一工程的一个完整复制快照原子插入当前页，形成一次撤销。layers 中每个图层使用新 UUID，内部 folderId/parentId 指向对应新 UUID；selectedId 必须属于本次插入。引用素材必须存在、目标目录不能锁定、仍受 500 图层上限和全工程编号唯一性约束。复用旧编号会被拒绝。人工的复制缓冲区是 renderer 的临时快照，不写入工程；Agent 从上下文捕获图层后也通过同一 layer.paste 动作提交，预检、采纳与撤销使用同一领域入口。复制文件夹包含完整子树；复制格框包含裁切到它的内容；单独复制裁切内容需一并复制隐藏的格框参照。[图层复制](../src/shared/layer/layer-copy.ts) 提供统一快照与编号重映射逻辑。


### 视图与前台操作

- `chiyo_set_view` 只改当前视图，不新增撤销记录或未保存标记。省略的字段保留原值，视图参数通过整体校验后才应用。
  - `tool` 可选 `select`、`text`、`balloon`、`panel`、`knife`、`layout`、`breakout`、`nodes`、`annotate`、`tone-mask`、`region`、`region-erase`。先在画布打开构图。`layout` 要求分镜稿，`region-erase` 要求选中非反向区域。
  - `leftTab` 可选 `assets`、`layers`、`elements` 或 `library`。`rightTab` 仅接受 `properties`。右下角画布 AI 对话和剧本都不属于这些页签。
  - `zoom` 以倍数计，范围 0.05 到 4。`fit: true` 最后执行适合窗口，优先于同一请求的 `zoom`。`showGuides` 控制构图辅助线。`regionId` 与 `reviewAssetId` 接受相应 UUID，传 `null` 清除选区或关闭比较。
  - 请按清单传入枚举值。`hand`、`edit-frame`、`pen`、`white`、`leftTab: "story"` 和 `rightTab: "agent"` 无法通过视图校验。
- `chiyo_save_project {expected_revision,path?}`：省略 path 保存当前文件，新工程必须给出绝对 .chiyo 路径。不覆盖其他已有文件。共用 ProjectStore.save。
- `chiyo_close_window {expected_revision}`：仅在已保存、非 busy/editing 时正常关闭；延迟关闭前再次检查，不强制退出。
- `chiyo_canvas_drag` 需要 `from`、`to`、`expected_revision` 和 `operation_id`。请先选择工具和目标，调整缩放后用页面像素坐标拖动。可选 `via` 最多 128 个途经点。直线拖动有 16 个移动步骤，有途经点时每段均匀插值。`step_delay_ms` 默认 40 毫秒，允许 20 到 200 毫秒。
  - `shift` 和 `alt` 均为布尔值，默认关闭。切分已关联镜头的格子时传 `alt: true`，等效于手动按住 Alt 换边。批量方案使用 `storyboard.split` 的 `swapShot: true`。
  - 操作经过前台实际指针事件，坐标必须在可见画布内。完成回执包含 `revision` 和可选的 `error`。当前实例保留最近 128 条拖动回执。同一会话重复提交相同编号和相同参数会返回原结果。修改参数复用编号会报错，旧会话编号不能用于新会话。重启后缓存清空。遇到结果未知时先读取工程、活动记录和操作回执。

### 分格与气泡几何

切格使用 `panel.split {pageId?,id,newPanelId,from,to,gap,childIds,keepLettering?,shotTarget?}`。绑定的 3D 镜头只留一份，默认较大格保留，等面积时原 ID 保留。可显式传 `shotTarget: "original"` 或 `"new"`。高层 `storyboard.split` 会按阅读方向规范化切线并分配子层 ID。切线采用页面像素坐标，格距为 0–100 px，支持旋转格框。传入新的格框 UUID 和每个直接裁切子层到新 UUID 的完整映射，包括文字。默认复制裁切内容，适合旧调用方。设 `keepLettering: true` 则每条文字或气泡只保留原对象，按尾尖或中心分配到一格，跨切口时允许出格。新格使用 3–32 个归一化顶点构成凸多边形。锁定、缺映射、裁切文件夹、无效切线或退化多边形会使本次切分失败。

- `board.edit {boardId?,actions}` 支持 1–120 步。可在同一画布内组合多次切格等操作。构图步骤须传 `pageId`，页面必须已放在对应画布。任一步骤失败，整批不写入。
- `board.item.add` 的站位图使用 `kind: "blocking"`，除节点坐标、大小和编号外，还需 `layout: {camera, actors}`。机位为 `bottom`、`left`、`top` 或 `right`。1 至 22 名角色各有唯一的 `slot`（1 至 22）、`name`、俯视图落点 `x` 与 `y`（左上为 0，右下为 1）、`heading`（朝上为 0，顺时针整数角度 0 至 359）。可填 `appearance` 和指向另一角色编号的 `face`。
- `layout.obstacles` 可省略，最多 26 个矩形阻挡物。每个包含唯一整数 `id`（1 至 26 对应 A 至 Z）、`name`（1 至 40 字）、`kind`（`crate`、`table`、`counter` 或 `wall`）、左上角 `x`、`y` 及占地宽深 `width`、`height`。坐标和宽深均按俯视图 0 至 1 归一化，边长至少 0.02，矩形不能出界。另用 `heightCm` 指定离地高度（1 至 400 的整数厘米）。
- 站位图节点可另设 `previous: {sourceCardId}` 指向上一格的站位图，或用 `previous: {snapshot: layout}` 固定上一格。对照依据人物编号、俯视图落点、实际朝向和机位，当前 `layout` 独立编辑。禁止自连和循环。删除来源会固定上一格，`patch.previous: null` 清除对照。生图节点仍只接收自己关联的站位。
- `board.item.update` 可通过 `patch.layout` 替换整张站位图。对 V5 或 GPT 生图节点设置 `patch.blocking` 为 `{sourceCardId}` 跟随站位图或 3D 镜头，设为 `{snapshot: layout}` 固定当前布局（镜头快照另含 `layout.lens`），设为 `null` 恢复原配方。站位连线独立于图片参考。
- 3D 镜头节点 `kind: "camera"` 可独立使用。人物关系 `setup` 支持 `dialogue/single/parallel/depth`，也可通过 `blocking` 连接站位图或固定一份不含镜头的站位快照。按 6 米见方的场地、1.72 米高的简化人物预览遮挡。允许一张站位图连接多个镜头，镜头之间不能相连。
- 示例参数 `lens: {yaw:0,pitch:0,roll:0,focalMm:35,ratio:"16:9",scale:"full",zoom:0.8,panX:0,panY:0}`。环绕角相对站位图机位，俯拍为正、仰拍为负，顶拍为 90°。`focus` 可指定人物编号，缺省为全体。`scale` 支持 `full/medium/close`，画幅支持 16:9、4:3、1:1、3:4、9:16。更新用完整 `patch.lens`。生成时依据可见轮廓投影人物，省略画外或被完全遮挡的匹配角色，保留原配方以便断开后恢复。
- `layer.translate {pageId,id,dx,dy,frameOnly?}` 按页面像素平移。移动画格会带动格内内容，移动文件夹包含其后代。裁切和目录重复引用的对象只移动一次。设 `frameOnly: true` 可只移格框。
- `panel.order {pageId,ids,automatic?}` 按传入的顺序从 1 编号。`automatic: true` 清除指定格的手动编号。锁定格不能改变编号。
- `layer.update` 可更新 `panelStatus` 里的 `layout`、`art` 和 `lettering`。已确认部分的内容变更时，相应标记会转为 false，`pending` 列出待核对部分。确认应来自作者的明确决定。
- 气泡可设 `balloonStyle`、八个 `outline` 节点、最多四条 `tails` 和三个独立排字的 `lobes`。`textPadding` 为像素边距，`autoFit` 自动缩字下限为 8 px。`balanceDialogue` 控制均衡换行与竖排居中。
- 旧工程的笔画 `stroke` 保留 `inkPressure` 数据，每个值为 0–1，与 `points` 一一对应，最多 5000 个。

### 剧本与成页台词

- `story.place-batch {pageId,entries}` 接收 1–500 个 `{layer,link}`。每项必须属于未锁定的有效画格，`link.mode` 为 `literal`，`targetId` 等于新文字或气泡的 ID。原文锚点要能唯一定位，不能重复占用同一句。整行来源可在 `link.scriptSpeaker` 记录剧本说话人，无名句写空字符串。
- `lettering.batch {edits}` 可以混合 `lettering.edit` 和 `story.edit`。后者携带 `pageId`、页名 `name`、修改前的剧本 `before` 和新剧本 `after`。任一原文已变更则不应用整批。单独修改剧本仍可使用 `page.update`。
- `story.reconcile {pageId,edits}` 逐项核对已存在的台词关联。传入 `{id,mode,from}`，其中 `id` 为关联 ID，`from` 为当前剧本中文句的 UTF-16 起点，`mode` 取 `literal` 采用剧本或 `adapt` 保留成页。传 `{id,mode:"unlink"}` 只解除对应。画面关联不在此动作的范围内。
- 以上操作都使用工程的当前 revision。应用前应先核对原文、说话人、可见性和锁定状态。未应用的本机文稿草稿不会出现在工程快照中。


### 画稿选区与版本（v0.5）

画稿的可选 `regions` 最多 32 个。选区 ID 在所属图层内唯一；保存 name、kind（character/prop/background/other）、state、notes、具体素材 referenceIds、points、holes、inverted。points 与 holes 均使用原图归一化坐标，每个多边形最多 512 点，holes 最多 20 个。画稿显示使用居中 cover 裁切，圈选坐标逆变换包括旋转、缩放和裁切偏移。

- `region.set {id,region}` 新建或替换完整选区；`region.remove {id,regionId}` 删除。均检查图层锁定，进入一次撤销。
- `layer.extract {id,regionId,newLayerId}` 创建使用同一素材、带 imageMask 的独立图层，原图保留；不补画被遮挡的背景。已经带 imageMask 的图层须返回原图再提取。
- `image.replace {id,sourceAssetId,assetId}` 原子采用画稿，要求目标当前素材等于 sourceAssetId 且新旧像素尺寸相同。保留坐标、裁切、选区，旧素材进入最多 50 个 imageVersions；恢复版本使用同一动作。
- `chiyo_export_mask {layer_id,region_id,path,expected_revision}` 导出原图尺寸的二值 PNG，白色修改、黑色保护，不覆盖文件。人工入口在选区属性中。
- `chiyo_set_view` 打开候选比较时使用与人工相同的对话框，比较动作不会自动采用候选。
- `chiyo_canvas_drag` 可带 via 页面像素点数组（最多 128），按顺序经过这些点再到 to，可真实操作圈选与挖空。

默认配置使用同一用户目录的 `bridge.json`。每次启动仍提供 `bridge-<pid>.json` 指向单次实例，常用配置无法写入时会回退到该选项。连接在握手后绑定实例，重启后必须重新连接。诊断客户端检查运行实例的项目路径与当前仓库是否一致。

### 分镜和局部贴回

本页剧本属于工程数据。page.update.patch.story 保存本页剧本，layer.update.patch.readingOrder 接受 1 到 500 的整数，null 清除顺序。格框的 prompt 与分镜台本共用。

`image.patch {id, sourceAssetId, assetId, regionId, newLayerId}` 在未锁定的原画稿上方插入独立遮罩图层。候选与源图像素尺寸必须一致，regionId 属于源图层；保留格框裁切、几何和文件夹，一次撤销可移除本次贴回。
图层和文件夹可通过 layer.update.patch.draft 设为草稿。普通 PNG、整册、成页校对和书页缩略图排除草稿。父文件夹或所属格框标为草稿时，内容也继承该属性。「仅可见草稿层」取景保留草稿与其文件夹显隐、透明度和裁切。正式画面可以一直留在画布中供对照。

### 从原画补特写

`region.to-panel {id, sourceAssetId, regionId, panelId, newLayerId}` 从当前页的画稿取出实心正选区域的外接矩形，按比例填满目标格框。新图层保存原素材 ID 和归一化裁切范围，后续选区仍使用原素材坐标。源画稿和目标格须可编辑，支持一次撤销。
