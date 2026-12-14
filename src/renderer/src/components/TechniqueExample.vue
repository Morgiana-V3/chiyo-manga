<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { X } from 'lucide-vue-next'
import { useAnimatedDialog } from '../backdrop-close'
import TechniquePlate from './TechniquePlate.vue'
import { techniqueArt, type TechniqueTrial } from '../../../shared/technique-art'

const props = defineProps<{
  id: string
  thumbnail?: boolean
  trial?: boolean
  busy?: boolean
  currentLayout?: string
}>()
const emit = defineEmits<{ tryLayout: [trial: TechniqueTrial] }>()
const art = computed(() => techniqueArt[props.id])
const selected = ref(-1)
const comparison = computed(() => (props.thumbnail ? undefined : art.value?.compare))
const active = computed(() => comparison.value?.variants[selected.value])
const lightbox = ref<HTMLDialogElement>()
const zoomIndex = ref(-1)
const expanded = ref(false)
const zoomVariant = computed(() => comparison.value?.variants[zoomIndex.value])
const close = useAnimatedDialog(lightbox, () => {
  expanded.value = false
})
function enlarge() {
  // Browsing the comparison must not reorder an active storyboard trial.
  expanded.value = true
  zoomIndex.value = selected.value
  lightbox.value?.showModal()
}
function cycle(offset: number) {
  const length = comparison.value?.variants.length
  if (!length) return
  if (zoomIndex.value < 0) zoomIndex.value = offset > 0 ? 0 : length - 1
  else zoomIndex.value = (zoomIndex.value + offset + length) % length
}
function pick(index: number) {
  selected.value = index
  if (props.trial && active.value?.trial) emit('tryLayout', active.value.trial)
}
watch(
  () => props.currentLayout,
  (layout) => {
    if (active.value?.trial && active.value.trial.layout !== layout) selected.value = -1
  },
)
watch(
  () => props.id,
  () => {
    selected.value = -1
  },
)
</script>
<template>
  <figure
    v-if="art"
    class="technique-example"
    :class="{ thumbnail }"
  >
    <template v-if="comparison">
      <strong>{{ comparison.question }}</strong>
      <div
        class="compare-switch"
        role="group"
        aria-label="对照同一段分镜"
      >
        <button
          type="button"
          :aria-pressed="selected === -1"
          @click="selected = -1"
        >
          全图
        </button>
        <button
          v-for="(item, i) in comparison.variants"
          :key="item.label"
          type="button"
          :aria-pressed="selected === i"
          :disabled="busy && trial && !!item.trial"
          @click="pick(i)"
        >
          {{ trial && item.trial ? '试排' : '' }}{{ item.label }}
        </button>
      </div>
    </template>
    <img
      v-if="thumbnail"
      :src="'./reference/' + art.file"
      :alt="art.caption"
      loading="lazy"
      draggable="false"
    />
    <button
      v-else
      type="button"
      class="open-plate"
      aria-label="放大分镜示例"
      title="放大查看"
      @click="enlarge"
    >
      <TechniquePlate
        :art="art"
        :index="selected"
      />
    </button>
    <figcaption
      v-if="!thumbnail"
      aria-live="polite"
    >
      {{ active?.note ?? art.caption }}
    </figcaption>
  </figure>
  <Teleport
    v-if="!thumbnail && art"
    to="body"
  >
    <dialog
      ref="lightbox"
      class="technique-zoom"
      aria-label="分镜示例放大查看"
      @cancel.prevent="close()"
      @keydown.stop
      @keydown.left.prevent="cycle(-1)"
      @keydown.right.prevent="cycle(1)"
    >
      <header>
        <strong>{{ comparison?.question || '分镜示例' }}</strong>
        <div
          v-if="comparison"
          class="segmented"
          role="group"
          aria-label="切换示例"
        >
          <button
            type="button"
            :aria-pressed="zoomIndex === -1"
            @click="zoomIndex = -1"
          >
            全图
          </button>
          <button
            v-for="(item, i) in comparison.variants"
            :key="item.label"
            type="button"
            :aria-pressed="zoomIndex === i"
            @click="zoomIndex = i"
          >
            {{ item.label }}
          </button>
        </div>
        <button
          type="button"
          aria-label="关闭放大图"
          @click="close()"
        >
          <X :size="16" />
        </button>
      </header>
      <template v-if="expanded">
        <button
          v-if="comparison"
          class="open-plate"
          aria-label="切换下一张示例"
          type="button"
          @click="cycle(1)"
        >
          <TechniquePlate
            :art="art"
            :index="zoomIndex"
          />
        </button>
        <TechniquePlate
          v-else
          :art="art"
          :index="-1"
        />
        <p aria-live="polite">{{ zoomVariant?.note ?? art.caption }}</p>
      </template>
    </dialog>
  </Teleport>
</template>
<style scoped lang="less">
.technique-example {
  margin: 12px 0;

  strong {
    font-size: 13px;
    line-height: 1.6;
  }

  .compare-switch {
    margin: 8px 0;
    display: flex;
    flex-wrap: wrap;
    gap: 5px;

    button {
      min-height: 27px;
      font-size: 12px;
      padding: 3px 8px;
      border-radius: 6px;
      color: var(--text-muted);
    }

    button[aria-pressed='true'] {
      background: var(--accent-soft);
      color: var(--accent);
      border-color: transparent;
    }
  }

  figcaption {
    margin-top: 6px;
    color: var(--text-muted);
    font-size: 12px;
    line-height: 1.6;
  }
}

.open-plate {
  display: block;
  margin: 0;
  padding: 0;
  border: 0;
  width: 100%;
  height: auto;
  max-width: 100%;
  overflow: hidden;
  border-radius: 3px;
  background: transparent;
  cursor: zoom-in;
}

.technique-zoom {
  --example-height: calc(90dvh - 144px);

  color: var(--text);
  background: var(--surface);
  width: min(1150px, 95vw);
  max-height: 94dvh;
  padding: 16px;
  border: 1px solid var(--line-strong);
  border-radius: 12px;
  overflow: auto;

  header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    margin-bottom: 12px;
    font-size: 14px;

    strong {
      margin-right: auto;
    }

    .segmented {
      display: flex;
      flex-wrap: wrap;
    }
  }

  .open-plate {
    cursor: pointer;
  }

  p {
    font-size: 13px;
    line-height: 1.6;
    margin: 10px 0 0;
    color: var(--text-muted);
  }
}

.thumbnail {
  margin: 0;

  img {
    width: 100%;
    display: block;
    background: #ecebe7;
    height: 100%;
    max-height: 260px;
    aspect-ratio: 1.1;
    border-radius: 0;
    object-fit: contain;
  }
}
</style>
