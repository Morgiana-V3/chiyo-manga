import assert from 'node:assert/strict'
import { test } from 'node:test'
import { guideById } from '../src/shared/comic-guides'
import { segmentRequest } from '../src/renderer/src/board/agent-segments'
import {
  findWorkflows,
  productionWorkflows,
  workflowReference,
} from '../src/shared/production-workflows'
import { libraryReferenceName } from '../src/shared/technique-reference'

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
      if (step.guide) assert.ok(guideById.has(step.guide))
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
