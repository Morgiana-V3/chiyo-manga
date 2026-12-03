import { computed, ref, watch, type Ref } from 'vue'
import type { CanvasItem } from './board-items'
export function useBoardSelection(items: Ref<CanvasItem[]>, stage: Ref<HTMLElement | undefined>) {
  const selectedIds = ref<string[]>([])
  const selectedId = computed(() => selectedIds.value.at(-1))
  const selected = computed(() => items.value.find((item) => item.id === selectedId.value))
  const selectedSet = computed(() => new Set(selectedIds.value))
  const selectedItems = computed(() => items.value.filter((item) => selectedSet.value.has(item.id)))
  watch(items, (current) => {
    const available = new Set(current.map((item) => item.id))
    const remaining = selectedIds.value.filter((id) => available.has(id))
    if (remaining.length !== selectedIds.value.length) {
      selectedIds.value = remaining
    }
  })
  function selectElement(id: string | undefined): void {
    if (items.value.some((item) => item.id === id)) {
      setSelection(id ? [id] : [])
      stage.value?.focus({ preventScroll: true })
    } else {
      setSelection([])
    }
  }

  function setSelection(ids: string[]): void {
    if (
      ids.length !== selectedIds.value.length ||
      ids.some((id, index) => id !== selectedIds.value[index])
    ) {
      selectedIds.value = ids
    }
  }

  return {
    selected,
    selectedIds,
    selectedId,
    selectedSet,
    selectedItems,
    selectElement,
    setSelection,
  }
}

export type BoardSelection = ReturnType<typeof useBoardSelection>
