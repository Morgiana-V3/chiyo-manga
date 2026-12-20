import assert from 'node:assert/strict'
import { test } from 'node:test'

import { guideById } from '@/shared/library/comic-guides'
import { segmentRequest } from '@/renderer/src/service/agent'
import {
  findWorkflows,
  productionWorkflows,
  workflowReference,
} from '@/shared/workflow/production-workflows'
import { libraryReferenceName } from '@/shared/library/technique-reference'
import { reviewCriteria } from '@/shared/review/page-review'

test('制作流程和单步的稳定编号可检索、可引用，练习与制作指令分开', () => {
  const ids = new Set<string>()
  for (const flow of productionWorkflows) {
    assert.ok(!ids.has(flow.id) && !flow.id.includes('/'))
    ids.add(flow.id)
    assert.equal(libraryReferenceName(flow.id), flow.name)
    const route = workflowReference(flow.id)
    assert.equal(route?.steps?.length, flow.steps.length)
    for (const step of flow.steps) {
      const id = flow.id + '/' + step.id
      assert.ok(!ids.has(id))
      ids.add(id)
      assert.equal(libraryReferenceName(id), step.name)
      if (step.guide) {
        assert.ok(guideById.has(step.guide))
      }
      assert.ok(step.check && step.action && step.practice && step.prompt && step.tool)
      assert.equal(workflowReference(id)?.step?.action, step.action)
      assert.ok(!JSON.stringify(route).includes(step.practice))
      assert.ok(!JSON.stringify(workflowReference(id)).includes(step.practice))
      assert.equal(workflowReference(id + '/extra'), undefined)
    }
  }
  assert.equal(libraryReferenceName('workflow-bw-panels/missing'), undefined)
  assert.ok(findWorkflows('banana 3 写作').some((flow) => flow.id === 'workflow-bw-panels'))
  assert.deepEqual(findWorkflows('不存在的工作流001'), [])
})
test('制作流程、练习和配套图解可独立阅读，搜索不包含旧项目的内容', () => {
  const oldProjects =
    /《|阿穗|瑞穗|小扬|七个故事|四本工程|旧作|旧稿中的|死者请起立|今天有龙|数到九|第四遍|无月之国|正文第\s*\d+\s*页/u
  for (const flow of productionWorkflows) {
    assert.doesNotMatch(JSON.stringify(flow), oldProjects, flow.id)
    assert.doesNotMatch(JSON.stringify(workflowReference(flow.id)), oldProjects, flow.id)
  }
  for (const guide of guideById.values()) {
    assert.doesNotMatch(JSON.stringify(guide), oldProjects, guide.id)
  }
  assert.deepEqual(findWorkflows('阿穗'), [])
  assert.ok(findWorkflows('交接方向').length)
})
test('仅放一个流程标签也能发起对应步骤，有作者提问时优先使用原文', () => {
  const flow = productionWorkflows[0]
  const step = flow.steps[0]
  const tag = { type: 'technique' as const, id: flow.id + '/' + step.id, name: step.name }
  assert.ok(segmentRequest([tag]).includes(step.prompt))
  assert.match(segmentRequest([{ ...tag, id: flow.id }]), /当前阶段/)
  assert.equal(
    segmentRequest([tag, { type: 'text', text: '只检查第二格' }]),
    '@' + step.name + '只检查第二格',
  )
  assert.ok(
    segmentRequest([{ type: 'ref', id: 'target', name: '画稿节点', kind: 'page' }, tag]).includes(
      '[target]',
    ),
  )
})

test('双模型逐页精制可按工具和规则查找，整套与每个单步都保留作者审核约定', () => {
  const id = 'workflow-dual-page'
  assert.equal(productionWorkflows[0].id, 'workflow-bw-panels')
  assert.equal(productionWorkflows[1].id, id)
  assert.equal(workflowReference('workflow-bw-panels/art')?.rules, undefined)
  for (const query of ['双模型 逐页', 'Sunburst 2.6', '免费额度 3D', '作者未回复']) {
    assert.deepEqual(
      findWorkflows(query).map((flow) => flow.id),
      [id],
    )
  }
  const route = workflowReference(id)
  assert.ok(route?.steps && route.rules)
  const rules = route.rules.join('\n')
  assert.match(rules, /作者明确通过这一版后，才能设为正稿并开始下一页/)
  assert.match(rules, /打回只改本页/)
  assert.match(rules, /整格 GPT 图不得用作正稿/)
  assert.match(rules, /无法确认免费时停用 V5/)
  assert.match(rules, /全部候选/)
  for (const step of route.steps) {
    const single = workflowReference(id + '/' + step.id)
    assert.deepEqual(single?.rules, route.rules)
    assert.deepEqual(single?.step, step)
    assert.equal(single?.steps, undefined)
  }
})

test('送审步骤跟随千代验收单的五项顺序，并明确停在本页', () => {
  const id = 'workflow-dual-page/approval'
  const prompt = segmentRequest([{ type: 'technique', id, name: libraryReferenceName(id)! }])
  assert.match(prompt, /上一页已确认正稿.*GPT 预演稿.*V5 候选稿/)
  assert.match(prompt, /等待作者明确通过或提出修改意见/)
  assert.deepEqual(
    prompt
      .split('\n')
      .filter((line) => line.startsWith('· '))
      .map((line) => line.split(/\s+/u)[1]),
    reviewCriteria.map((item) => item.label),
  )
})
