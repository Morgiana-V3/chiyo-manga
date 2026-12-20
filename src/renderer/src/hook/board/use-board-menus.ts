/** 根据点击目标、锁定状态与选区组装画布菜单，复用对应的编辑动作。 */
import {
  Film,
  AtSign,
  MapPin,
  StickyNote,
  ClipboardCheck,
  Camera,
  StepForward,
  Unlink,
  Group,
  Ungroup,
  LockKeyhole,
  SquareArrowOutUpRight,
  Check,
  UnlockKeyhole,
  ClipboardPaste,
  Copy,
  Crop,
  Download,
  FolderOpen,
  Image as ImageIcon,
  Maximize2,
  PanelsTopLeft,
  Pencil,
  Redo2,
  Trash2,
  Type,
  Undo2,
  Sparkles,
  Pin,
  X,
} from 'lucide-vue-next'
import type { Component } from 'vue'

import { makeAdoptAction } from '@/shared/board/result-adoption'
import { resolvePortal } from '@/shared/board/board-portals'
import { cardImageId, findTargetPanel } from '@/shared/board/element'
import { workspaceService } from '@/renderer/src/store/workspace'
import { type MenuItem, menuService } from '@/renderer/src/store/context-menu'
import { editorReview, state, commandService } from '@/renderer/src/service/editor'
import { isGenerating, outputAsset } from '@/renderer/src/service/agent'

import { defaultGroupSize, type BoardItems, type CanvasItem, type Point } from './board-items'
import type { BoardSelection } from './use-board-selection'
import type { useBoardGroups } from './use-board-groups'
import type { BoardCamera } from './use-board-camera'
import type { useBoardCommands } from './use-board-commands'

/**
 * 根据当前选择和画布位置构建可用的上下文菜单。
 * @example useBoardMenus({ model, selection, camera, commands, icons, actions })
 */
export const useBoardMenus = ({
  model,
  selection,
  camera,
  commands,
  icons,
  actions,
}: {
  model: BoardItems
  selection: BoardSelection
  camera: BoardCamera
  commands: ReturnType<typeof useBoardCommands>
  /** 生成节点的图标由画布视图提供，保持选择与布局逻辑可单独加载。 */
  icons: { gptImage: Component; naiV5: Component }
  actions: {
    grouping: ReturnType<typeof useBoardGroups>
    addSpread: (point: Point) => Promise<void>
    portal: (options: { point?: Point; item?: CanvasItem }) => void
    chooseVersion: (item: CanvasItem) => Promise<void>
    reusePortal: (item: CanvasItem) => void
    generate: (item: CanvasItem) => Promise<void>
    extract: (item: CanvasItem) => unknown
    prepareMenu: () => void
    isEditing: (item: CanvasItem) => boolean
    browseAssets: (point: Point) => void
    quote: (ids: string[]) => void
    toggleArea: () => void
    stopComposition: () => void
    openItem: (options: { item: CanvasItem; isFocusRequested?: boolean }) => Promise<void>
    beginRename: (item: CanvasItem) => void
    exportItem: (options: { item: CanvasItem; isTextHidden?: boolean }) => Promise<void>
  }
}) => {
  const { items } = model
  const { selectElement, selectedIds, selectedSet } = selection
  const { fit, screenPoint, stopCameraMotion } = camera
  const {
    pasteItems,
    addText,
    addComposition,
    importImages,
    addV5,
    reorder,
    copyItems,
    duplicateItems,
    removeItems,
    hasClipboard,
  } = commands
  const { toggleArea, stopComposition, openItem, beginRename, exportItem } = actions
  const openStageMenu = (event: MouseEvent): void => {
    stopCameraMotion()
    actions.prepareMenu()
    const point = screenPoint(event.clientX, event.clientY)
    const disabled = state.value?.busy
    menuService.open(event, [
      ...(hasClipboard()
        ? [
            {
              label: '粘贴',
              icon: ClipboardPaste,
              shortcut: 'Ctrl+V',
              disabled,
              run: () => pasteItems(point),
            },
          ]
        : []),
      {
        label: '新建节点',
        icon: PanelsTopLeft,
        children: [
          { label: '文字', icon: Type, disabled, run: () => addText(point) },
          {
            label: '备注',
            icon: StickyNote,
            disabled,
            run: () => commands.addNote(undefined, point),
          },
          { label: '图片', icon: ImageIcon, disabled, run: () => commands.addEmptyImage(point) },
          { label: '站位图', icon: MapPin, disabled, run: () => commands.addBlocking(point) },
          { label: '分镜稿', icon: Film, disabled, run: () => commands.addStoryboard(point) },
          { label: '3D 镜头', icon: Camera, disabled, run: () => commands.addCamera(point) },
          {
            label: '验收单',
            icon: ClipboardCheck,
            disabled,
            run: () => commands.addReview(undefined, point),
          },
          {
            label: '构图',
            icon: PanelsTopLeft,
            disabled,
            run: () => addComposition({ point, asset: undefined, isFocusRequested: false }),
          },
          { label: '新建跨页', icon: PanelsTopLeft, disabled, run: () => actions.addSpread(point) },
          { label: 'V5 生图', icon: icons.naiV5, disabled, run: () => addV5(point) },
          { label: 'GPT 生图', icon: icons.gptImage, disabled, run: () => commands.addGpt(point) },
        ],
      },
      {
        label: '联动画布或节点…',
        icon: SquareArrowOutUpRight,
        disabled: disabled || !state.value?.project.boards?.length,
        run: () => actions.portal({ point }),
      },
      {
        label: '新建空分组',
        icon: Group,
        disabled,
        run: () =>
          actions.grouping.create({
            bounds: { x: point[0], y: point[1], ...defaultGroupSize },
            isEmpty: true,
          }),
      },
      {
        label: '导入图片',
        icon: ImageIcon,
        children: [
          { label: '从本地导入…', icon: ImageIcon, disabled, run: () => importImages(point) },
          {
            label: '从素材库选择',
            icon: FolderOpen,
            disabled,
            run: () => actions.browseAssets(point),
          },
        ],
      },
      {
        label: '视图与导出',
        icon: Maximize2,
        children: [
          { label: '适合窗口', shortcut: 'Ctrl+0', icon: Maximize2, run: fit },
          {
            label: '恢复 100%',
            shortcut: 'Ctrl+1',
            run: () => camera.setZoom({ value: 1, point: undefined, isAnimated: true }),
          },
          { label: '框选导出 PNG', icon: Crop, disabled: !items.value.length, run: toggleArea },
        ],
      },
      {
        label: '撤销',
        icon: Undo2,
        shortcut: 'Ctrl+Z',
        disabled: disabled || !state.value?.canUndo,
        dividerBefore: true,
        run: () => commandService.execute({ type: 'history.undo' }),
      },
      {
        label: '重做',
        icon: Redo2,
        shortcut: 'Ctrl+Y',
        disabled: disabled || !state.value?.canRedo,
        run: () => commandService.execute({ type: 'history.redo' }),
      },
    ])
  }

  const openItemMenu = (event: MouseEvent, item: CanvasItem): void => {
    if (!selectedSet.value.has(item.id)) {
      selectElement(item.id)
    }
    const disabled = state.value?.busy
    const isMulti = selectedIds.value.length > 1
    const entries: MenuItem[] = []
    if (isMulti) {
      entries.push({
        label: '创建分组',
        icon: Group,
        shortcut: 'Ctrl+G',
        disabled,
        run: () => actions.grouping.create(),
      })
    }
    if (actions.grouping.current.value) {
      entries.push({
        label: '取消编组（保留内容）',
        icon: Ungroup,
        shortcut: 'Ctrl+Shift+G',
        disabled,
        run: () => actions.grouping.remove(),
      })
    }
    if (isMulti) {
      for (const isLocked of [true, false]) {
        entries.push({
          label: isLocked ? '批量锁定' : '批量解锁',
          icon: isLocked ? LockKeyhole : UnlockKeyhole,
          disabled:
            disabled || selection.selectedItems.value.every((entry) => !!entry.locked === isLocked),
          run: () => commands.setLocked({ isLocked: isLocked }),
        })
      }
    } else {
      entries.push({
        label: item.locked ? '解锁' : '锁定',
        icon: item.locked ? LockKeyhole : UnlockKeyhole,
        disabled,
        run: () => commands.toggleLock(item),
      })
      if (cardImageId(item)) {
        entries.push({
          label: '批注修图',
          disabled,
          run: () => {
            editorReview.openAnnotation({ cardId: item.id })
          },
        })
      }
      if ('recipe' in item) {
        entries.push(
          {
            label: isGenerating(item) ? '停止' : '立即生成',
            icon: Sparkles,
            disabled,
            run: () => actions.generate(item),
          },
          {
            label: item.kind === 'gpt-image' ? '编辑提示词' : '配置 V5 配方',
            icon: Pencil,
            disabled: disabled || isGenerating(item),
            run: () => openItem({ item: item, isFocusRequested: false }),
          },
        )
        if (
          item.kind === 'nai-v5' &&
          (item.recipe.seriesPrompt?.trim() ||
            item.recipe.references.length ||
            item.recipe.subjects.length)
        ) {
          entries.push({
            label: '沿用设定画下一格',
            icon: PanelsTopLeft,
            disabled: disabled || items.value.length >= 300,
            run: () => commands.continueShot({ source: item }),
          })
        }
        if (
          item.kind === 'nai-v5' &&
          (item.blocking || item.recipe.subjects.some((role) => role.center))
        ) {
          entries.push({
            label: '保留站位画下一格',
            icon: PanelsTopLeft,
            disabled: disabled || items.value.length >= 300,
            run: () => commands.continueShot({ source: item, isPositionPreserved: true }),
          })
        }
        const project = model.project.value
        const target = project && findTargetPanel(project, item.targetPanel)
        if (target && project) {
          entries.push({
            label: '采用到目标格',
            icon: PanelsTopLeft,
            disabled: disabled || !outputAsset(item),
            run: () =>
              commandService.execute(
                makeAdoptAction({ project, source: item, page: target.page, panel: target.panel }),
              ),
          })
        }
        if (outputAsset(item)) {
          entries.push(
            {
              label: '提取结果为画布图片',
              icon: ImageIcon,
              disabled,
              run: () => actions.extract(item),
            },
            { label: '导出当前图', icon: Download, disabled, run: () => exportItem({ item }) },
          )
        }
      } else {
        const isEditing = actions.isEditing(item)
        if (item.kind === 'image' && !item.assetId) {
          entries.push({
            label: '上传图片',
            icon: ImageIcon,
            disabled,
            run: () => commands.fillImage(item.id),
          })
        } else if (item.kind === 'image') {
          entries.push(
            { label: '用图片构图', icon: Pencil, disabled, run: () => commands.editImage(item) },
            {
              label: '以此图生图',
              icon: Sparkles,
              children: [
                {
                  label: '新建 V5 生图',
                  icon: icons.naiV5,
                  disabled,
                  run: () => addV5(undefined, item),
                },
                {
                  label: '新建 GPT 生图',
                  icon: icons.gptImage,
                  disabled,
                  run: () => commands.addGpt(undefined, item),
                },
              ],
            },
          )
        } else if (item.kind === 'blocking' || item.kind === 'camera') {
          entries.push(
            {
              label: item.kind === 'camera' ? '打开取景器' : '编辑站位图',
              icon: item.kind === 'camera' ? Camera : MapPin,
              disabled: disabled || item.locked,
              run: () => openItem({ item: item, isFocusRequested: true }),
            },
            ...(item.kind === 'blocking'
              ? [
                  {
                    label: '新建 3D 镜头',
                    icon: Camera,
                    disabled,
                    run: () => commands.addCamera(undefined, item),
                  },
                ]
              : []),
            ...(item.kind === 'blocking' || (item.blocking && 'sourceCardId' in item.blocking)
              ? [
                  {
                    label: '接下一格',
                    icon: StepForward,
                    disabled,
                    run: () => commands.continueBlocking(item),
                  },
                ]
              : []),
            {
              label: '新建 V5 生图',
              icon: icons.naiV5,
              disabled,
              run: () => addV5(undefined, item),
            },
            {
              label: '新建 GPT 生图',
              icon: icons.gptImage,
              disabled,
              run: () => commands.addGpt(undefined, item),
            },
          )
          if (item.kind === 'blocking' && item.previous) {
            entries.push({
              label: '移除上一格对照',
              icon: Unlink,
              disabled: disabled || item.locked,
              run: () =>
                commandService.execute({
                  type: 'board.item.update',
                  boardId: model.boardId,
                  id: item.id,
                  patch: { previous: null },
                }),
            })
          }
        } else if (item.kind === 'review') {
          entries.push({
            label: '定位验收构图',
            icon: ClipboardCheck,
            disabled: !item.review.pageId,
            run: () => openItem({ item: item, isFocusRequested: false }),
          })
        } else if (item.kind === 'portal') {
          entries.push(
            {
              label: '前往源画布',
              icon: SquareArrowOutUpRight,
              disabled,
              run: () => openItem({ item: item, isFocusRequested: true }),
            },
            {
              label: '更换联动目标…',
              disabled: disabled || item.locked,
              run: () => actions.portal({ item }),
            },
          )
          if (
            item.target.itemId &&
            model.project.value &&
            resolvePortal(model.project.value, item.target)?.asset
          ) {
            entries.push({
              label: '引用当前素材',
              disabled,
              icon: ImageIcon,
              run: () => actions.reusePortal(item),
            })
          }
        } else {
          let label = '编辑构图'
          if (item.kind === 'text') {
            label = item.note ? '编辑备注' : '编辑文字'
          }
          entries.push({
            label: isEditing ? '退出编辑' : label,
            icon: isEditing ? X : Pencil,
            disabled,
            run: () =>
              isEditing
                ? stopComposition()
                : openItem({ item: item, isFocusRequested: item.kind === 'page' }),
          })
          if (item.kind === 'page') {
            const choice = workspaceService.getBoardVersionCommand(item.pageId, model.boardId)
            if (choice) {
              entries.unshift({
                label: choice.label,
                icon: Check,
                disabled,
                run: () => actions.chooseVersion(item),
              })
            }
          }
          if (item.kind === 'page' && !isEditing) {
            const source = model.pageById(item.pageId)
            if (source && !source.storyboard) {
              entries.push({
                label: '复制格框为分镜稿',
                icon: Film,
                disabled,
                run: () => commands.addStoryboard([item.x + item.width + 40, item.y], source),
              })
            }
            if (source?.storyboard) {
              entries.push({
                label: '导出无字分镜 PNG',
                icon: Download,
                disabled,
                run: () => exportItem({ item, isTextHidden: true }),
              })
            }
            const count = source?.storyboard ? 0 : commands.pendingPanels(item).length
            if (count) {
              entries.push({
                label: '为空画格建 V5 节点（' + count + '）',
                icon: icons.naiV5,
                disabled,
                run: () => commands.preparePanelShots(item),
              })
            }
          }
        }
      }
    }
    if (
      !isMulti &&
      !actions.isEditing(item) &&
      (item.kind === 'page' || ('recipe' in item && item.targetPanel))
    ) {
      entries.push({
        label: item.kind === 'page' ? '添加页面备注' : '添加画格备注',
        icon: StickyNote,
        disabled,
        run: () => commands.addNote(item),
      })
      if (item.kind === 'page') {
        entries.push({
          label: '页面验收',
          icon: ClipboardCheck,
          disabled,
          run: () => commands.addReview(item),
        })
      }
    }
    entries.push({
      label: '图层顺序',
      children: [
        { label: '置于顶层', disabled, run: () => reorder({ isFront: true }) },
        { label: '置于底层', disabled, run: () => reorder({ isFront: false }) },
      ],
    })
    if (isMulti || !('recipe' in item)) {
      entries.push({
        label: '复制',
        icon: Copy,
        shortcut: 'Ctrl+C',
        dividerBefore: true,
        run: copyItems,
      })
    }
    entries.push({
      label: !isMulti && item.kind === 'page' ? '复制为备选' : '创建副本',
      icon: Copy,
      shortcut: 'Ctrl+D',
      disabled,
      run: () => duplicateItems(),
    })
    if (!isMulti) {
      entries.push({
        label: '重命名',
        icon: Type,
        shortcut: 'F2',
        disabled,
        run: () => beginRename(item),
      })
      if (
        (item.kind === 'image' && item.assetId) ||
        item.kind === 'page' ||
        item.kind === 'blocking' ||
        item.kind === 'camera'
      ) {
        entries.push({
          label:
            item.kind === 'page' && model.pageById(item.pageId)?.storyboard
              ? '导出分镜稿 PNG'
              : '导出 PNG',
          icon: Download,
          disabled,
          run: () => exportItem({ item }),
        })
      }
    }
    const ids = selection.selectedItems.value.map((entry) => entry.id)
    entries.push({
      label: '引用到 AI',
      icon: AtSign,
      disabled: !ids.length,
      run: () => actions.quote(ids),
    })
    if (!isMulti && item.kind === 'image' && item.assetId) {
      const assetId = item.assetId
      entries.push({
        label: '钉住对照',
        icon: Pin,
        run: () => workspaceService.pinReference(assetId, item.viewId),
      })
    }
    let removeLabel = item.kind === 'page' ? '移出当前画布' : '删除'
    if (isMulti) {
      removeLabel = `移出当前画布 (${selectedIds.value.length})`
    }
    entries.push({
      label: removeLabel,
      icon: Trash2,
      shortcut: 'Del',
      dividerBefore: true,
      danger: true,
      disabled,
      run: () => removeItems(selectedIds.value),
    })
    menuService.open(event, entries)
  }

  return { openStageMenu, openItemMenu }
}
