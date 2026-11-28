import {
  AtSign,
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
  X,
} from 'lucide-vue-next'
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
  const { items, project } = model
  const { selectElement, selectedIds, selectedSet } = selection
  const { fit, screenPoint, stopCameraMotion } = camera
  const {
    pasteItems,
    addText,
    addComposition,
    importImages,
    addPageItem,
    editImage,
    saveAsReference,
    clipboardItems,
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
    const placed = new Set(
      items.value.flatMap((item) => (item.kind === 'page' ? [item.pageId] : [])),
    )
    const existing =
      project.value?.pages.filter((page) => page.layers.length && !placed.has(page.id)) ?? []
    const disabled = state.value?.busy
    openMenu(event, [
      {
        label: '粘贴',
        icon: ClipboardPaste,
        shortcut: 'Ctrl+V',
        disabled: disabled || !hasClipboard(),
        run: () => pasteItems(point),
      },
      { label: '添加文字', icon: Type, disabled, run: () => addText(point) },
      {
        label: '添加构图',
        icon: PanelsTopLeft,
        disabled,
        run: () => addComposition(point, undefined, false),
      },
      { label: '导入图片', icon: ImageIcon, disabled, run: () => importImages(point) },
      { label: '从素材库选择', icon: FolderOpen, disabled, run: () => actions.browseAssets(point) },
      ...existing.slice(0, 8).map((page, index) => ({
        label: `放入构图 · ${page.name}`,
        icon: PanelsTopLeft,
        dividerBefore: index === 0,
        disabled,
        run: () => addPageItem(page, point),
      })),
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
        shortcut: 'Ctrl+Shift+Z',
        disabled: disabled || !state.value?.canRedo,
        run: () => execute({ type: 'history.redo' }),
      },
      {
        label: '框选导出',
        icon: Crop,
        disabled: !items.value.length,
        dividerBefore: true,
        run: toggleArea,
      },
      { label: '适合窗口', icon: Maximize2, run: fit },
    ])
  }

  function openItemMenu(event: MouseEvent, item: CanvasItem): void {
    if (!selectedSet.value.has(item.id)) {
      selectElement(item.id)
    }
    const disabled = state.value?.busy
    const editing = actions.isEditing(item)
    const openIcon = item.kind === 'image' ? Maximize2 : Pencil
    const entries: MenuItem[] = [
      {
        label: editing ? '结束编辑' : primaryActionLabel(item),
        icon: editing ? X : openIcon,
        disabled,
        run: () => (editing ? stopComposition() : openItem(item, item.kind === 'image')),
      },
    ]
    if (item.kind === 'image') {
      entries.push(
        { label: '用图片新建构图', icon: PanelsTopLeft, disabled, run: () => editImage(item) },
        { label: '加入素材库', icon: FolderOpen, disabled, run: () => saveAsReference(item) },
      )
    }
    entries.push({
      label: '重命名元素',
      icon: Type,
      shortcut: 'F2',
      dividerBefore: true,
      disabled,
      run: () => beginRename(item),
    })
    const canCopy = clipboardItems().length > 0
    entries.push(
      { label: '复制', icon: Copy, shortcut: 'Ctrl+C', disabled: !canCopy, run: copyItems },
      {
        label: '创建副本',
        icon: Copy,
        shortcut: 'Ctrl+D',
        disabled: disabled || !canCopy,
        run: () => duplicateItems(),
      },
      {
        label: '引用到 AI',
        icon: AtSign,
        shortcut: '@',
        run: () => actions.quote(selectedIds.value),
      },
    )
    entries.push({ label: '导出 PNG', icon: Download, disabled, run: () => exportItem(item) })
    entries.push({
      label: '从画布移除',
      icon: Trash2,
      shortcut: 'Backspace',
      dividerBefore: true,
      danger: true,
      disabled,
      run: () => removeItems(selectedIds.value),
    })
    openMenu(event, entries)
  }

  function primaryActionLabel(item: CanvasItem): string {
    if (item.kind === 'page') {
      return '编辑构图'
    }
    if (item.kind === 'text') {
      return '编辑文字'
    }
    return '聚焦图片'
  }

  return { openStageMenu, openItemMenu }
}
