<script setup lang="ts">
import { frameFile, type Frame } from '../board/starter-art'

defineProps<{ frame: Frame }>()
</script>
<template>
  <svg
    class="starter-art"
    aria-hidden="true"
    :viewBox="frame.crop.slice(0, 4).join(' ')"
    preserveAspectRatio="xMidYMid slice"
  >
    <image :href="'./reference/' + frameFile(frame)" />
  </svg>
</template>
<style scoped lang="less">
.starter-art {
  display: block;
  width: 100%;
  height: 100%;
  overflow: hidden;
  pointer-events: none;
}
</style>
