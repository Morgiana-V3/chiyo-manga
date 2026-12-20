/** 管理当前菜单、打开位置与重命名请求，统一交接焦点和关闭行为。 */
import { shallowReadonly, shallowRef, ref, type Component } from 'vue'

import type { Layer } from '@/shared/model'
import { isLayerLocked } from '@/shared/layer/layers'
import { state, page, commandService, layerService } from '@/renderer/src/service/editor'

import { canPasteLayers, clipboardService } from './layer-clipboard'

export type MenuItem = {
  /** 菜单项显示名称。 */
  label: string
  /** 菜单项左侧图标，未指定时留空。 */
  icon?: Component
  /** 展示给作者的快捷键说明，未设置时隐藏。 */
  shortcut?: string
  /** 是否禁止执行，默认允许。 */
  disabled?: boolean
  /** 是否属于需要特别提示的操作，默认否。 */
  danger?: boolean
  /** 是否在项目前显示分隔线，默认否。 */
  dividerBefore?: boolean
  /** 下级菜单项，未设置时为叶子项。 */
  children?: MenuItem[]
  /** 用户选择该项时调用的操作，纯分组项可省略。 */
  run?: () => unknown
}
const currentMenu = shallowRef<{
  x: number
  y: number
  items: MenuItem[]
  host?: HTMLElement
  textTarget?: HTMLElement
}>()
const requestedLayer = ref<string>()

/**
 * 在事件位置打开菜单，沿用当前对话框或弹层的显示层级。
 * @example menuService.open(event, items, textTarget)
 */
const openMenu = (event: MouseEvent, items: MenuItem[], textTarget?: HTMLElement): void => {
  event.preventDefault()
  event.stopPropagation()
  const target = event.target instanceof Element ? event.target : undefined
  const anchor = target?.getBoundingClientRect()
  const keyboard = event.clientX === 0 && event.clientY === 0 && anchor
  currentMenu.value = {
    x: keyboard ? anchor.left + 12 : event.clientX,
    y: keyboard ? anchor.bottom : event.clientY,
    items,
    host: target?.closest<HTMLElement>('dialog[open], [popover]:popover-open') ?? undefined,
    textTarget,
  }
}

/**
 * 根据图层状态生成可用的编辑菜单项。
 * @example menuService.getLayerItems(layer)
 */
const layerMenu = (layer: Layer): MenuItem[] => {
  const isDisabled = !!state.value?.busy || isLayerLocked(page.value?.layers ?? [], layer)
  const update = (patch: Partial<Layer>) =>
    commandService.execute({ type: 'layer.update', id: layer.id, patch })
  return [
    ...(layer.kind === 'balloon' && !layer.lobes?.length
      ? [
          {
            label: '组成连体泡',
            disabled: isDisabled,
            children: (page.value?.layers ?? [])
              .filter((l) => l.kind === 'balloon' && !l.lobes?.length && l.id !== layer.id)
              .map((l) => ({
                label: l.text.slice(0, 20) || l.name,
                disabled: isLayerLocked(page.value!.layers, l),
                run: () =>
                  commandService.execute({
                    type: 'balloon.merge',
                    id: layer.id,
                    otherId: l.id,
                    pageId: page.value!.id,
                  }),
              })),
          },
        ]
      : []),
    {
      label: '重命名',
      shortcut: 'F2',
      disabled: isDisabled,
      run: () => {
        requestedLayer.value = layer.id
      },
    },
    {
      label: '复制图层',
      shortcut: 'Ctrl+C',
      disabled: !!state.value?.busy,
      run: () => clipboardService.copyLayer(layer.id),
    },
    {
      label: '创建副本',
      shortcut: 'Ctrl+D',
      disabled: isDisabled,
      run: () => clipboardService.duplicateLayer(layer.id),
    },
    pasteMenuItem(),
    ...(layer.kind === 'group'
      ? [
          {
            label: '粘贴到此文件夹',
            disabled: isDisabled || !canPasteLayers.value,
            run: () => clipboardService.pasteLayers(layer.id),
          },
          {
            label: '解除分组，保留内容',
            disabled: isDisabled,
            run: () => commandService.execute({ type: 'layer.ungroup', id: layer.id }),
          },
        ]
      : []),
    {
      label: '上移一层',
      disabled: isDisabled,
      run: () => commandService.execute({ type: 'layer.order', id: layer.id, direction: 'up' }),
    },
    {
      label: '下移一层',
      disabled: isDisabled,
      run: () => commandService.execute({ type: 'layer.order', id: layer.id, direction: 'down' }),
    },
    {
      label: '移到页面根目录',
      disabled: isDisabled || !layer.folderId,
      run: () =>
        commandService.execute({
          type: 'layer.move',
          id: layer.id,
          targetId: null,
          placement: 'inside',
        }),
    },
    {
      label: layer.draft ? '取消草稿层' : '草稿层（不导出）',
      disabled: isDisabled,
      run: () => update({ draft: !layer.draft }),
    },
    {
      label: layer.visible ? '隐藏图层' : '显示图层',
      disabled: !!state.value?.busy,
      run: () => update({ visible: !layer.visible }),
    },
    {
      label: layer.locked ? '解锁图层' : '锁定图层',
      disabled: !!state.value?.busy,
      run: () => update({ locked: !layer.locked }),
    },
    {
      label: layer.kind === 'group' ? '删除文件夹及内容' : '删除图层',
      shortcut: 'Del',
      danger: true,
      disabled: isDisabled,
      run: () => commandService.execute({ type: 'layer.remove', id: layer.id }),
    },
  ]
}

/**
 * 生成可用于当前选择的粘贴命令。
 * @example menuService.getPasteItem()
 */
const pasteMenuItem = (): MenuItem => {
  return {
    label: '粘贴图层',
    shortcut: 'Ctrl+V',
    disabled: !canPasteLayers.value || !!state.value?.busy,
    run: () => clipboardService.pasteLayers(),
  }
}

/**
 * 生成图层文件夹相关的菜单项。
 * @example menuService.getFolderItems()
 */
const folderMenu = (): MenuItem[] => {
  return [
    pasteMenuItem(),
    { label: '新建文件夹', disabled: !!state.value?.busy, run: layerService.addFolder },
  ]
}

const contextMenu = shallowReadonly(currentMenu)
const renameRequest = shallowReadonly(requestedLayer)

export { contextMenu, renameRequest }

/**
 * 在指定位置和宿主内打开上下文菜单。
 * @example menuService.openAt(menu)
 */
const openAt = (menu: NonNullable<typeof currentMenu.value>) => {
  currentMenu.value = menu
}

/**
 * 关闭当前上下文菜单。
 * @example menuService.close()
 */
const close = () => {
  currentMenu.value = undefined
}

/**
 * 请求编辑指定图层的名称。
 * @example menuService.requestRename(layerId)
 */
const requestRename = (layerId: string) => {
  requestedLayer.value = layerId
}

/**
 * 结束图层重命名状态。
 * @example menuService.finishRename()
 */
const finishRename = () => {
  requestedLayer.value = undefined
}

/**
 * 维护上下文菜单的目标、位置和可执行操作。
 * @example menuService.open(event, items, textTarget)
 */
const menuService = {
  open: openMenu,
  getLayerItems: layerMenu,
  getPasteItem: pasteMenuItem,
  getFolderItems: folderMenu,
  openAt,
  close,
  requestRename,
  finishRename,
}

export { menuService }
