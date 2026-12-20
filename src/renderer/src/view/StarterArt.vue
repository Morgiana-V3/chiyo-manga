<template>
  <svg
    class="view--starter-art starter-art vector-img"
    aria-hidden="true"
    :viewBox="frame.crop.slice(0, 4).join(' ')"
    preserveAspectRatio="xMidYMid slice"
  >
    <image :href="'./reference/' + frameFile(frame)" />
  </svg>
</template>

<script lang="ts" setup>
/** 根据示例画面与裁切参数绘制起步素材，适配卡片和画布的展示区域。 */
import { frameFile, type Frame } from '@/renderer/src/service/starter-art'

defineProps<{ frame: Frame }>()
</script>

<style lang="less" scoped>
:where(.view--starter-art) {
  &.starter-art {
    display: block;
    width: 100%;
    height: 100%;
    overflow: hidden;
    pointer-events: none;
  }
}
</style>
