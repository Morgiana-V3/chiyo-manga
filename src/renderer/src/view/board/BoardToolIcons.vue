<template>
  <GptBlossom
    v-if="name === 'gpt'"
    class="view--board-tool-icons"
    :size="size"
  />
  <NovelAiQuill
    v-else-if="name === 'vfive'"
    class="view--board-tool-icons"
    :size="size"
  />
  <svg
    v-else
    class="view--board-tool-icons vector-img"
    :width="size"
    :height="size"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.65"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path :d="paths[name]" />
  </svg>
</template>

<script lang="ts" setup>
/** 根据节点类型选择对应的工具图标，供工具栏与菜单共用。 */
import GptBlossom from '@/renderer/src/component/GptBlossom.vue'
import NovelAiQuill from '@/renderer/src/component/NovelAiQuill.vue'

const paths = {
  prompt: 'M4 4h16v12H9l-5 4z M8 8h8 M8 12h5',
  positions:
    'M4 9V4h5m6 0h5v5m0 6v5h-5M9 20H4v-5 M15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0 M7 17a5.5 4 0 0 1 10 0',
  params: 'M3 7h6m4 0h8M3 17h10m4 0h4 M9 4v6m4 4v6',
  references: 'M4 5h16v14H4z M4 16l5-5 4 4 3-3 4 4 M15 9h1',
  versions: 'm3 8 9-5 9 5-9 5z M3 12l9 5 9-5 M3 16l9 5 9-5',
  generate: 'm7 4 13 8-13 8z',
  stop: 'M6 6h12v12H6z',
  rename: 'M4 17 16 5l3 3L7 20H4z M14 7l3 3',
  remove: 'M3 6h18 M9 6V3h6v3 M6 6l1 14h10l1-14 M10 10v6m4-6v6',
  composition: 'M3 4h18v16H3z M12 4v16 M12 12h9',
  text: 'M4 5h16 M12 5v14 M8 19h8',
  duplicate: 'M8 8h12v12H8z M4 15V4h11',
  export: 'M12 15V3m-4 4 4-4 4 4 M4 14v6h16v-6',
  quote: 'M16 9v6q4 2 5-3a9 9 0 1 0-5 8 M16 12a4 4 0 1 0-8 0 4 4 0 1 0 8 0',
}
withDefaults(defineProps<{ name: keyof typeof paths | 'gpt' | 'vfive'; size?: number }>(), {
  size: 14,
})
</script>
