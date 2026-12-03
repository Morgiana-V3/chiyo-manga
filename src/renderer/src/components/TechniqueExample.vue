<script setup lang="ts">
import { computed } from 'vue'
import { techniqueArt } from '../../../shared/technique-art'

const props = defineProps<{ id: string; thumbnail?: boolean }>()
const art = computed(() => techniqueArt[props.id])
</script>
<template>
  <figure
    v-if="art"
    class="technique-example"
    :class="{ thumbnail }"
  >
    <img
      :src="'./reference/' + art.file"
      :alt="art.caption"
      loading="lazy"
      draggable="false"
    />
    <figcaption v-if="!thumbnail">{{ art.caption }}</figcaption>
  </figure>
</template>
<style scoped lang="less">
.technique-example {
  margin: 12px 0;

  img {
    display: block;
    width: 100%;
    max-height: 440px;
    object-fit: contain;
    background: #ecebe7;
    border-radius: 4px;
  }

  figcaption {
    margin-top: 6px;
    color: var(--text-muted);
    font-size: 12px;
    line-height: 1.6;
  }
}

.thumbnail {
  margin: 0;

  img {
    aspect-ratio: 16 / 10;
    object-fit: contain;
  }
}
</style>
