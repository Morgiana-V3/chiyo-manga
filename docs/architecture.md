# 架构

`src/shared/model.ts` 定义工程、素材、图层、生成记录与动作契约；`actions.ts` 是纯领域动作。局部更新的 schema 移除创建默认值，避免属性编辑覆盖未提交字段。

`src/main/project-store.ts` 统一管理工程写入。人工 IPC 和 MCP 共用 revision 检查、锁定规则、操作去重和撤销历史。Renderer 维护工具、视图、未提交的拖动预览与文稿草稿。方案按步骤显示，整体进入一次撤销历史。执行期间阻止其他写入，生成回执和素材不随排版撤销消失。

每次新建或打开文件时，主进程增加 `projectSession` 并通过 `HostState.documentSession` 返回。渲染进程使用工程 ID 和会话号区分同一工程的多次打开。命令队列、剪贴板、缩放、校对状态、试读书签和草稿缓存都按会话隔离。渲染进程提交的动作携带会话号，IPC 拒绝旧窗口状态发来的请求。

`src/main/text-draft-recovery.ts` 在应用数据目录单独维护 `recovery-text.json`。剧本与校对草稿在停止输入约 350 毫秒后写入临时文件再替换。启动读取时校验类型和工程 ID，若正本损坏则尝试临时文件。恢复时跳过已应用的修改，原稿冲突保留给作者核对。该文件不进入归档、撤销历史、MCP 上下文或出稿。正常应用或明确放弃草稿后清除。

图片版本使用独立 ID 和 SHA-256，采用状态不改写已绑定的具体版本。

`.chiyo` 为 ZIP：`project.json` 和 `assets/<uuid>.png`。打开时校验模型、交叉引用与哈希；保存写入临时文件后替换。自动恢复保留上一份 `.bak`，素材库缓存不自动删除用户文件。内存撤销最多 40 步、操作去重最多 512 条、活动最多 200 条、方案最多 30 条。工程最多 100 页、每页 500 对象、1000 素材、500 生成记录；图片最大 30 MB、8000 万像素。

Electron 使用 contextIsolation、sandbox 与窄 preload API。Renderer 无 Node/文件系统能力；图片通过校验 UUID 的 `chiyo://asset/` 读取。MCP 使用本机随机端口和随机 Bearer token，拒绝带 Origin 的请求；stdio 入口从当前实例描述文件读取地址，不在日志中输出 token。描述文件属于本机用户数据，勿共享。

SVG 为画布、效果及文字的统一渲染基础，裁切几何由 `PanelClips.vue` 共享。人工和 MCP 导出共用当前 Renderer 的渲染函数，将素材内嵌后栅格化，主进程写入 PNG 的 DPI。导出移除选框与辅助线。Less 集中定义紧凑工作台布局和状态样式。

图层目录以 `kind=group` 与可选 `folderId` 表达；既有 `parentId` 仍专用于漫画格裁切。工程保留单一扁平存储，`shared/layers.ts` 统一目录查询、继承锁定/显隐和子树排序。存储按从后到前排列，每个文件夹后紧随完整子树，前台列表反向展示同级节点。拖动与属性修改目录均通过 `layer.move`；循环引用、跨页目录和超过深度上限的移动拒绝。旧文件缺少 folderId 时视为根目录。

`LayerArtwork.vue` 递归渲染目录模型，供画布、缩略图与导出共用。文件夹不绘制占位矩形。`shared/layers.ts` 的 `visiblePrintLayers` 统一筛选正稿，画格命中与吸附会排除草稿、零不透明度和上级隐藏。`board/use-board-camera.ts` 管理画布视角和纸面像素倍率，导航不创建内容撤销记录。

`shared/script-entries.ts` 解析每页剧本并保留 UTF-16 偏移。`script-plan.ts` 在可见格内避让已有文字。`shared/script-reconcile.ts` 在预览与提交阶段共用原文对应、角色和重复检查。`shared/panel-review.ts` 比较一次事务前后的分镜、墨稿和嵌字，仅将发生变更的已确认项列入复核。`shared/ink-path.ts` 负责兼容旧工程中的压感笔迹。`board/panel-shots.ts` 计算单格 V5 配方、读序和对白占位。站位编辑器与请求序列化共用 `shared/subject-captions.ts` 的位置计算。

图层复制缓冲区只保存一个脱离工程的临时快照，切换工程或重启清空，不持有第二套可编辑文档；复制不修改 revision、dirty 或撤销栈。`shared/layer-copy.ts` 统一收集目录/裁切依赖并重映射编号，`layer.paste` 经 actions.ts 原子校验和插入，同人工/MCP 共用，一次撤销完整移除。画稿引用复用同工程素材；不宣称跨工程或系统剪贴板互通。


`shared/panel-geometry.ts` 是格框轮廓、旋转坐标变换、凸多边形校验与半平面切分的唯一几何入口。`panel-actions.ts` 原子复制裁切依赖，所有新 ID 由调用方提供，方案预检不会生成另一套编号。画布预览、缩略图、PanelClips 与导出都使用同一几何。`shared/balloon-geometry.ts` 用 MIT 依赖 polygon-clipping 联合主体、连体与曲线尾巴，避免内部描边；新字段均可选，保持旧工程外观。

拖动操作先在渲染进程预览，松手后由 `layer.translate`、`layer.update` 或相应的几何动作提交。等分预览使用与提交相同的 `applyPanelSplit`。`balloon-text.ts` 以实际字体测量排字，`shared/book-checks.ts` 将纸面几何、印刷净裁和原文问题汇总为可定位的书稿提示。

MCP 视图操作调用当前 Renderer 的窄函数与已有 Vue refs。`frontend-input.ts` 只向当前 BrowserWindow 发送鼠标输入，不建立编辑器状态。画布操作回执最多 128 条。所有工程改动最终仍由 ProjectStore 执行。MCP 在加载 Renderer 前建立，使前端加载失败时仍能读取真实工程上下文、保存与正常关闭。


v0.5 的选区是画稿图层中的可选 regions，原图归一化坐标使移动、旋转、缩放与跨页复制不丢绑定。region-actions.ts 提供保存、删除、提取和版本替换的共享领域入口；提取只增加引用原素材的 imageMask 图层。ImageArtwork 与 RegionOverlay 使用相同黑白蒙版语义，画布/缩略图/导出共用实际图像渲染。region-mask.ts 将共享 maskSvg 栅格化为原图尺寸二值 PNG，供前台与 MCP 导出使用。

画稿比较中的并排、滑动、设定对照和选区效果均为只读预览。确认整图替换走 image.replace，局部贴回走 image.patch 新建图层。当前版本与尺寸检查避免陈旧候选覆盖已改动的画稿。regionId 选中状态只在工程/图层身份改变时清除，普通 revision 更新保留选区。生成记录保存蒙版快照、原始回执和原始 PNG。
