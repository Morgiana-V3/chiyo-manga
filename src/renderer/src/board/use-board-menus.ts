import {
  AtSign,
  LockKeyhole,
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
import GptBlossom from './GptBlossom.vue'
import NovelAiQuill from './NovelAiQuill.vue'
import { annotatingCardId } from '../editor'
import { makeAdoptAction } from '../../../shared/result-adoption'
import { cardImageId, findTargetPanel } from '../../../shared/board'
import { isGenerating, outputAsset } from './nai-v5'
import { pinReference } from '../session'
import { openMenu, type MenuItem } from '../context-menu'
import { execute, state } from '../editor'
import type { BoardItems, CanvasItem, Point } from './board-items'
import type { BoardSelection } from './use-board-selection'
import type { BoardCamera } from './use-board-camera'
import type { useBoardCommands } from './use-board-commands'
export function useBoardMenus(
  model: BoardItems,
  selection: BoardSelection,
  camera: BoardCamera,
  commands: ReturnType<typeof useBoardCommands>,
  actions: {
    addSpread: (point: Point) => Promise<void>
    generate: (item: CanvasItem) => Promise<void>
    extract: (item: CanvasItem) => unknown
    prepareMenu: () => void
    isEditing: (item: CanvasItem) => boolean
    browseAssets: (point: Point) => void
    quote: (ids: string[]) => void
    toggleArea: () => void
    stopComposition: () => void
    openItem: (item: CanvasItem, focus: boolean) => Promise<void>
    beginRename: (item: CanvasItem) => void
    exportItem: (item: CanvasItem) => Promise<void>
  },
) {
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
  function openStageMenu(event: MouseEvent): void {
    stopCameraMotion()
    actions.prepareMenu()
    const point = screenPoint(event.clientX, event.clientY)
    const disabled = state.value?.busy
    openMenu(event, [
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
          { label: '图片', icon: ImageIcon, disabled, run: () => commands.addEmptyImage(point) },
          {
            label: '构图',
            icon: PanelsTopLeft,
            disabled,
            run: () => addComposition(point, undefined, false),
          },
          { label: '新建跨页', icon: PanelsTopLeft, disabled, run: () => actions.addSpread(point) },
          { label: 'V5 生图', icon: NovelAiQuill, disabled, run: () => addV5(point) },
          { label: 'GPT 生图', icon: GptBlossom, disabled, run: () => commands.addGpt(point) },
        ],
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
          { label: '恢复 100%', shortcut: 'Ctrl+1', run: () => camera.setZoom(1, undefined, true) },
          { label: '框选导出 PNG', icon: Crop, disabled: !items.value.length, run: toggleArea },
        ],
      },
      {
        label: '撤销',
        icon: Undo2,
        shortcut: 'Ctrl+Z',
        disabled: disabled || !state.value?.canUndo,
        dividerBefore: true,
        run: () => execute({ type: 'history.undo' }),
      },
      {
        label: '重做',
        icon: Redo2,
        shortcut: 'Ctrl+Y',
        disabled: disabled || !state.value?.canRedo,
        run: () => execute({ type: 'history.redo' }),
      },
    ])
  }

  function openItemMenu(event: MouseEvent, item: CanvasItem): void {
    if (!selectedSet.value.has(item.id)) {
      selectElement(item.id)
    }
    const disabled = state.value?.busy
    const multi = selectedIds.value.length > 1
    const entries: MenuItem[] = []
    if (multi) {
      for (const locked of [true, false]) {
        entries.push({
          label: locked ? '批量锁定' : '批量解锁',
          icon: locked ? LockKeyhole : UnlockKeyhole,
          disabled:
            disabled || selection.selectedItems.value.every((entry) => !!entry.locked === locked),
          run: () => commands.setLocked(locked),
        })
      }
    } else {
      entries.push({
        label: item.locked ? '解锁' : '锁定',
        icon: item.locked ? LockKeyhole : UnlockKeyhole,
        disabled,
        run: () => commands.toggleLock(item),
      })
      if (cardImageId(item))
        entries.push({
          label: '批注修图',
          disabled,
          run: () => {
            annotatingCardId.value = item.id
          },
        })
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
            run: () => openItem(item, false),
          },
        )
        const project = model.project.value
        const target = project && findTargetPanel(project, item.targetPanel)
        if (target && project)
          entries.push({
            label: '采用到目标格',
            icon: PanelsTopLeft,
            disabled: disabled || !outputAsset(item),
            run: () => execute(makeAdoptAction(project, item, target.page, target.panel)),
          })
        if (outputAsset(item)) {
          entries.push(
            {
              label: '提取结果为画布图片',
              icon: ImageIcon,
              disabled,
              run: () => actions.extract(item),
            },
            { label: '导出当前图', icon: Download, disabled, run: () => exportItem(item) },
          )
        }
      } else {
        const editing = actions.isEditing(item)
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
                  icon: NovelAiQuill,
                  disabled,
                  run: () => addV5(undefined, item),
                },
                {
                  label: '新建 GPT 生图',
                  icon: GptBlossom,
                  disabled,
                  run: () => commands.addGpt(undefined, item),
                },
              ],
            },
          )
        } else {
          const label = item.kind === 'text' ? '编辑文字' : '编辑构图'
          entries.push({
            label: editing ? '退出编辑' : label,
            icon: editing ? X : Pencil,
            disabled,
            run: () => (editing ? stopComposition() : openItem(item, false)),
          })
        }
      }
    }
    entries.push({
      label: '图层顺序',
      children: [
        { label: '置于顶层', disabled, run: () => reorder(true) },
        { label: '置于底层', disabled, run: () => reorder(false) },
      ],
    })
    if (multi || !('recipe' in item)) {
      entries.push({
        label: '复制',
        icon: Copy,
        shortcut: 'Ctrl+C',
        dividerBefore: true,
        run: copyItems,
      })
    }
    entries.push({
      label: '创建副本',
      icon: Copy,
      shortcut: 'Ctrl+D',
      disabled,
      run: () => duplicateItems(),
    })
    if (!multi) {
      entries.push({
        label: '重命名',
        icon: Type,
        shortcut: 'F2',
        disabled,
        run: () => beginRename(item),
      })
      if ((item.kind === 'image' && item.assetId) || item.kind === 'page') {
        entries.push({ label: '导出 PNG', icon: Download, disabled, run: () => exportItem(item) })
      }
    }
    const ids = selection.selectedItems.value.map((entry) => entry.id)
    entries.push({
      label: '引用到 AI',
      icon: AtSign,
      disabled: !ids.length,
      run: () => actions.quote(ids),
    })
    if (!multi && item.kind === 'image' && item.assetId) {
      const assetId = item.assetId
      entries.push({
        label: '钉住对照',
        icon: Pin,
        run: () => pinReference(assetId, item.viewId),
      })
    }
    let removeLabel = item.kind === 'page' ? '移出当前画布' : '删除'
    if (multi) {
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
    openMenu(event, entries)
  }

  return { openStageMenu, openItemMenu }
}
