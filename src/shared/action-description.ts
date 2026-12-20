/** 把工程动作整理成作者可读的变更摘要，用于查看和确认外部提案。 */
import type { Project } from '@/shared/schema/project'
import { allBoardItems } from '@/shared/board/element'

import type { Action, Proposal } from './model'

/**
 * 根据动作类型和目标内容生成可展示的中文操作名称。
 * @example describeAction(action)
 */
export const describeAction = (action: Action): string => {
  const names: Record<Action['type'], string> = {
    'dialogue.sync-speaker-style': '同步整话角色样式',
    'board.add': '新建画布',
    'board.storyboard.add': '新建分镜稿',
    'board.scene.add': '导入 3D 场景',
    'board.scene.remove': '移除 3D 场景',
    'board.organize-pages': '按页整理画布',
    'page.assign': '选用画布页面',
    'board.remove': '删除画布',
    'board.rename':
      action.type === 'board.rename' && action.group !== undefined ? '更新画布分组' : '重命名画布',
    'board.place-spread': '并排放置书稿对页',
    'board.edit': '编辑画布元素',
    'board.group': '编辑画布分组',
    'board.item.add': '添加工作板卡片',
    'board.item.update': '修改工作板卡片',
    'board.item.remove': '移除工作板卡片',
    'annotation.add': '添加批注',
    'annotation.update': '修改批注',
    'annotation.remove': '移除批注',
    'annotation.adopt': '采用批注候选',
    'layer.insert-card': '从画布插入图片图层',
    'layer.add': '添加对象',
    'region.to-panel': '将选区取景放入漫画格',
    'region.set': '保存画稿选区与参考设定',
    'region.remove': '删除画稿选区',
    'layer.extract': '提取选区为独立图层',
    'image.patch': '只贴回选区内候选画稿',
    'image.replace': '采用画稿版本',
    'panel.apply-template': '套用分镜模板',
    'panel.adjust-layout': '调整分镜版式',
    'panel.adjust-gutter': '调整公共沟槽',
    'balloon.merge': '组成连体泡',
    'board.annotation.add': '添加卡片批注',
    'board.annotation.edit-draft': '编辑待提交批注',
    'board.annotation.remove-draft': '删除待提交批注',
    'board.annotation.adopt': '采用卡片批注修订',
    'panel.split': '切分漫画格与关联画稿',
    'panel.order': '调整画格读序',
    'layer.paste': '粘贴图层及关联内容',
    'layer.update': '修改对象',
    'layer.transform': '自由变换',
    'layer.translate': '移动构图内容',
    'layer.remove': '删除对象',
    'layer.order': '调整图层顺序',
    'layer.move': '移动图层或文件夹',
    'layer.ungroup': '解除文件夹分组',
    'selection.set': '选择对象',
    'page.add': '添加页面',
    'page.duplicate-variant': '复制页面方案',
    'page.adopt-variant': '采用页面方案',
    'page.remove': '删除页面',
    'page.withdraw': '转为备选',
    'page.remove-variant': '删除备选方案',
    'pages.insert': '插入漫画页',
    'page.move': '调整页序',
    'page.select': '切换页面',
    'page.update': '调整页面',
    'continuity.set': '保存跨格接戏核对',
    'panel.bind-design': '补绑画格设计稿',
    'draft.confirm': '作者确认整页底稿',
    'draft.cut': '从底稿划分画格',
    'draft.adopt': '采用单格修订',
    'story.link.set': '保存原文对应',
    'story.reconcile': '核对剧本与成页台词',
    'story.link.remove': '移除原文对应',
    'proof.set': '记录成页设计核对',
    'proof.remove': '移除成页核对记录',
    'lettering.edit': '校改成页台词',
    'lettering.batch': '应用剧本与台词修改',
    'story.place': '放入剧本原句',
    'story.place-batch': '批量放入剧本台词',
    'project.binding': '修改试读装订',
    'project.rename': '重命名作品',
    'asset.update': '更新素材',
    'asset.view.set': '保存参考图取景',
    'asset.view.remove': '移除参考图取景',
    'history.undo': '撤销',
    'history.redo': '重做',
  }
  if (action.type === 'layer.add') {
    return `添加${action.layer.name}`
  }
  return names[action.type]
}

/**
 * 将待审核方案整理成结合当前页面和卡片名称的步骤。
 * @example proposalSteps(proposal, project)
 */
export const proposalSteps = (proposal: Proposal, project: Project) => {
  const pages = new Map(project.pages.map((p) => [p.id, p]))
  const cards = new Map(allBoardItems(project).map((item) => [item.id, item]))
  const createdPages = new Map<string, string>()
  const createdLayers = new Map<string, string>()
  const describe = (step: Action) => {
    const pageId = 'pageId' in step ? step.pageId : undefined
    const page = pageId ? pages.get(pageId) : undefined
    let layerId = 'id' in step ? step.id : undefined
    if (step.type === 'layer.add') {
      layerId = step.layer.parentId
    }
    const layerName = layerId
      ? (createdLayers.get(layerId) ?? page?.layers.find((l) => l.id === layerId)?.name)
      : undefined
    const target = [page?.name ?? (pageId ? createdPages.get(pageId) : undefined), layerName]
      .filter(Boolean)
      .join(' / ')
    let label = describeAction(step)
    if (step.type === 'board.storyboard.add') {
      const name = step.name ?? '分镜稿'
      createdPages.set(step.newPageId, name)
      label = '新建分镜稿「' + name + '」' + (step.sourceCardId ? ' · 沿用格框' : '')
    }
    if (step.type === 'board.item.add') {
      cards.set(step.item.id, step.item)
      if (step.item.kind === 'camera') {
        label = '新建镜头「' + (step.item.title ?? '3D 镜头') + '」'
      }
    }
    if (step.type === 'panel.apply-template') {
      step.newPanelIds?.forEach((id, i) => createdLayers.set(id, '模板格 ' + (i + 1)))
    }
    if (step.type === 'layer.update' && step.patch.name) {
      createdLayers.set(step.id, step.patch.name)
      label = '更新「' + step.patch.name + '」'
    }
    if (step.type === 'layer.update' && 'storyboardShot' in step.patch) {
      const camera = step.patch.storyboardShot
      label = camera
        ? '绑定镜头「' +
          (cards.get(camera.cameraId)?.title ?? '3D 镜头') +
          '」' +
          (camera.subjectsOnly ? ' · 仅人物' : '')
        : '解除镜头绑定'
    }
    if (step.type === 'panel.split') {
      createdLayers.set(step.newPanelId, '新切画格')
      label = '切分画格 · 格距 ' + step.gap + ' px'
    }
    return target ? target + ' · ' + label : label
  }
  return proposal.actions.flatMap((action) =>
    action.type === 'board.edit' ? action.actions.map(describe) : [describe(action)],
  )
}
