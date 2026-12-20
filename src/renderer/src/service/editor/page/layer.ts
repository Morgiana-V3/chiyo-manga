/** 提交图层修改、新增图层与分组，保留画格和当前选中的关系。 */
import { defaultTail } from '@/shared/lettering/balloon-geometry'
import { makeLayer, type Layer } from '@/shared/model'
import { commandService } from '@/renderer/src/service/editor/command'

import { page, selected } from './selection'

/**
 * 将属性修改应用到当前选中的图层。
 * @example layerService.patchSelected({ width: 480 })
 */
const patchSelected = (patch: Partial<Layer>): void => {
  if (selected.value && page.value) {
    void commandService.execute({
      type: 'layer.update',
      pageId: page.value.id,
      id: selected.value.id,
      patch,
    })
  }
}

/**
 * 在当前页创建指定类型的图层。
 * @example layerService.addLayer('balloon')
 */
const addLayer = (kind: Layer['kind']): void => {
  const patch: Partial<Layer> = {
    folderId: selected.value?.kind === 'group' ? selected.value.id : selected.value?.folderId,
  }
  if (kind === 'text' || kind === 'balloon') {
    patch.text = '在这里输入对白'
    patch.width = 250
    patch.height = 160
    patch.fontSize = 28
  }
  if (kind === 'balloon') {
    patch.balloonStyle = 'organic'
    patch.tails = [defaultTail()]
    patch.autoFit = true
    patch.textPadding = 14
  }
  if (kind === 'image') {
    return
  }
  if (kind === 'effect') {
    patch.fill = '#000000'
    patch.opacity = 0.25
  }
  void commandService.execute({ type: 'layer.add', layer: makeLayer(kind, patch) })
}

/**
 * 为当前页添加图层分组。
 * @example layerService.addFolder()
 */
const addFolder = (): void => {
  const count = page.value?.layers.filter((layer) => layer.kind === 'group').length ?? 0
  void commandService.execute({
    type: 'layer.add',
    layer: makeLayer('group', {
      name: `文件夹 ${count + 1}`,
      folderId: selected.value?.kind === 'group' ? selected.value.id : selected.value?.folderId,
    }),
  })
}

/**
 * 在当前页创建和更新图层。
 * @example layerService.patchSelected({ width: 480 })
 */
const layerService = { patchSelected, addLayer, addFolder }

export { layerService }
