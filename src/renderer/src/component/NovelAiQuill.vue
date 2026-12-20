<template>
  <svg
    class="component--novel-ai-quill vector-img"
    :width="size"
    :height="size"
    viewBox="0 0 24 24"
    fill="currentColor"
    aria-hidden="true"
  >
    <path
      fill-rule="evenodd"
      d="M12 1.25 19.7 13l-2.95 5.8h-9.5L4.3 13 12 1.25Zm-.7 3.6v6.5a2 2 0 1 0 1.4 0v-6.5L12 3.8l-.7 1.05ZM7.8 20h8.4v2.5H7.8z"
    />
  </svg>
</template>

<script lang="ts" setup>
/** 绘制 NovelAI 功能使用的羽毛标识，适配菜单和工具栏的图标尺寸。 */
withDefaults(defineProps<{ size?: number | string }>(), { size: 16 })
</script>
