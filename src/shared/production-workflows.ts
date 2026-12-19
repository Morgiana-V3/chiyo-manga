import { dualPageWorkflow } from './dual-page-workflow'

/** Stable IDs keep saved chat citations readable when a new production route is added. */
export interface WorkflowStep {
  id: string
  name: string
  tool: string
  action: string
  practice: string
  check: string
  prompt: string
  guide?: string
}

export interface ProductionWorkflow {
  id: string
  name: string
  summary: string
  /** Applies even if only one step is quoted or copied. */
  rules?: string[]
  models: { name: string; job: string; limit: string }[]
  steps: WorkflowStep[]
}

export const productionWorkflows: ProductionWorkflow[] = [
  {
    id: 'workflow-bw-panels',
    name: '黑白页漫 · 逐格制作',
    summary:
      '从剧本拆到每一格，用 V5 统一黑白画风，在页面画布上比较版本，选出正式稿。已有脚本或画稿时，可从对应步骤开始。',
    models: [
      {
        name: '画布 AI · 写作与审稿',
        job: '推敲人物动机、动作与对白，输出逐页脚本。审稿时对照相邻画格，指出缺失的过渡。',
        limit: '不知道的设定要标明。没看到图时只能核对文字和计划。',
      },
      {
        name: 'NovelAI V5 Full · 主画稿',
        job: '统一角色参考、墨线与网点。按格框比例生成候选，用角色中心坐标引导站位。复杂动作先试构图，再用相同画风收稿。',
        limit: '参考图管外观，坐标只给出大致位置。透视、抓握和视线仍须核对。',
      },
      {
        name: 'GPT 生图 · 构图试稿',
        job: '尝试复杂机位、空间关系和道具摆放。可用批注指定局部修改，保留满意的构图给 V5 重画。',
        limit: '一旦线条、五官或黑白关系变了，只取构图。能排字的内容优先保留可编辑文字。',
      },
      {
        name: 'Gemini Banana 3 · 局部试修',
        job: '主体通过后，尝试修一个符号、道具或屏幕局部。导入候选时仅贴回需要的区域。',
        limit: '这套流程通过外部接口使用 Banana 3。只接收核对过的局部，勿直接替换整格。',
      },
      {
        name: '千代 · 编排与交付',
        job: '保留素材、镜头配方、选区修稿和独立文字层。以正式页顺序试读、检查和导出。',
        limit: '同一物体多次出现，优先复用已有素材或局部取景，避免形状和标记随镜头改变。',
      },
    ],
    steps: [
      {
        id: 'story',
        name: 'AI 写作 · 从结尾倒推',
        tool: '画布 AI · 剧本',
        action:
          '先决定读者合上书时应该明白什么、感受到什么。选一个能表现变化的动作，再向前找出它的起因。把已定的角色关系、称呼和世界规则列在剧本开头。',
        practice:
          '把开场和结尾各画成一个无字小格。保留相似的构图，只改变人物的一个选择，看读者能否读出前后的差别。',
        check: '删掉结尾的解释后，前文还留有什么可见的铺垫？若变化只能靠旁白解释，先补上关键动作。',
        prompt:
          '沿用我的人物和设定。先概括角色想要什么、阻碍是什么，再提两个可用画面表达的结尾。分别倒推需要的铺垫，写出起承转合。把缺少的设定列成问题。',
        guide: 'guide-cause',
      },
      {
        id: 'motives',
        name: '让角色的选择推动下一场',
        tool: '画布 AI · 写作与逻辑复核',
        action:
          '逐场写清角色的目标、阻碍、选择和后果。用上场的后果引出下场，把人物亲眼看见、听人转述、自己猜测的信息分开。',
        practice:
          '任选一个决定，遮住读者知道、角色却没接触过的信息。若决定变得没有依据，就提前补一处能让角色注意到的提示。',
        check:
          '角色做选择之前，已经看见或听见了什么？把两格交换一次，检查意外和主动选择会不会混淆。',
        prompt:
          '按场次列出目标、阻碍、决定、结果与下一场的起因。区分每个角色亲见、听说、推测和仍不知道的事。指出动机不足或提前知情的地方，各给一个能画出来的改法。',
        guide: 'guide-witness',
      },
      {
        id: 'beats',
        name: '分配页数与翻页点',
        tool: '画布 AI · 剧本分镜',
        action:
          '先定阅读方向和单页、双页或长图的阅读方式。每页用一句话写清读者得到的新信息，再安排末格留下的问题和下一页的回答。',
        practice:
          '只排每页首格和末格。想让读者停顿时，可以把触发动作留在末格，下一页先给反应，再让读者顺着视线看到结果。',
        check: '纸书里，答案是否提前出现在同一跨页？长图里，关键动作是否正好被分段截断？',
        prompt:
          '把提纲分成逐页脚本。每页写明进入时的疑问、发生的变化、末格和下页首格，注明需要翻页后才出现的内容。标出可以合并的重复镜头和不可省略的过渡。',
        guide: 'guide-reaction',
      },
      {
        id: 'blocking',
        name: '把动作拆成连续的镜头',
        tool: '画布 AI · 分镜技法',
        action:
          '先用同框镜头交代相对位置。每格画一个可见状态，标出人物的左右、高低、支撑点、视线和道具归属。特写只放大此刻最重要的变化。',
        practice:
          '遇到物品易手，试排「原持有人 → 两方同时接触 → 新持有人」。如果少一格仍能认出同一件物品和交接方向，就可以压缩。',
        check:
          '遮住对白，按顺序指出谁在看哪里、手碰到了什么、物体往哪儿移动。连续动作中途换方向时，有没有转身或换机位的交代？',
        prompt:
          '按阅读顺序列出每格的景别、机位、人物站位、视线、接触点、道具归属和对白留白。逐对核对相邻画格，指出动作跳步、视线错位和突然换边的位置。',
        guide: 'guide-exchange',
      },
      {
        id: 'dialogue',
        name: '改出每个人自己的口吻',
        tool: '画布 AI · 对白改写',
        action:
          '先写清说话的人想得到什么，再决定用词、句长和称呼。画面已经说清的动作可以删去复述，把停顿留给犹豫、观察或反应。',
        practice:
          '把一轮对话分别改成完整对白、短句和无字动作三版。只把删掉后会改变人物意图或信息顺序的句子加回来。',
        check:
          '挡住姓名，能否从语气判断是谁在说话？互换两人的台词若仍然通顺，检查他们的立场和用词是否足够不同。',
        prompt:
          '逐句标出说话者、当下目的和画面已传达的内容。提供一版精简对白和一版以动作替代的写法，保留人物关系、称呼、知情范围和不可删的信息。',
        guide: 'guide-quiet',
      },
      {
        id: 'reference',
        name: '固定角色、场景和画风',
        tool: '素材库 · V5 角色参考',
        action:
          '准备正侧脸、服装、身高对照、场景地标和一张黑白样稿。把固定外观、画风与本格动作分开保存。多人镜头分别设置角色参考与中心坐标。',
        practice:
          '把同一组人从全景切到近景。沿用外观参考，按新画框重新估算各自的中心位置。能看到地面时，先对齐支撑脚，再检查人物大小。',
        check:
          '将候选与原始参考并排比较。发型、服装和体型是否稳定？脚底、地平线和远近比例能否对应？',
        prompt:
          '从设定中提取固定外观、画风、场景地标和重复道具。列出可复用的素材与缺少的参考。按本格画框估算各角色中心距左边、上边的百分比，标明需要看图复查之处。',
        guide: 'guide-scale',
      },
      {
        id: 'art',
        name: '按画格生成候选',
        tool: 'NovelAI V5 Full · 镜头配方',
        action:
          '在本页画布上摆好页面和镜头配方。先选一格包含难动作或复杂空间的画面试画，确认黑白层次后再扩展到其他格。按照格框比例取景，满版可单独生成。',
        practice:
          '先固定尺寸、角色参考和画风，只换机位。选好轮廓最清楚的一版，再单独调整黑块分布或对白留白。保留配方和未裁切的原图。',
        check:
          '缩到阅读尺寸，看人物能否从背景中分离。放大查看五官、肢体、透视与网点，排除偏色和随机颗粒。',
        prompt:
          '按格框比例列出 V5 配方草案，分开写固定画风、人物参考、机位、动作、留白和排除项。选出最先试画的一格，说明选择理由。避免多余边框、乱码、彩色和随机噪点。',
        guide: 'guide-contrast',
      },
      {
        id: 'repair',
        name: '决定重画、局部修稿或复用',
        tool: 'V5 · GPT 生图 · Banana 3',
        action:
          '先定位问题。动作方向、透视或受力错误要重新安排镜头。复杂机位可先用 GPT 生图试构图，再交给 V5 统一。细节错误可用 V5 或 Banana 3 局部试修。',
        practice:
          '先检查取景能否解决问题。需要修改时，只圈定出错部位和少量相邻轮廓。若反复出现的是同一标记，优先复用已确认的素材。',
        check: '交替查看修改前后，核对接触点、选区边缘和相邻镜头。脸、墨线及网点是否被意外改动？',
        prompt:
          '逐项区分叙事、构图、取景和局部错误。为每项选择改动最少的方案，写明修改范围、使用工具、必须保留的区域、验收方法和可以回退的版本。',
        guide: 'guide-contact',
      },
      {
        id: 'words',
        name: '排对白与画面内文字',
        tool: '千代 · 气泡与嵌字',
        action:
          '分开排对白、旁白、拟声和画内文字。先避开脸、手和关键道具，再按语意断行，按字量调整气泡。换人时明确说话者，同一人接着说时可省去多余的尾巴。',
        practice:
          '把一页缩到手机阅读宽度。先只看气泡能否按顺序读，再看每句和人物的距离。画稿已有空泡时，保留轮廓，单独排字。',
        check:
          '字块四周留白是否均衡？检查竖排标点和换行，核对数字、姓名与屏幕内容，确认文字能单独修改。',
        prompt:
          '按阅读顺序逐泡核对归属、语气、断行、标点和留白。建议字重、泡型及是否需要尾巴，注明必须避开的画面。把屏幕和纸面上要准确还原的文字另列。',
        guide: 'guide-fit',
      },
      {
        id: 'proof',
        name: '连读、选稿与交付',
        tool: '画布 AI · 书稿 · 试读',
        action:
          '在同一画布保留多个版本。先看无字画面，再逐格读对白，最后连读前后一页。选定正稿后检查封面、章节、页序和跨页，再按发布方式导出。',
        practice:
          '固定前后两页，用双页和单页各读一次。双页时，留意左右两页的格框会不会连成一排。拆成单页后按顺序复述动作，检查有没有先读到结果。',
        check:
          '试读与导出的页序是否一致？备选是否混入？用目标尺寸检查小字、装订缝、裁切和长图接缝，留意单页与双页的读序有没有改变。',
        prompt:
          '分三遍检查无字画面、对白、相邻页。分别按双页和拆开的单页复述读序。按页码和格号列出阅读障碍、画面依据、最小改法与复查条件。把缺图的部分标为待核对，最后给出选稿和导出清单。',
        guide: 'guide-edge',
      },
    ],
  },
  dualPageWorkflow,
]

export const workflowById = new Map(productionWorkflows.map((flow) => [flow.id, flow]))
// Exercises are optional. A citation passes the production instructions only.
function instruction({ id, name, tool, action, check, prompt }: WorkflowStep) {
  return { id, name, tool, action, check, prompt }
}
export function workflowReference(id: string) {
  const [key, stepId, extra] = id.split('/')
  const flow = workflowById.get(key)
  if (!flow || extra !== undefined) return
  if (stepId === undefined)
    return {
      id,
      name: flow.name,
      summary: flow.summary,
      rules: flow.rules,
      models: flow.models,
      steps: flow.steps.map(instruction),
    }
  const step = flow.steps.find((item) => item.id === stepId)
  if (step)
    return { id, name: step.name, workflow: flow.name, rules: flow.rules, step: instruction(step) }
}

export function findWorkflows(query: string) {
  const words = query.toLowerCase().trim().split(/\s+/u)
  return productionWorkflows.filter((flow) => {
    const body = [
      flow.name,
      flow.summary,
      ...(flow.rules ?? []),
      ...flow.models.flatMap((m) => [m.name, m.job, m.limit]),
      ...flow.steps.flatMap((s) => [s.name, s.tool, s.action, s.practice, s.check, s.prompt]),
    ]
      .join(' ')
      .toLowerCase()
    return words.every((word) => body.includes(word))
  })
}
