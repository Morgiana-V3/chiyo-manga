/** 把制作流程与步骤说明转换为资料阅读器可展示的文章结构。 */
import { guideById } from '@/shared/library/comic-guides'
import type { ProductionWorkflow } from '@/shared/workflow/production-workflows'

// 阅读、复制和跳转到步骤共用同一份流程正文。
/**
 * 将工作流程转换为资料库可显示的文章。
 * @example workflowArticle(flow)
 */
export const workflowArticle = (flow: ProductionWorkflow) => {
  const body = [
    ...(flow.rules?.length
      ? ['## 每一步都要遵守', flow.rules.map((rule) => '- ' + rule).join('\n')]
      : []),
    '## 模型与工具分工',
    ...flow.models.map((model) => '**' + model.name + '**\n' + model.job + model.limit),
  ].join('\n\n')
  const steps = flow.steps.map((step, index) => {
    const illustration = step.guide ? guideById.get(step.guide) : undefined
    const prompt = step.prompt
      .replaceAll('_', '\\_')
      .split('\n')
      .map((line) => '> ' + line)
    return {
      id: step.id,
      reference: flow.id + '/' + step.id,
      question: [...(flow.rules ?? []), step.prompt].join('\n'),
      illustration,
      body: [
        '## ' + String(index + 1).padStart(2, '0') + '　' + step.name,
        '**' + step.tool + '**',
        step.action,
        '**试一试**　' + step.practice,
        '**验收方法**　' + step.check,
        '**可以这样问 AI**',
        prompt.join('\n'),
      ].join('\n\n'),
    }
  })
  const markdown = [
    '# ' + flow.name,
    flow.summary,
    body,
    ...steps.flatMap(({ body: text, illustration }) =>
      illustration
        ? [
            text,
            '### 前后对照 · ' + illustration.name,
            '**修改前**　' + illustration.before,
            '**修改后**　' + illustration.after,
          ]
        : [text],
    ),
  ].join('\n\n')
  return {
    kind: 'workflow' as const,
    id: flow.id,
    name: flow.name,
    summary: flow.summary,
    category: 'AI 制作流程',
    topic: steps.length + ' 步',
    body,
    steps,
    markdown,
  }
}

export type WorkflowArticle = ReturnType<typeof workflowArticle>
