# 前台 MCP 契约 v0.6.0

协议入口为 `scripts/mcp-bridge.mjs <bridge.json绝对路径>`，stdio JSON-RPC，一行一条消息；支持 initialize、notifications/initialized、ping、tools/list、tools/call。具体参数 schema 来自 `src/main/mcp.ts`，通过 tools/list 获取，不维护另一套业务模型。

| 工具                     | 作用                                                                       |
| ------------------------ | -------------------------------------------------------------------------- |
| chiyo_comic_guides       | 查询漫画制作指南，可按唯一条目读取修改前与修改后示例图                   |
| chiyo_get_context        | 当前工程、revision、素材与生成记录、方案、宿主路径/模式/目录、busy/editing |
| chiyo_view_image         | 真实素材 PNG 与元数据，预览最长边 1600 像素                                |
| chiyo_view_workspace     | 当前 Electron 可见工作区截图                                               |
| chiyo_import_image       | 导入真实本地图片；可传 family_id 创建候选版本                              |
| chiyo_propose            | 基于 expected_revision 验证动作并展示前台方案                              |
| chiyo_adopt_proposal     | 采纳方案，step_delay_ms 为 100–2000，默认 600                              |
| chiyo_frontend_action    | 人工共用的单步动作；需要 revision 和唯一 operation_id                      |
| chiyo_get_operation      | 读取编辑回执或生成记录；未找到不代表从未执行                               |
| chiyo_export_png / chiyo_export_page        | 当前 revision 页面导出到绝对 PNG 路径，不覆盖已有文件                      |

### 漫画制作指南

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

跨页粘贴：`layer.paste {sourceProjectId,layers,selectedId}` 将同一工程的一个完整复制快照原子插入当前页，形成一次撤销。layers 中每个图层使用新 UUID，内部 folderId/parentId 指向对应新 UUID；selectedId 必须属于本次插入。引用素材必须存在、目标目录不能锁定、仍受 500 图层上限和全工程编号唯一性约束。复用旧编号会被拒绝。人工的复制缓冲区是 renderer 的临时快照，不写入工程；Agent 从上下文捕获图层后也通过同一 layer.paste 动作提交，预检、采纳与撤销使用同一领域入口。复制文件夹包含完整子树；复制格框包含裁切到它的内容；单独复制裁切内容需一并复制隐藏的格框参照。`shared/layer-copy.ts` 提供统一快照与编号重映射逻辑。


### 视图与前台操作

- `chiyo_set_view`：tool 为 select/hand/panel/knife/nodes/pen/white；leftTab 为 assets/layers；rightTab 为 properties；zoom 为 0.05–4；fit、showGuides 为布尔值。只修改当前 Vue 视图，不产生撤销或脏标记。
- `chiyo_save_project {expected_revision,path?}`：省略 path 保存当前文件，新工程必须给出绝对 .chiyo 路径。不覆盖其他已有文件。共用 ProjectStore.save。
- `chiyo_close_window {expected_revision}`：仅在已保存、非 busy/editing 时正常关闭；延迟关闭前再次检查，不强制退出。
- `chiyo_canvas_drag {from,to,expected_revision,operation_id,shift?,step_delay_ms?}`：from/to 为页面像素坐标。先选择工具和对象、适合窗口，再按可见几何发起拖动。主进程发送真实 Electron 鼠标事件，经过现有 Vue 指针处理器和业务提交；16 步，默认每步 40 ms。可用于切格、节点或移动。超出可见画布拒绝。回执包括最终 revision 和可选 error；同一实例保留最近 128 个编号防止重复拖动。未知结果先读取上下文和活动记录，不能自动重试。重启后去重记录不保留。

### 分格与气泡几何

切格使用 `panel.split {pageId?,id,newPanelId,from,to,gap,childIds,keepLettering?}`。切线采用页面像素坐标，格距为 0–100 px，支持旋转格框。传入新的格框 UUID 和每个直接裁切子层到新 UUID 的完整映射，包括文字。默认复制裁切内容，适合旧调用方。设 `keepLettering: true` 则每条文字或气泡只保留原对象，按尾尖或中心分配到一格，跨切口时允许出格。新格使用 3–32 个归一化顶点构成凸多边形。锁定、缺映射、裁切文件夹、无效切线或退化多边形会使本次切分失败。

- `board.edit {boardId?,actions}` 支持 1–120 步。可在同一画布内组合多次切格等操作。构图步骤须传 `pageId`，页面必须已放在对应画布。任一步骤失败，整批不写入。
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
- `chiyo_set_view` 增加 region/region-erase 工具、regionId（null 清除选中）与 reviewAssetId（null 关闭比较）。候选比较与人工共用同一对话框，不自动采用。
- `chiyo_canvas_drag` 可带 via 页面像素点数组（最多 128），按顺序经过这些点再到 to，可真实操作圈选与挖空。

连接配置采用当前实例的 bridge-<pid>.json，旧 bridge.json 仅作兼容别名。旧文件不可更新不会阻止当前实例启动。诊断客户端优先选择与本仓库路径一致、进程存活的实例描述；启动时不能复用旧描述中的地址。

### 分镜和局部贴回

`chiyo_set_view` 的 leftTab 支持 story。page.update.patch.story 保存本页剧本，layer.update.patch.readingOrder 接受 1 到 500 的整数，null 清除顺序。格框的 prompt 与分镜台本共用。

`image.patch {id, sourceAssetId, assetId, regionId, newLayerId}` 在未锁定的原画稿上方插入独立遮罩图层。候选与源图像素尺寸必须一致，regionId 属于源图层；保留格框裁切、几何和文件夹，一次撤销可移除本次贴回。
图层和文件夹可通过 layer.update.patch.draft 设为草稿。普通 PNG、整册、成页校对和书页缩略图排除草稿。父文件夹或所属格框标为草稿时，内容也继承该属性。「仅可见草稿层」取景保留草稿与其文件夹显隐、透明度和裁切。正式画面可以一直留在画布中供对照。

### 从原画补特写

`region.to-panel {id, sourceAssetId, regionId, panelId, newLayerId}` 从当前页的画稿取出实心正选区域的外接矩形，按比例填满目标格框。新图层保存原素材 ID 和归一化裁切范围，后续选区仍使用原素材坐标。源画稿和目标格须可编辑，支持一次撤销。
