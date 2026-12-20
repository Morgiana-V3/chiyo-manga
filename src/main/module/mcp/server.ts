/** 管理本地 MCP 会话与工具分派，校验连接、工具输入和工程版本后返回协议结果。 */
import { createServer } from 'node:http'
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { join, isAbsolute, extname } from 'node:path'
import { z } from 'zod'
import sharp from 'sharp'

import { UserIssue } from '@/shared/outcome'
import { environment } from '@/main/config/environment'
import { findGuides, guideGroups, guideReference } from '@/shared/library/comic-guides'
import {
  comicCategories,
  findComicSkills,
  relatedSkills,
  skillMarkdown,
} from '@/shared/library/comic-skills'
import { actionSchema, assetKinds, publicationPages, type McpHealth } from '@/shared/model'
import {
  viewSchema,
  canvasDragSchema,
  type CanvasDrag,
  type ViewOptions,
} from '@/shared/desktop/view'
import { atomicFile } from '@/main/lib/atomic-file'
import { failureService } from '@/main/lib/failure'
import { guideIllustrations } from '@/main/module/canvas'
import { renderRegionMask } from '@/main/module/asset'
import { sameFilePath, type ProjectStore } from '@/main/module/project'

import {
  isSceneTool,
  readOnlySceneTools,
  runSceneTool,
  sceneDescriptions,
  sceneSchemas,
} from './scene-tools'
import {
  isReviewTool,
  reviewSchemas,
  reviewDescriptions,
  readOnlyReviewTools,
  runReviewTool,
} from './review-tools'
import { removeOwnedDescriptor } from './mcp-connection'
import {
  compactAction,
  describeActionSchema,
  getCanvasSchema,
  planCanvasSchema,
  planListing,
  type ReadFocus,
  canvasService,
} from './mcp-canvas'

const exportPngSchema = z.strictObject({
  path: z.string().min(1),
  expected_revision: z.number().int(),
  expected_project_id: z.string().uuid().optional(),
  expected_session: z.number().int().nonnegative().optional(),
  page_id: z.string().uuid().optional().describe('目标纸页 pageId，省略导出活动纸页。'),
  panel_id: z.string().uuid().optional().describe('只导出该页指定画格。'),
  omit_text: z.boolean().optional().describe('分镜稿专用，保留气泡并去掉文字图层和气泡内容。'),
})
const digest = z
  .string()
  .regex(/^[0-9a-f]{64}$/i)
  .toLowerCase()
const schemas = {
  ...sceneSchemas,
  ...reviewSchemas,
  chiyo_export_mask: z.object({
    layer_id: z.string().uuid(),
    region_id: z.string().uuid(),
    path: z.string(),
    expected_revision: z.number().int(),
  }),
  chiyo_canvas_drag: canvasDragSchema,
  chiyo_set_view: viewSchema,
  chiyo_save_project: z.object({
    path: z.string().optional(),
    expected_revision: z.number().int(),
  }),
  chiyo_sync_project: z.strictObject({
    expected_project_id: z.string().uuid(),
    expected_session: z.number().int().nonnegative(),
    expected_revision: z.number().int().nonnegative(),
    expected_path: z.string().min(1),
    source: z
      .strictObject({
        path: z.string().min(1),
        base_sha256: digest,
        sha256: digest,
      })
      .optional(),
  }),
  chiyo_close_window: z.object({ expected_revision: z.number().int() }),
  chiyo_get_context: z.object({}),
  chiyo_get_canvas: getCanvasSchema,
  chiyo_describe_action: describeActionSchema,
  chiyo_plan_canvas: planCanvasSchema,
  chiyo_comic_skills: z.object({
    query: z.string().max(160).default(''),
    category: z.enum(comicCategories.map(({ name }) => name)).optional(),
    topic: z.string().max(60).optional(),
    offset: z.number().int().nonnegative().default(0),
    limit: z.number().int().min(1).max(40).default(10),
  }),
  chiyo_comic_guides: z.object({
    query: z.string().max(160).default(''),
    group: z.enum(guideGroups).optional(),
    limit: z.number().int().min(1).max(40).default(5),
    images: z.boolean().default(false),
  }),
  chiyo_get_operation: z.object({ operation_id: z.string().uuid() }),
  chiyo_export_page: exportPngSchema,
  chiyo_export_png: exportPngSchema,
  chiyo_view_image: z.object({ asset_id: z.string().uuid() }),
  chiyo_view_workspace: z.object({}),
  chiyo_import_image: z.object({
    path: z.string().min(1),
    kind: z.enum(assetKinds),
    name: z.string().max(200).optional(),
    family_id: z.string().uuid().optional(),
    provenance: z.string().max(10000).optional(),
    expected_revision: z.number().int(),
  }),
  chiyo_propose: z.object({
    title: z.string().min(1).max(200),
    reason: z.string().min(1).max(10000),
    expected_revision: z.number().int(),
    actions: z.array(actionSchema).min(1).max(30),
  }),
  chiyo_adopt_proposal: z.object({
    proposal_id: z.string().uuid(),
    step_delay_ms: z.number().int().min(100).max(2000).default(600),
  }),
  chiyo_frontend_action: z.object({
    action: actionSchema,
    expected_revision: z.number().int(),
    operation_id: z.string().uuid(),
    step_delay_ms: z.number().int().min(100).max(2000).default(600),
  }),
}
// 只有 tools/list 使用简要说明，tools/call 始终依据完整输入结构校验。
const listings = {
  ...schemas,
  chiyo_frontend_action: schemas.chiyo_frontend_action.extend({ action: compactAction }),
  chiyo_propose: schemas.chiyo_propose.extend({ actions: z.array(compactAction).min(1).max(30) }),
  chiyo_plan_canvas: planListing,
}
const descriptions: Record<keyof typeof schemas, string> = {
  chiyo_get_canvas:
    '只读，优先读取。与画布 AI 共用当前画布、选区、分镜格序、镜头关系及节点详情。include_preview 可取节点实图。',
  chiyo_describe_action:
    '只读。按需查询操作参数，省略 type 列目录。family=canvas 供 chiyo_plan_canvas，family=action 供 chiyo_frontend_action 和 chiyo_propose。',
  chiyo_plan_canvas:
    '用画布 AI 的操作预检整批修改，或显式 mode=propose 提交前台待采纳方案。先 get_canvas 核对工程、会话、版本及画布，参数用 chiyo_describe_action 查询。',
  ...sceneDescriptions,
  ...reviewDescriptions,
  chiyo_export_mask:
    '导出指定画稿选区的真实原图尺寸黑白 PNG 蒙版（白色修改，黑色保留），不覆盖已有文件。',
  chiyo_canvas_drag:
    '在当前真实画布执行可见鼠标拖动。from/to 是页面像素坐标，必须位于可见工作区；先选择工具和对象。走人工指针处理器，operation_id 去重。不接受屏幕外坐标。',
  chiyo_set_view: '切换当前前台工具、侧栏、缩放和辅助线，与人工共享视图，不改变工程。',
  chiyo_save_project:
    '保存当前工程。无 path 时保存原文件；新路径须为绝对 .chiyo，拒绝覆盖其他文件。',
  chiyo_sync_project:
    '同步当前已打开的 .chiyo。省略 source 只重读原路径。发布整册时传独立暂存工程的绝对路径、sha256 和制作前上下文的 fileSha256 作为 base_sha256。先核对工程 ID、文件路径、documentSession 和 revision。双方都改过时暂存待用户对比，awaitingReview=true 时未发布，禁止覆盖或重复提交。',
  chiyo_close_window: '仅当工程已保存、无输入或任务时正常关闭当前窗口。',
  chiyo_export_png:
    '导出指定纸页或单格的 PNG，分镜稿可用 omit_text 去字。省略 page_id 使用活动纸页。',
  chiyo_export_page:
    '按 page_id 和可选 panel_id 导出 PNG。提供全新的绝对 .png 路径。分镜稿可用 omit_text 输出空白气泡。省略 page_id 使用活动纸页。',
  chiyo_get_operation: '按操作编号读取编辑回执或生成记录。未知结果先查询，禁止盲目重试。',
  chiyo_comic_skills:
    '只读检索漫画技巧。空查询返回主题目录及首批摘要，可按分类、专题、关键词或条目 ID 查找。唯一命中时附 Markdown 全文和关联条目 ID。',
  chiyo_comic_guides:
    '只读查询漫画制作指南，按关键词或条目 ID 搜索。返回检查步骤、适用条件和改法。需要对照图时用唯一 ID 并设 images 为 true。示例不代表当前工程。',
  chiyo_get_context:
    '读取当前真实宿主、页面、图层、素材版本、方案和操作记录。开始前核实项目路径、运行模式和数据目录。',
  chiyo_view_image:
    '查看实际素材图片（最长边 1600px），包含素材身份和版本。生成参考以实际图片为准。',
  chiyo_view_workspace: '截图当前可见的 Electron 漫画工作区，检查真实布局和执行结果。',
  chiyo_import_image:
    '将本地真实 PNG/JPEG/WebP 导入当前项目素材库。family_id 可为同系列任一素材编号，新图作为候选版本，不自动替换采用稿。外部生成请记录 provenance，包括供应商、操作编号、参考与费用。',
  chiyo_propose:
    '用 chiyo_describe_action 查询参数。把编辑方案展示到前台协作面板。先实际看图，再提出具体方案。动作必须基于当前 revision；不能改变蓝本或假称生成。',
  chiyo_adopt_proposal:
    '在已有用户任务授权下采纳待执行方案，前台逐步可见。执行期间锁定人工写入；完成后可整组撤销。',
  chiyo_frontend_action:
    '用 chiyo_describe_action 查询参数。执行一个前台可见编辑动作，与人工共用业务动作和撤销。使用唯一 operation_id 防止重复写入；未知结果先查上下文。',
}
type Rpc = {
  id?: string | number
  method: string
  params?: { name?: string; arguments?: unknown; protocolVersion?: string }
}

/**
 * 启动本机 MCP 服务，将画布、工程、取景和验收操作交给桌面应用执行。
 * @example const server = await startMcp(options)
 */
export const startMcp = async ({
  store,
  screenshot,
  show,
  renderPage,
  setView,
  closeWindow,
  dragCanvas,
  referenceDirectory,
  readFocus = async () => undefined,
  health = { tools: 0 },
}: {
  store: ProjectStore
  screenshot: () => Promise<Buffer>
  show: () => void
  renderPage: (pageId?: string, panelId?: string, omitText?: boolean) => Promise<string>
  setView: (options: ViewOptions) => Promise<unknown>
  closeWindow: () => void
  dragCanvas: (request: CanvasDrag) => Promise<unknown>
  referenceDirectory: string
  readFocus?: ReadFocus
  health?: McpHealth
}): Promise<() => void> => {
  const token = randomBytes(32).toString('hex')
  health.tools = Object.keys(schemas).length
  const server = createServer(async (request, response) => {
    if (
      request.method !== 'POST' ||
      request.url !== '/rpc' ||
      request.headers.authorization !== `Bearer ${token}` ||
      request.headers.origin
    ) {
      response.writeHead(403).end('Forbidden')
      return
    }
    let rpc: Rpc | undefined
    try {
      request.setEncoding('utf8')
      let body = ''
      let bytes = 0
      for await (const chunk of request) {
        bytes += Buffer.byteLength(chunk)
        if (bytes > 2 * 1024 * 1024) {
          throw new UserIssue('请求过大', 'INVALID_INPUT')
        }
        body += chunk
      }
      rpc = JSON.parse(body) as Rpc
      let result: unknown
      if (rpc.method === 'initialize') {
        health.initializedAt = Date.now()
        const supported = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']
        const requested = rpc.params?.protocolVersion ?? ''
        result = {
          protocolVersion: supported.includes(requested) ? requested : supported[0],
          capabilities: { tools: {} },
          serverInfo: { name: 'chiyo-manga', version: environment.version },
          instructions:
            '所有工具连接当前桌面实例。先 chiyo_get_canvas 核实画布、选区与版本，可附预览。需要全工程时读 chiyo_get_context。先用 chiyo_describe_action 查参数，画布操作优先 chiyo_plan_canvas 预检。编辑方案须前台可见。素材引用不等于已传给生图服务；外部生成必须如实记录输入参考与来源。未知写入不重试，先查询操作记录。',
        }
      } else if (rpc.method.startsWith('notifications/')) {
        response.writeHead(204).end()
        return
      } else if (rpc.method === 'ping') {
        result = {}
      } else if (rpc.method === 'tools/list') {
        health.listedAt = Date.now()
        result = {
          tools: Object.entries(listings).map(([name, schema]) => ({
            name,
            description: descriptions[name as keyof typeof schemas],
            inputSchema: z.toJSONSchema(schema, { io: 'input' }),
            annotations: {
              readOnlyHint: [
                ...readOnlySceneTools,
                ...readOnlyReviewTools,
                'chiyo_get_context',
                'chiyo_get_operation',
                'chiyo_get_canvas',
                'chiyo_describe_action',
                'chiyo_comic_skills',
                'chiyo_comic_guides',
                'chiyo_view_image',
                'chiyo_view_workspace',
              ].includes(name),
              openWorldHint: false,
            },
          })),
        }
      } else if (rpc.method === 'tools/call') {
        try {
          const name = rpc.params?.name as keyof typeof schemas
          const schema = schemas[name]
          if (!Object.hasOwn(schemas, name) || !schema) {
            throw new UserIssue('未知工具', 'INVALID_INPUT')
          }
          if (!isSceneTool(name) && !isReviewTool(name)) {
            schema.parse(rpc.params?.arguments ?? {})
          }
          health.lastCallAt = Date.now()
          const args = rpc.params?.arguments ?? {}
          if (
            store.isEditing &&
            [
              'chiyo_export_mask',
              'chiyo_set_view',
              'chiyo_save_project',
              'chiyo_sync_project',
              'chiyo_close_window',
              'chiyo_export_png',
              'chiyo_export_page',
              'chiyo_import_image',
              'chiyo_propose',
              'chiyo_plan_canvas',
              'chiyo_adopt_proposal',
              'chiyo_frontend_action',
            ].includes(name)
          ) {
            throw new UserIssue(
              '用户正在输入或拖动画布，请等待编辑结束后读取新上下文',
              'WORKSPACE_BUSY',
            )
          }
          let output: unknown
          if (isReviewTool(name)) {
            result = await runReviewTool({ store, name, args, show, render: renderPage })
          } else if (isSceneTool(name)) {
            result = await runSceneTool({ store, name, args, show })
          } else if (name === 'chiyo_export_mask') {
            const parsed = schemas.chiyo_export_mask.parse(args)
            if (store.isBusy || parsed.expected_revision !== store.project.revision) {
              throw new UserIssue('页面已经变化', 'PROJECT_CHANGED')
            }
            const layer = store.project.pages
              .flatMap((page) => page.layers)
              .find((entry) => entry.id === parsed.layer_id)
            const region = layer?.regions?.find((entry) => entry.id === parsed.region_id)
            const asset = store.project.assets.find((entry) => entry.id === layer?.assetId)
            if (
              !region ||
              !asset ||
              !isAbsolute(parsed.path) ||
              extname(parsed.path).toLowerCase() !== '.png'
            ) {
              throw new UserIssue('选区不存在或路径不是绝对 PNG 路径')
            }
            const png = await renderRegionMask(region, asset.width, asset.height)
            if (
              store.isBusy ||
              store.isEditing ||
              parsed.expected_revision !== store.project.revision
            ) {
              throw new UserIssue('页面已经变化', 'PROJECT_CHANGED')
            }
            atomicFile.create(parsed.path, png)
            output = {
              path: parsed.path,
              width: asset.width,
              height: asset.height,
              revision: parsed.expected_revision,
            }
          } else if (name === 'chiyo_canvas_drag') {
            output = await dragCanvas(canvasDragSchema.parse(args))
          } else if (name === 'chiyo_set_view') {
            if (store.isBusy) {
              throw new UserIssue('正在执行，请稍后切换视图', 'WORKSPACE_BUSY')
            }
            show()
            output = await setView(schemas.chiyo_set_view.parse(args))
          } else if (name === 'chiyo_sync_project') {
            const parsed = schemas.chiyo_sync_project.parse(args)
            if (
              store.isBusy ||
              store.isEditing ||
              store.pendingDrafts ||
              (store.isDirty && !parsed.source) ||
              parsed.expected_project_id !== store.project.id ||
              parsed.expected_session !== store.projectSession ||
              parsed.expected_revision !== store.project.revision ||
              !isAbsolute(parsed.expected_path) ||
              !sameFilePath(store.filePath, parsed.expected_path)
            ) {
              throw new UserIssue(
                '当前工程已变化、有未保存修改或仍在编辑，请先核对最新上下文',
                'PROJECT_CHANGED',
              )
            }
            const hasChanged = parsed.source ? store.sync.publish(parsed.source) : store.sync.pull()
            output = {
              changed: hasChanged,
              awaitingReview: Boolean(store.sync.pending),
              projectId: store.project.id,
              documentSession: store.projectSession,
              revision: store.project.revision,
              filePath: store.filePath,
              fileSha256: store.sync.sha256,
              dirty: store.isDirty,
              publishedPages: publicationPages(store.project).at(-1)?.end ?? 0,
              assets: store.project.assets.length,
            }
          } else if (name === 'chiyo_save_project') {
            const parsed = schemas.chiyo_save_project.parse(args)
            if (store.sync.pending) {
              throw new UserIssue('请先在千代的保存弹窗中对比双方修改')
            }
            if (
              store.isBusy ||
              store.pendingDrafts ||
              parsed.expected_revision !== store.project.revision
            ) {
              throw new UserIssue('工程已变化或正在执行', 'PROJECT_CHANGED')
            }
            const path = parsed.path ?? store.filePath
            if (!path || !isAbsolute(path) || extname(path).toLowerCase() !== '.chiyo') {
              throw new UserIssue('需要绝对 .chiyo 路径', 'INVALID_INPUT')
            }
            if (existsSync(path) && !sameFilePath(store.filePath, path)) {
              throw new UserIssue('不覆盖其他已有工程', 'FILE_CONFLICT')
            }
            await store.save(path)
            store.notify()
            output = {
              path,
              revision: store.project.revision,
              dirty: store.isDirty,
              fileSha256: store.sync.sha256,
            }
          } else if (name === 'chiyo_close_window') {
            const parsed = schemas.chiyo_close_window.parse(args)
            if (
              store.isBusy ||
              store.sync.pending ||
              store.pendingDrafts ||
              store.isDirty ||
              parsed.expected_revision !== store.project.revision
            ) {
              throw new UserIssue('请先保存工程并等待任务结束')
            }
            output = { closing: true }
            setTimeout(closeWindow, 100)
          } else if (name === 'chiyo_export_page' || name === 'chiyo_export_png') {
            const parsed = schemas.chiyo_export_page.parse(args)
            if (!isAbsolute(parsed.path) || extname(parsed.path).toLowerCase() !== '.png') {
              throw new UserIssue('需要绝对 PNG 路径', 'INVALID_INPUT')
            }
            const session = store.projectSession
            if (
              store.isBusy ||
              parsed.expected_revision !== store.project.revision ||
              (parsed.expected_project_id !== undefined &&
                parsed.expected_project_id !== store.project.id) ||
              (parsed.expected_session !== undefined && parsed.expected_session !== session)
            ) {
              throw new UserIssue('页面、工程或会话已变化，或正在执行', 'PROJECT_CHANGED')
            }
            const page = store.project.pages.find(
              (p) => p.id === (parsed.page_id ?? store.project.activePageId),
            )
            if (!page) {
              throw new UserIssue('目标纸页不存在，请传入分镜节点的 pageId')
            }
            if (
              parsed.panel_id &&
              !page.layers.some((l) => l.kind === 'panel' && l.id === parsed.panel_id)
            ) {
              throw new UserIssue('目标画格不在指定纸页')
            }
            if (parsed.omit_text && !page.storyboard) {
              throw new UserIssue('仅分镜稿可去字导出')
            }
            store.isBusy = true
            store.notify()
            try {
              show()
              const png = await renderPage(page.id, parsed.panel_id, parsed.omit_text)
              if (!png.startsWith('data:image/png;base64,')) {
                throw new UserIssue('前台尚未生成 PNG')
              }
              const { data, info } = await sharp(Buffer.from(png.split(',')[1], 'base64'))
                .withMetadata({ density: page.dpi })
                .png()
                .toBuffer({ resolveWithObject: true })
              if (
                session !== store.projectSession ||
                store.project.revision !== parsed.expected_revision
              ) {
                throw new UserIssue('导出期间工程已变化，请重新读取画布', 'PROJECT_CHANGED')
              }
              if (!parsed.panel_id && (info.width !== page.width || info.height !== page.height)) {
                throw new UserIssue('导出尺寸与目标纸页不一致')
              }
              atomicFile.create(parsed.path, data)
              store.log('外部 Agent', `导出 PNG：${parsed.path}`)
              store.persist()
              output = {
                path: parsed.path,
                revision: store.project.revision,
                pageId: page.id,
                panelId: parsed.panel_id,
                omitText: !!parsed.omit_text,
                width: info.width,
                height: info.height,
                dpi: page.dpi,
              }
            } finally {
              store.isBusy = false
              store.notify()
            }
          } else if (name === 'chiyo_get_operation') {
            const id = schemas.chiyo_get_operation.parse(args).operation_id
            output = store.operations.get(id) ??
              store.project.generations.find((entry) => entry.id === id) ?? { status: 'not_found' }
          } else if (name === 'chiyo_get_canvas') {
            result = await canvasService.getCanvas({
              store,
              query: schemas.chiyo_get_canvas.parse(args),
              readFocus,
              renderPage,
            })
          } else if (name === 'chiyo_describe_action') {
            output = canvasService.describeAction(schemas.chiyo_describe_action.parse(args))
          } else if (name === 'chiyo_plan_canvas') {
            output = canvasService.planCanvas(store, schemas.chiyo_plan_canvas.parse(args), show)
          } else if (name === 'chiyo_get_context') {
            output = store.state()
          } else if (name === 'chiyo_comic_skills') {
            const { query, category, topic, offset, limit } = schemas.chiyo_comic_skills.parse(args)
            const skills = findComicSkills(query, category, topic)
            output = {
              categories: comicCategories,
              total: skills.length,
              items: skills.slice(offset, offset + limit).map((skill) => ({
                id: skill.id,
                name: skill.name,
                category: skill.category,
                topic: skill.topic,
                summary: skill.summary,
                kind: skill.kind,
                ...(skills.length === 1
                  ? {
                      markdown: skillMarkdown(skill),
                      related: relatedSkills(skill).map((item) => item.id),
                    }
                  : {}),
              })),
            }
          } else if (name === 'chiyo_comic_guides') {
            const { query, group, limit, images: isImages } = schemas.chiyo_comic_guides.parse(args)
            const guides = findGuides(query, group)
            const hasImages = isImages && guides.length === 1
            output = {
              total: guides.length,
              groups: guideGroups,
              items: guides.slice(0, limit).map(guideReference),
              ...(isImages && !hasImages
                ? { hint: '请用条目 ID 确定一条指南后获取两张对照图' }
                : {}),
            }
            if (hasImages) {
              const pair = await guideIllustrations(referenceDirectory, guides[0])
              result = {
                content: [
                  { type: 'text', text: JSON.stringify(output) },
                  ...pair.flatMap(({ label, data }) => [
                    { type: 'text', text: label },
                    { type: 'image', mimeType: 'image/jpeg', data },
                  ]),
                ],
              }
            }
          } else if (name === 'chiyo_view_image') {
            const parsed = schemas.chiyo_view_image.parse(args)
            const data = await sharp(store.assetPath(parsed.asset_id))
              .resize(1600, 1600, { fit: 'inside', withoutEnlargement: true })
              .png()
              .toBuffer()
            result = {
              content: [
                { type: 'image', mimeType: 'image/png', data: data.toString('base64') },
                {
                  type: 'text',
                  text: JSON.stringify(
                    store.project.assets.find((asset) => asset.id === parsed.asset_id),
                  ),
                },
              ],
            }
          } else if (name === 'chiyo_view_workspace') {
            show()
            result = {
              content: [
                {
                  type: 'image',
                  mimeType: 'image/png',
                  data: (await screenshot()).toString('base64'),
                },
              ],
            }
          } else if (name === 'chiyo_import_image') {
            const parsed = schemas.chiyo_import_image.parse(args)
            if (store.isBusy || parsed.expected_revision !== store.project.revision) {
              throw new UserIssue('页面已变化或正在执行，请重新读取上下文', 'PROJECT_CHANGED')
            }
            store.isBusy = true
            store.notify()
            try {
              output = await store.importImage(parsed.path, parsed.kind, {
                name: parsed.name,
                familyId: parsed.family_id,
                provenance: parsed.provenance,
              })
            } finally {
              store.isBusy = false
              store.notify()
            }
            show()
          } else if (name === 'chiyo_propose') {
            const parsed = schemas.chiyo_propose.parse(args)
            output = store.propose({
              title: parsed.title,
              reason: parsed.reason,
              actions: parsed.actions,
              revision: parsed.expected_revision,
            })
            show()
          } else if (name === 'chiyo_adopt_proposal') {
            const parsed = schemas.chiyo_adopt_proposal.parse(args)
            show()
            output = await store.adopt({
              id: parsed.proposal_id,
              isAdoptionRequested: true,
              delayMs: parsed.step_delay_ms,
            })
          } else if (name === 'chiyo_frontend_action') {
            const parsed = schemas.chiyo_frontend_action.parse(args)
            show()
            output = store.execute({
              input: parsed.action,
              expectedRevision: parsed.expected_revision,
              operationId: parsed.operation_id,
              source: '外部 Agent',
            })
            await new Promise((resolve) => setTimeout(resolve, parsed.step_delay_ms))
          }
          if (!result) {
            // 模型几何留在本机。外部助手通过场景编号和 chiyo_camera_preview 的渲染结果安排机位。
            result = {
              content: [
                {
                  type: 'text',
                  text: JSON.stringify(output, (key, value) =>
                    key === 'stageModels' && Array.isArray(value)
                      ? value.map(({ id, name }) => ({ id, name }))
                      : value,
                  ),
                },
              ],
            }
          }
        } catch (error) {
          const tool = rpc.params?.name
          const operation =
            typeof tool === 'string' && Object.hasOwn(schemas, tool) ? tool : 'tools/call'
          const failure = failureService.report(operation, error)
          result = {
            isError: true,
            content: [{ type: 'text', text: failure.message }],
            structuredContent: failure,
          }
        }
      } else {
        response.setHeader('Content-Type', 'application/json')
        response.end(
          JSON.stringify({
            jsonrpc: '2.0',
            id: rpc.id ?? null,
            error: { code: -32601, message: 'Method not found' },
          }),
        )
        return
      }
      response.setHeader('Content-Type', 'application/json')
      response.end(JSON.stringify({ jsonrpc: '2.0', id: rpc.id ?? null, result }))
    } catch (error) {
      const failure = failureService.report('mcp.request', error)
      response.setHeader('Content-Type', 'application/json')
      response.end(
        JSON.stringify({
          jsonrpc: '2.0',
          id: rpc?.id ?? null,
          error: {
            code: error instanceof SyntaxError ? -32700 : -32603,
            message: failure.message,
            data: failure,
          },
        }),
      )
    }
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (!address || typeof address === 'string') {
    throw new UserIssue('MCP 桥接启动失败')
  }
  const descriptor = JSON.stringify({
    port: address.port,
    token,
    pid: process.pid,
    root: store.runtime.root,
  })
  const instance = join(store.directory, `bridge-${process.pid}.json`)
  const reusable = join(store.directory, 'bridge.json')
  try {
    // 系统可能复用旧进程编号，当前运行实例才有权持有这条记录。
    atomicFile.replace(instance, descriptor)
  } catch (error) {
    server.close()
    throw error
  }
  try {
    atomicFile.replace(reusable, descriptor)
  } catch {
    store.runtime.mcpConfig = store.runtime.mcpInstanceConfig ?? store.runtime.mcpConfig
    delete store.runtime.mcpInstanceConfig
    store.log('MCP', '无法保存可复用配置，请从外部协作面板复制本次启动的配置')
  }
  return () => {
    server.close()
    removeOwnedDescriptor(instance, descriptor)
    removeOwnedDescriptor(reusable, descriptor)
  }
}
