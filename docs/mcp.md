# 前台 MCP 契约 v0.5.0

协议入口为 `scripts/mcp-bridge.mjs <bridge.json绝对路径>`，stdio JSON-RPC，一行一条消息；支持 initialize、notifications/initialized、ping、tools/list、tools/call。具体参数 schema 来自 `src/main/mcp.ts`，通过 tools/list 获取，不维护另一套业务模型。

| 工具                     | 作用                                                                       |
| ------------------------ | -------------------------------------------------------------------------- |
| chiyo_get_context        | 当前工程、revision、素材与生成记录、方案、宿主路径/模式/目录、busy/editing |
| chiyo_view_image         | 真实素材 PNG 与元数据，预览最长边 1600 像素                                |
| chiyo_view_workspace     | 当前 Electron 可见工作区截图                                               |
| chiyo_import_image       | 导入真实本地图片；可传 family_id 创建候选版本                              |
| chiyo_propose            | 基于 expected_revision 验证动作并展示前台方案                              |
| chiyo_adopt_proposal     | 采纳方案，step_delay_ms 为 100–2000，默认 600                              |
| chiyo_frontend_action    | 人工共用的单步动作；需要 revision 和唯一 operation_id                      |
| chiyo_get_operation      | 读取编辑回执或生成记录；未找到不代表从未执行                               |
| chiyo_provider_status    | 核实 NovelPrompt 当前开发宿主并查询真实余额                                |
| chiyo_generate           | 单张生成或矩形局部重绘，需已有用户生成授权                                 |
| chiyo_recover_generation | 查询/恢复已有结果，绝不重放生成请求                                        |
| chiyo_export_page        | 当前 revision 页面导出到绝对 PNG 路径，不覆盖已有文件                      |

动作：layer.add/update/remove/order、selection.set、page.add/select/update、project.rename、asset.update、history.undo/redo。图层 ID、素材 ID、页面 ID 和操作 ID 为 UUID。坐标是页面像素；局部重绘区域为原图像素。更新仅包含想改动的字段；裁切 parentId=null 表示解除。

目录动作：`layer.add` 可创建 `kind=group`；`folderId` 表示同页文件夹，省略或 null 为页面根目录。`layer.move {id,targetId,placement}` 的 placement 为 above/below/inside（按前台显示顺序），inside 只能指向文件夹，targetId=null/inside 表示移到根目录最上方。移动文件夹带整个子树；保留画稿坐标与 parentId。`layer.order` 在同级排序。`layer.ungroup {id}` 解除分组并保留内容；`layer.remove` 删除文件夹包含后代，支持撤销。文件夹锁定/显隐向子层传递，不能通过子层动作绕开祖先锁定。layer.update 不接受 folderId，目录变更必须通过 layer.move。

协作流程：先 get_context 核实宿主 → view_image / view_workspace 亲自看图 → propose 展示与观察相符的具体方案 → 在用户任务授权内 adopt → 看执行结果并按新 revision 继续。使用合适延迟让用户能看清操作。不得使用脚本固定回答代替观察。

editing=true 时外部写入拒绝；busy=true 时等当前操作结束。陈旧 revision 拒绝，不能覆盖用户草稿。操作去重有限容量且属于当前打开工程，未知结果先查询、核对状态，不自动重试。导入和导出若连接断开同样先检查实际素材/文件。

referenceIds 只表示 Agent 上下文与素材来源；当前 NovelPrompt 生图 API 不传这些图片。绑定参考后生成必须 acknowledgeTextOnly=true，并明确这不是图像参考控制。sourceAssetId 表示本项目实际生成过的原图；局部重绘会向现有供应商传原图和矩形遮罩。所有生成候选先入库，不自动覆盖画稿。

`isError` 表示工具失败，不能据此假定远端生成未执行。生成 unknown 保留原操作编号；恢复优先读取已落盘回执，否则查询 NovelPrompt get_operation。不能自动恢复的记录保留查询结果供人工核对。

跨页粘贴：`layer.paste {sourceProjectId,layers,selectedId}` 将同一工程的一个完整复制快照原子插入当前页，形成一次撤销。layers 中每个图层使用新 UUID，内部 folderId/parentId 指向对应新 UUID；selectedId 必须属于本次插入。引用素材必须存在、目标目录不能锁定、仍受 500 图层上限和全工程编号唯一性约束。复用旧编号会被拒绝。人工的复制缓冲区是 renderer 的临时快照，不写入工程；Agent 从上下文捕获图层后也通过同一 layer.paste 动作提交，预检、采纳与撤销使用同一领域入口。复制文件夹包含完整子树；复制格框包含裁切到它的内容；单独复制裁切内容需一并复制隐藏的格框参照。`shared/layer-copy.ts` 提供统一快照与编号重映射逻辑。


### 视图与前台操作

- `chiyo_set_view`：tool 为 select/hand/panel/knife/nodes/pen/white；leftTab 为 assets/layers；rightTab 为 properties/generation/agent；zoom 为 0.05–4；fit、showGuides 为布尔值。只修改当前 Vue 视图，不产生撤销或脏标记。
- `chiyo_save_project {expected_revision,path?}`：省略 path 保存当前文件，新工程必须给出绝对 .chiyo 路径。不覆盖其他已有文件。共用 ProjectStore.save。
- `chiyo_close_window {expected_revision}`：仅在已保存、非 busy/editing 时正常关闭；延迟关闭前再次检查，不强制退出。
- `chiyo_canvas_drag {from,to,expected_revision,operation_id,shift?,step_delay_ms?}`：from/to 为页面像素坐标。先选择工具和对象、适合窗口，再按可见几何发起拖动。主进程发送真实 Electron 鼠标事件，经过现有 Vue 指针处理器和业务提交；16 步，默认每步 40 ms。可用于切格、节点、画笔或移动。超出可见画布拒绝。回执包括最终 revision 和可选 error；同一实例保留最近 128 个编号防止重复拖动。未知结果先读取上下文和活动记录，不能自动重试。重启后去重记录不保留。

### 分格与气泡几何

`panel.split {id,newPanelId,from,to,gap,childIds}`：切线采用页面像素坐标，格间距 gap 为 0–100 px，支持旋转格框。newPanelId 是新格框 UUID；childIds 为原裁切内容 ID 到新 UUID 的完整映射。保持原画稿坐标与素材引用，复制裁切内容到第二个格框；一次提交与撤销。锁定格框或裁切内容、缺失映射、切线不相交、退化多边形均拒绝。带裁切的文件夹暂不切分。新形状保存为 shape=polygon、vertices 为 3–32 个归一化顶点；限定凸多边形，节点拖动不得交叉。

气泡 `balloonStyle` 为 oval/organic/thought/shout/whisper/caption；`outline` 为八个归一化轮廓节点；`tails` 最多四条，每条包含归一化 tip、bend 和 width；`lobes` 最多三个，包含归一化 x/y/width/height 与独立 text。可通过 layer.update 编辑，人工控件与 Agent 共用同一动作。画布节点工具 N 编辑轮廓、尾尖、弯曲点和连体位置，K 拖动切格，Shift 限制水平/垂直切线。

`textPadding` 是像素边距；`autoFit` 默认启用，字号下限 8 px。超出空间时保留完整原文，前台提示，导出按气泡轮廓裁切。字体使用当前系统 Microsoft YaHei/sans-serif。旧文件缺少新字段时继续使用旧版气泡与文字渲染，不自动迁移。


### 画稿选区与版本（v0.5）

画稿的可选 `regions` 最多 32 个。选区 ID 在所属图层内唯一；保存 name、kind（character/prop/background/other）、state、notes、具体素材 referenceIds、points、holes、inverted。points 与 holes 均使用原图归一化坐标，每个多边形最多 512 点，holes 最多 20 个。画稿显示使用居中 cover 裁切，圈选坐标逆变换包括旋转、缩放和裁切偏移。

- `region.set {id,region}` 新建或替换完整选区；`region.remove {id,regionId}` 删除。均检查图层锁定，进入一次撤销。
- `layer.extract {id,regionId,newLayerId}` 创建使用同一素材、带 imageMask 的独立图层，原图保留；不补画被遮挡的背景。已经带 imageMask 的图层须返回原图再提取。
- `image.replace {id,sourceAssetId,assetId}` 原子采用画稿，要求目标当前素材等于 sourceAssetId 且新旧像素尺寸相同。保留坐标、裁切、选区，旧素材进入最多 50 个 imageVersions；恢复版本使用同一动作。
- `chiyo_export_mask {layer_id,region_id,path,expected_revision}` 导出原图尺寸的二值 PNG，白色修改、黑色保护，不覆盖文件。人工入口在选区属性中。
- `chiyo_generate.input` 新增 `regionId` 与 `mask`。regionId 必须属于 targetLayerId，并且该画稿引用 sourceAssetId；主进程捕获真实选区快照并合并参考 ID。显式 mask 与 rectangles 互斥，仍仅支持已通过 NovelPrompt 生成的源图。PNG 蒙版保存在 executions/<operation_id>/mask.png，并以 mask_base64 传输给现有 inpaint_image 接口，不依赖两个进程共享路径。参考图片依然不作为条件图像传输。
- `chiyo_set_view` 增加 region/region-erase 工具、regionId（null 清除选中）与 reviewAssetId（null 关闭比较）。候选比较与人工共用同一对话框，不自动采用。
- `chiyo_canvas_drag` 可带 via 页面像素点数组（最多 128），按顺序经过这些点再到 to，可真实操作圈选与挖空。

连接配置采用当前实例的 bridge-<pid>.json，旧 bridge.json 仅作兼容别名。旧文件不可更新不会阻止当前实例启动。诊断客户端优先选择与本仓库路径一致、进程存活的实例描述；启动时不能复用旧描述中的地址。

### 分镜和局部贴回

`chiyo_set_view` 的 leftTab 支持 story。page.update.patch.story 保存本页剧本，layer.update.patch.readingOrder 接受 1 到 500 的整数，null 清除顺序。格框的 prompt 与分镜台本共用。

`image.patch {id, sourceAssetId, assetId, regionId, newLayerId}` 在未锁定的原画稿上方插入独立遮罩图层。候选与源图像素尺寸必须一致，regionId 属于源图层；保留格框裁切、几何和文件夹，一次撤销可移除本次贴回。
### 本机 Qwen 参考图生成

在生图面板将服务选为「本地 ComfyUI · Qwen Image 2.1」，按顺序选取一至两张工程素材，在提示词中用 `<image1>` 和 `<image2>` 指明人物、物体或画风的用途。第一张参考的宽高比决定候选画幅。服务使用本机 127.0.0.1:8188 和已安装的 Qwen Image 2.1 工作流模型。生成结果进入素材库，供比较与采用。

`chiyo_generate.input` 中 provider 为 comfy-qwen 时，referenceIds 保存实际图片的顺序，referenceResolution 指定近似等面积方图的边长（256–1024，32 的倍数，默认 640），steps 和 seed 传给采样器。采样器为 Euler、simple、CFG 1；width/height、version 和 scale 为旧接口字段，在此模式下不参与采样。断开后可使用 chiyo_recover_generation 查询原任务。默认 NovelPrompt 模式仍使用原接口。

### NovelAI 精准参考

在生图服务选择「NovelAI V4.5 · 精准参考」。会话密钥仅保存在千代主进程内存中，退出后清除；也可在面板中主动清除。参考图直接发送至 NovelAI 图像服务。第一张按素材分类选择 character 或 style，第二张按 style 处理。通过 characterStrength、styleStrength 调整各自强度。模式固定为 V4.5 Full。每份参考有额外 Anlas 费用，可展开生成记录查看当次余额变化。保留供应商原始 PNG。账户已扣费但本机未收到图片时，查询原操作不会重新发起生成。

MCP 复用相同服务，provider=nai-precise，referenceIds 指向按顺序选取的工程素材。会话密钥仅通过本地生图面板配置，MCP 参数、工程及操作记录不包含密钥。

精准参考局部重绘使用同一服务，指定 sourceAssetId 和 regionId（同时给出 targetLayerId）、mask 或 rectangles 中的一种选区。referenceIds 明确列出实际发送的参考图。服务将底稿补齐至 64 像素的倍数，按 8 像素单元准备供应商蒙版，返回后只在原始精确选区内合成到原尺寸候选，供应商原始 PNG 同时保留。可选 guideGray 为 0 至 255 的整数，在发送的底稿里用选定灰阶铺出新增物件的轮廓。strength 控制重绘强度。

### 构图生图与草稿层

精准参考模式的 compositionAssetId 指定一张工程素材作为整幅构图底稿，strength 控制重画幅度，compositionNoise 控制附加噪声。生图面板的「按构图生图」可以截取当前页或格框。取景会保存当时的图像版本，返图可与该版本并排比较，再放入目标格。异形格只截取框内，旋转格会转正。长宽比不同的底稿按比例补白。

图层和文件夹可通过 layer.update.patch.draft 设为草稿。普通 PNG、整册、成页校对和书页缩略图排除草稿。父文件夹或所属格框标为草稿时，内容也继承该属性。「仅可见草稿层」取景保留草稿与其文件夹显隐、透明度和裁切。正式画面可以一直留在画布中供对照。

### 双人分镜与站位

在 nai-precise 模式下，subjects 可列出最多六个角色。每项含 prompt、negative、可选的 designId 和可选的 position。position 采用 [列, 行]，两个数均为 1 至 5。角色设计稿用于核对与沿用描述，实际上传的图片由 referenceIds 单独指定。后续分镜可以在生图面板选「沿用上次角色」，再分别修改动作、禁用特征和站位。

### 从原画补特写

`region.to-panel {id, sourceAssetId, regionId, panelId, newLayerId}` 从当前页的画稿取出实心正选区域的外接矩形，按比例填满目标格框。新图层保存原素材 ID 和归一化裁切范围，后续选区仍使用原素材坐标。源画稿和目标格须可编辑，支持一次撤销。
