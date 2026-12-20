<template>
  <details class="view--tail-anchor-editor tail-anchor disclosure">
    <summary class="disclosure-title">说话人落点 · {{ anchorLabel }}</summary>
    <p
      v-if="current?.issue"
      class="desc-text"
      role="status"
    >
      {{ current.issue }}。尾尖保留上次位置。
    </p>
    <label class="field-label"
      >目标画稿<Dropdown
        v-model="chosen"
        aria-label="目标画稿"
        :options="images.map((l) => ({ value: l.id, label: l.name }))"
        @update:model-value="message = ''"
    /></label>
    <template v-if="image && asset">
      <button
        class="control-btn"
        @click="bind()"
      >
        绑定当前尾尖
      </button>
      <p class="desc-text">也可点选原图上的嘴边位置。移动人物或气泡时，尾尖会跟随。</p>
      <svg
        class="vector-img"
        :viewBox="`0 0 ${asset.width} ${asset.height}`"
        :style="{ aspectRatio: asset.width + '/' + asset.height }"
        aria-label="在原图上选择说话人落点"
        @click="pick"
      >
        <image
          :href="assetUrl(asset.id)"
          :width="asset.width"
          :height="asset.height"
        />
        <g v-if="tail.anchor?.layerId === image.id && tail.anchor.assetId === asset.id">
          <circle
            v-for="(stroke, i) in ['white', '#83294a']"
            :key="stroke"
            :cx="tail.anchor.point[0]"
            :cy="tail.anchor.point[1]"
            :r="Math.max(asset.width, asset.height) * 0.025"
            fill="none"
            :stroke="stroke"
            :stroke-width="i ? 2 : 4"
            vector-effect="non-scaling-stroke"
          />
        </g>
      </svg>
    </template>
    <p
      v-else
      class="desc-text"
    >
      请先在本页放入人物画稿。
    </p>
    <p
      v-if="message"
      class="desc-text"
      role="alert"
    >
      {{ message }}
    </p>
    <button
      v-if="tail.anchor"
      class="control-btn"
      @click="save()"
    >
      解除落点，保留尾尖
    </button>
  </details>
</template>

<script lang="ts" setup>
/** 选择气泡尾尖要追踪的角色或位置，预览锚点与气泡的连接。 */
import { computed, ref, watch } from 'vue'

import type { Layer } from '@/shared/model'
import { anchorAtTip, resolveAnchor, type Tail } from '@/shared/lettering/tail-anchor'
import type { Point } from '@/shared/panel/panel-geometry'
import { page, state, assetUrl, layerService } from '@/renderer/src/service/editor'
import Dropdown from '@/renderer/src/component/Dropdown.vue'

const props = defineProps<{ layer: Layer; index: number }>()
const tail = computed(() => props.layer.tails![props.index])
const images = computed(() =>
  (page.value?.layers ?? [])
    .filter((l) => l.kind === 'image' && l.assetId)
    .sort(
      (a, b) =>
        Number(b.parentId === props.layer.parentId) - Number(a.parentId === props.layer.parentId),
    ),
)
const chosen = ref('')
const message = ref('')
watch(
  () => [props.layer.id, tail.value?.anchor?.layerId, props.index],
  () => {
    chosen.value = tail.value?.anchor?.layerId ?? images.value[0]?.id ?? ''
    message.value = ''
  },
  { immediate: true },
)
const image = computed(() => images.value.find((l) => l.id === chosen.value))
const asset = computed(() => state.value?.project.assets.find((a) => a.id === image.value?.assetId))
const current = computed(() =>
  tail.value.anchor && page.value && state.value
    ? resolveAnchor({
        page: page.value,
        assets: state.value.project.assets,
        balloon: props.layer,
        anchor: tail.value.anchor,
      })
    : undefined,
)
const boundName = computed(
  () => images.value.find((l) => l.id === tail.value.anchor?.layerId)?.name,
)
const save = (anchor?: Tail['anchor']) => {
  const tails = props.layer.tails!.map((t, i) => {
    if (i !== props.index) return t
    const next = { ...t }
    if (anchor) {
      next.anchor = anchor
    } else {
      delete next.anchor
    }
    return next
  })
  layerService.patchSelected({ tails })
  message.value = ''
}
const bind = (pixel?: Point) => {
  if (!image.value || !asset.value || !page.value || !state.value) return
  const anchor = pixel
    ? { layerId: image.value.id, assetId: asset.value.id, point: pixel }
    : anchorAtTip({
        balloon: props.layer,
        tail: tail.value,
        image: image.value,
        asset: asset.value,
      })
  const { issue } = resolveAnchor({
    page: page.value,
    assets: state.value.project.assets,
    balloon: props.layer,
    anchor,
  })
  if (issue) {
    message.value = issue
    return
  }
  save(anchor)
}
const pick = (e: MouseEvent) => {
  const svg = e.currentTarget as SVGSVGElement
  const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM()!.inverse())
  bind([p.x, p.y])
}

const anchorLabel = computed(() => {
  if (!tail.value.anchor) return '自由尾尖'
  return current.value?.issue ? '待复核' : boundName.value
})
</script>

<style lang="less" scoped>
:where(.view--tail-anchor-editor) {
  &.tail-anchor {
    flex-basis: 100%;
  }

  &.tail-anchor .disclosure-title {
    cursor: pointer;
  }

  &.tail-anchor .field-label {
    display: block;
    width: 100%;
  }

  &.tail-anchor :where(.vector-img, .lucide) {
    display: block;
    width: 100%;
    max-height: 260px;
    background: #302d30;
    cursor: crosshair;
  }

  &.tail-anchor .desc-text {
    font-size: 12px;
  }
}
</style>
