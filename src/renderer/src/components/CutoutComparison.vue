<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import type { AssetUsage } from '../../../shared/asset-usage'
import { imageViewport } from '../../../shared/regions'
import { assetUrl, state } from '../editor'
import { inlineAsset, renderPrintPage } from '../print-page'

const props = defineProps<{ name: string; uses: AssetUsage[] }>()
const emit = defineEmits<{ close: []; locate: [use: AssetUsage] }>()
const dialog = ref<HTMLDialogElement>()
const group = ref(0)
const sheets = computed(() => Math.ceil(props.uses.length / 4))
const visible = computed(() => props.uses.slice(group.value * 4, group.value * 4 + 4))
const pairs = ref<{ use: AssetUsage; source: string; printed: string }[]>([])
const message = ref('')
const busy = ref(false)
watch(sheets, (count) => {
  group.value = Math.max(0, Math.min(group.value, count - 1))
})

async function decode(url: string) {
  const image = new Image()
  image.src = url
  await image.decode()
  return image
}

function detail(image: HTMLImageElement, x: number, y: number, span: number) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 192
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(image, x - span / 2, y - span / 2, span, span, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL()
}

watch(
  [visible, () => state.value?.project.revision],
  async ([uses], _, invalidate) => {
    let current = true
    invalidate(() => {
      current = false
    })
    const project = state.value?.project
    if (!project) return
    pairs.value = []
    message.value = ''
    busy.value = true
    try {
      let lastPageId = ''
      let lastSourceId = ''
      let print: HTMLImageElement | undefined
      let source: HTMLImageElement | undefined
      for (const use of uses) {
        const page = project.pages.find((p) => p.id === use.pageId)
        const layer = page?.layers.find((l) => l.id === use.layerId)
        const asset = project.assets.find((a) => a.id === use.assetId)
        if (!page || !layer || !asset) continue
        if (!print || page.id !== lastPageId) {
          print = await decode(await renderPrintPage(page))
          lastPageId = page.id
        }
        if (!current) return
        if (!source || asset.id !== lastSourceId) {
          source = await decode(await inlineAsset(assetUrl(asset.id)))
          lastSourceId = asset.id
        }
        if (!current) return
        const view = imageViewport(layer, asset)
        const angle = (layer.rotation * Math.PI) / 180
        const c = Math.abs(Math.cos(angle))
        const s = Math.abs(Math.sin(angle))
        const span = Math.max(
          layer.width * c + layer.height * s,
          layer.width * s + layer.height * c,
        )
        pairs.value.push({
          use,
          source: detail(
            source,
            view.x + view.width / 2,
            view.y + view.height / 2,
            Math.max(view.width, view.height) * 2,
          ),
          printed: detail(
            print,
            layer.x + layer.width / 2,
            layer.y + layer.height / 2,
            Math.max(32, span * 2),
          ),
        })
      }
    } catch (e) {
      if (current) message.value = e instanceof Error ? e.message : String(e)
    } finally {
      if (current) busy.value = false
    }
  },
  { immediate: true },
)
onMounted(() => dialog.value?.showModal())
</script>
<template>
  <dialog
    ref="dialog"
    class="cutout-comparison"
    aria-label="跨页贴片对照"
    @keydown.stop
    @close="emit('close')"
  >
    <header>
      <h2>{{ name }} · 跨页贴片对照</h2>
      <button @click="dialog?.close()">关闭</button>
    </header>
    <div class="cutout-grid">
      <article
        v-for="pair in pairs"
        :key="pair.use.layerId"
      >
        <h3>第 {{ pair.use.pageNumber }} 页 · {{ pair.use.name }}</h3>
        <div class="cutout-pair">
          <figure>
            <img
              :src="pair.source"
              alt="使用版本的原始设计稿局部"
            />
            <figcaption>设计原图 · v{{ pair.use.version }}</figcaption>
          </figure>
          <figure>
            <img
              :src="pair.printed"
              alt="正式成页局部"
            />
            <figcaption>正式成页</figcaption>
          </figure>
        </div>
        <button
          :disabled="state?.busy"
          @click="emit('locate', pair.use)"
        >
          定位图层
        </button>
      </article>
    </div>
    <p
      v-if="busy"
      role="status"
    >
      正在合成正式页面…
    </p>
    <p
      v-else-if="message"
      role="alert"
    >
      {{ message }}
    </p>
    <p v-else-if="!pairs.length">没有可对照的正式贴片。</p>
    <footer v-if="sheets > 1">
      <button
        :disabled="group === 0"
        @click="group--"
      >
        上一组</button
      ><span>{{ group + 1 }} / {{ sheets }}</span
      ><button
        :disabled="group + 1 >= sheets"
        @click="group++"
      >
        下一组
      </button>
    </footer>
  </dialog>
</template>
<style scoped lang="less">
.cutout-comparison {
  width: min(880px, 92vw);
  max-height: 90vh;
  overflow: auto;
  padding: 18px;
  color: var(--text);
  border: 1px solid var(--line);
  border-radius: 10px;
  background: #25262b;
}

.cutout-comparison::backdrop {
  background: rgb(0 0 0 / 65%);
}

header,
footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

h2,
h3 {
  margin: 0;
}

h2 {
  font-size: 17px;
}

h3 {
  margin-bottom: 6px;
  font-size: 13px;
}

.cutout-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 275px), 1fr));
  gap: 12px;
  margin: 12px 0;
}

article {
  padding: 9px;
  border: 1px solid var(--line);
  border-radius: 6px;
}

.cutout-pair {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
}

figure {
  margin: 0;
}

img {
  display: block;
  width: 100%;
  height: auto;
  image-rendering: pixelated;
}

figcaption {
  margin: 4px 0 6px;
  color: var(--text-muted);
  font-size: 11px;
}
</style>
