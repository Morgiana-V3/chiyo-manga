# 架构

## 入口和依赖

| 目录 | 职责与入口 |
| --- | --- |
| [src/shared](../src/shared/model.ts) | `model.ts` 汇总工程数据类型。`schema/project.ts`、`schema/board.ts` 与 `schema/action.ts` 定义存档和操作。`actions.ts` 的 `applyAction` 校验并生成下一份工程 |
| [src/main](../src/main/index.ts) | `index.ts` 创建窗口和服务，注册项目、素材、工作区、生图、导出与 MCP 入口。`config` 管理运行环境、服务地址和容量限制，`lib` 提供文件写入、网络、IPC 和错误处理 |
| [src/preload](../src/preload/desktop-api.ts) | `desktop-api.ts` 将具名选项和兼容签名归一化，`index.ts` 绑定窗口可调用的桥接对象。公开调用和状态分别定义在 `src/shared/desktop/desktop-api.ts`、`src/shared/desktop/desktop-state.ts` |
| [src/renderer/src](../src/renderer/src/page/App.vue) | `page` 组装窗口，`view` 承担业务界面，`component` 放置公共控件。`service`、`store`、`hook` 分别承担操作、状态与生命周期。`lib`、`tool` 和 `style` 放置通用能力、纯工具与公共样式 |

主进程模块按 `project`、`asset`、`canvas`、`generation`、`export`、`settings`、`workspace` 和 `mcp` 分工。其他模块从对应目录的 `index.ts` 访问公开能力。共享层不依赖 Electron 或 Vue 界面。运行 `npm run boundaries:check` 复核分层与依赖环。

## 按功能找源码

先按要改变的行为找场景，再选职责。界面在 `src/renderer/src/view`，组件的交互状态在 `hook`，业务动作在 `service`。能被桌面端和渲染端共同使用的规则放在 `src/shared`，文件与进程操作放在 `src/main/module`。下表列出常见修改的起点。

| 要改的行为 | 界面或交互 | 规则或动作 | 回归用例 |
| --- | --- | --- | --- |
| 画布移动、选择与连线 | [画布手势](../src/renderer/src/hook/board/use-board-gestures.ts) | [节点与连线](../src/renderer/src/service/board/index.ts) | [画布](../tests/board/board-geometry.test.ts) |
| 分镜切格、格距与镜头继承 | [分镜布局](../src/renderer/src/view/storyboard/StoryboardLayout.vue) | [格线调整](../src/renderer/src/service/storyboard/layout-drag.ts) · [切格入口](../src/shared/storyboard/index.ts) | [镜头继承](../tests/storyboard/panel-division.test.ts) |
| 镜头取景与人物调度 | [镜头](../src/renderer/src/view/camera/CameraDialog.vue) · [站位](../src/renderer/src/view/blocking/BlockingDialog.vue) | [取景预览](../src/renderer/src/service/camera/index.ts) | [调度](../tests/camera/scene-blocking.test.ts) |
| 剧本分页和台词放置 | [剧本布局](../src/renderer/src/view/script/ScriptLayoutDialog.vue) | [放置与排字方案](../src/renderer/src/service/script/index.ts) | [剧本](../tests/script/script-plan.test.ts) |
| 气泡、对白与文字校对 | [气泡](../src/renderer/src/view/lettering/BalloonInspector.vue) | [排字](../src/renderer/src/service/lettering/index.ts) | [校对](../tests/lettering/lettering-review.test.ts) |
| 素材导入与画稿取景 | [素材库](../src/renderer/src/view/asset/AssetLibrary.vue) · [取景](../src/renderer/src/view/artwork/ImageFramingDialog.vue) | [导入](../src/main/module/asset/index.ts) · [选区](../src/renderer/src/service/artwork/index.ts) | [取景](../tests/asset/image-framing.test.ts) |
| 画布 AI 与外部 Agent | [画布 AI](../src/renderer/src/view/agent/WorkspaceAgent.vue) | [对话输入](../src/renderer/src/hook/agent/index.ts) · [MCP](../src/main/module/mcp/index.ts) | [外部拖动](../tests/desktop/frontend-input.test.ts) |
| 打开工程、保存、撤销与恢复 | [最近工程](../src/renderer/src/view/workspace/RecentProjectsDialog.vue) | [编辑器入口](../src/renderer/src/service/editor/index.ts) · [工程存储](../src/main/module/project/project-store.ts) | [恢复](../tests/project/project-recovery.test.ts) |
| 书稿预览和导出 | [总览](../src/renderer/src/view/book/ManuscriptOverview.vue) · [导出](../src/renderer/src/view/export/ManuscriptExportDialog.vue) | [整册输出](../src/main/module/export/index.ts) | [出稿](../tests/export/book-export.test.ts) |

### 放置新文件

- 优先复用同一场景的现有目录。普通文件放在场景下，只有一组文件共同承担独立职责时才增加子目录。不要按数量机械拆分，也不预建空目录。
- `view` 按场景归类，直接引用具体的 Vue 文件。有附属类型或逻辑的组件保留同名目录，由组件自己的 `index.ts` 导出。只跨场景复用的业务界面仍归所属场景，通用控件才放 `component`。
- `service` 和 `hook` 的功能通过各自的入口调用。编辑器的 `session.ts`、`command.ts`、`snapshot.ts` 是共同基础。`project` 负责工程读写、素材与导出，`page` 负责选择、图层、画页版本和批注，`feedback` 负责提示、弹窗和审阅。外部统一从 `@/renderer/src/service/editor` 引入。
- `shared` 按场景收纳独立的计算、数据结构和常量，直接引用对应文件。组合动作通过功能入口调用，例如 `@/shared/storyboard`。跨场景使用时不额外复制实现。
- 测试在 `tests/<场景>`，用 `npm test` 递归发现。检查规则在 `scripts/check`，资料同步和文档导出在 `scripts/library`。MCP 桥接脚本维持原启动位置。

## 工程与会话

[ProjectStore](../src/main/module/project/project-store.ts) 持有当前工程。人工 IPC 和 MCP 共用 `execute` 的版本、锁定、操作去重与撤销规则。`adopt` 将方案逐步显示到临时快照，预览沿用已提交的版本号。只有全部步骤通过、工程仍为同一版本且恢复记录写入成功时才整体提交。后台返回新结果时保留新工程并停止旧方案。一次撤销还原整份方案。

[编辑器会话](../src/renderer/src/service/editor/session.ts) 的 `editorSession.receive` 处理主动推送和工程切换。`applyReply` 只接受原会话的编辑结果。同一工程会话先比较工程版本，再比较 `snapshotSequence`，因此迟到的回执不会回退保存、选择或忙碌状态。[命令队列](../src/renderer/src/service/editor/command.ts) 对每次调用分别返回结果，单次失败不阻断后续命令。

每次新建或打开文件时，主进程增加 `projectSession` 并通过 `HostState.documentSession` 返回。渲染进程使用工程 ID 和会话号区分同一工程的多次打开。命令队列、剪贴板、缩放、校对状态、试读书签和草稿缓存都按会话隔离。渲染进程提交的动作携带会话号，IPC 拒绝旧窗口状态发来的请求。

[文字草稿](../src/main/module/project/recovery/text-draft-recovery.ts) 独立保存在应用数据目录的 `recovery-text.json`。停止输入约 350 毫秒后写入同目录的独立临时文件，完成后替换。读取时校验工程 ID 和字段，主记录不可用时尝试旧版固定名称的临时副本。恢复时跳过已应用的改动，保留原稿冲突给作者核对。草稿不进入工程归档、撤销历史、MCP 上下文和导出。正常应用或明确放弃后清除。

[文件写入](../src/main/lib/atomic-file.ts) 用 `atomicFile.replace` 发布可替换的目标，`create` 独占创建外部导出文件。工程恢复记录保留上一份备份。写盘失败时保留原件，清理只针对本次创建的临时文件。界面通知失败不会撤回已写入的素材。桌面导出在 [registerExportRoutes](../src/main/module/export/route.ts) 注册。流式压缩包、离线试读和 PDF 在编码完成后才替换最终文件。

图片版本使用独立 ID 和 SHA-256，采用状态不改写已绑定的具体版本。

`.chiyo` 为 ZIP，包含 `project.json` 和 `assets/<uuid>.png`。打开时校验模型、交叉引用与哈希。保存写入临时文件后替换。自动恢复保留上一份 `.bak`，素材库缓存不自动删除用户文件。内存撤销最多 40 步、操作去重最多 512 条、活动最多 200 条、方案最多 30 条。工程最多 100 张正式页，每个画页版本最多 500 个图层。200 张画布各容纳 300 个节点。含备选在内的画页版本和素材分别最多 60,000 项，生成记录最多 500 条。单张图片最大 30 MiB、8000 万像素。可在 [projectSchema](../src/shared/schema/project.ts)、[validateProject](../src/shared/model.ts) 和 [mediaLimits](../src/main/config/limits.ts) 核对上限。

Electron 使用 contextIsolation、sandbox 与窄 preload API。Renderer 无 Node/文件系统能力。图片通过校验 UUID 的 `chiyo://asset/` 读取。MCP 使用本机随机端口和随机 Bearer token，拒绝带 Origin 的请求。stdio 入口从当前实例描述文件读取地址，不在日志中输出 token。描述文件属于本机用户数据，勿共享。

## 绘制、分镜和导出

[分镜服务](../src/shared/storyboard/index.ts) 将 `previewSplit`、`createSplitAction`、`planPanelDivision` 提供给界面和外部操作。切割点和间距按纸面像素计。切分默认让面积较大的格子继承原镜头，等面积按阅读方向决定。手动按住 Alt、MCP 拖动的 `alt` 以及 `storyboard.split` 的 `swapShot` 都可切换继承侧。无框格仍使用几何边界进行取景和裁切。

[图层可见性](../src/shared/layer/layer-visibility.ts) 统一处理目录和草稿继承，图层列表和气泡尾巴都从这里读取信息。

SVG 为画布、效果及文字的统一渲染基础，裁切几何由 `PanelClips.vue` 共享。人工和 MCP 导出共用当前 Renderer 的渲染函数，将素材内嵌后栅格化，主进程写入 PNG 的 DPI。导出移除选框与辅助线。Less 集中定义紧凑工作台布局和状态样式。

图层目录以 `kind=group` 与可选 `folderId` 表达。既有 `parentId` 仍专用于漫画格裁切。工程保留单一扁平存储，`src/shared/layer/layers.ts` 统一目录查询、继承锁定/显隐和子树排序。存储按从后到前排列，每个文件夹后紧随完整子树，前台列表反向展示同级节点。拖动与属性修改目录均通过 `layer.move`。循环引用、跨页目录和超过深度上限的移动拒绝。旧文件缺少 folderId 时视为根目录。

`LayerArtwork.vue` 递归渲染目录模型，供画布、缩略图与导出共用。文件夹不绘制占位矩形。`src/shared/layer/layers.ts` 的 `visiblePrintLayers` 统一筛选正稿，画格命中与吸附会排除草稿、零不透明度和上级隐藏。`src/renderer/src/hook/board/use-board-camera.ts` 管理画布视角和纸面像素倍率，导航不创建内容撤销记录。

`src/shared/script/script-entries.ts` 解析每页剧本并保留 UTF-16 偏移。`script-plan.ts` 在可见格内避让已有文字。`src/shared/script/script-reconcile.ts` 在预览与提交阶段共用原文对应、角色和重复检查。`src/shared/review/panel-review.ts` 比较一次事务前后的分镜、墨稿和嵌字，仅将发生变更的已确认项列入复核。`src/shared/artwork/ink-path.ts` 负责兼容旧工程中的压感笔迹。`src/renderer/src/service/storyboard/panel-shots.ts` 计算单格 V5 配方、读序和对白占位。站位编辑器与请求序列化共用 `src/shared/agent/subject-captions.ts` 的位置计算。

图层复制缓冲区只保存一个脱离工程的临时快照，切换工程或重启清空，不持有第二套可编辑文档。复制不修改 revision、dirty 或撤销栈。`src/shared/layer/layer-copy.ts` 统一收集目录/裁切依赖并重映射编号，`layer.paste` 经 actions.ts 原子校验和插入，同人工/MCP 共用，一次撤销完整移除。画稿引用复用同工程素材。不宣称跨工程或系统剪贴板互通。

`src/shared/panel/panel-geometry.ts` 是格框轮廓、旋转坐标变换、凸多边形校验与半平面切分的唯一几何入口。`panel-actions.ts` 原子复制裁切依赖，所有新 ID 由调用方提供，方案预检不会生成另一套编号。画布预览、缩略图、PanelClips 与导出都使用同一几何。`src/shared/lettering/balloon-geometry.ts` 用 MIT 依赖 polygon-clipping 联合主体、连体与曲线尾巴，避免内部描边。新字段均可选，保持旧工程外观。

拖动操作先在渲染进程预览，松手后由 `layer.translate`、`layer.update` 或相应的几何动作提交。等分预览使用与提交相同的 `applyPanelSplit`。`balloon-text.ts` 以实际字体测量排字，`src/shared/book/book-checks.ts` 将纸面几何、印刷净裁和原文问题汇总为可定位的书稿提示。

## 画布 AI 与外部操作

[画布模块](../src/main/module/canvas/index.ts) 提供画布摘要、对象词汇、预览、镜头和操作转换。画布 AI 与外部 MCP 使用同一套对象与操作。可以调用的工具、附件与确认入口取决于具体通道。[视图协议](../src/shared/desktop/view.ts) 定义公开参数，[工作台视图](../src/renderer/src/service/workspace/workspace-view.ts) 的 `setView` 在修改前校验工具与上下文。[前台输入](../src/main/module/project/frontend-input.ts) 的 `frontendInput` 向当前窗口发送实际输入，按操作标识、会话与参数核对最近 128 次拖动。

[错误结果](../src/shared/outcome.ts) 将失败表示为 `success: false`、稳定的 `code` 和可展示的 `message`。外部调用参见 [MCP 契约](mcp.md)。主进程只在明确知道请求被拒绝且符合具体接口的重试条件时再次发起对应的生成请求。超时或结果未知时先核对原请求。

选区是画稿图层中的可选 regions，原图归一化坐标使移动、旋转、缩放与跨页复制不丢绑定。region-actions.ts 提供保存、删除、提取和版本替换的共享领域入口。提取只增加引用原素材的 imageMask 图层。ImageArtwork 与 RegionOverlay 使用相同黑白蒙版语义，画布/缩略图/导出共用实际图像渲染。region-mask.ts 将共享 maskSvg 栅格化为原图尺寸二值 PNG，供前台与 MCP 导出使用。

画稿比较中的并排、滑动、设定对照和选区效果均为只读预览。确认整图替换走 image.replace，局部贴回走 image.patch 新建图层。当前版本与尺寸检查避免陈旧候选覆盖已改动的画稿。regionId 选中状态只在工程/图层身份改变时清除，普通 revision 更新保留选区。生成记录保存蒙版快照、原始回执和原始 PNG。
