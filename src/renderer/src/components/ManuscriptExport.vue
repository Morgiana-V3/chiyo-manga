<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { adoptedPages } from '../../../shared/model'
import {
  defaultPrintSettings,
  manuscriptExportSettings,
  pressGeometry,
  printSettings,
  type ManuscriptExportSettings,
} from '../../../shared/print-edition'
import { colorStats, residualCount } from '../../../shared/gray-edition'
import { preflight } from '../../../shared/preflight'
import { isLayerVisible, resolvedArtwork } from '../../../shared/layers'
import { imageViewport } from '../../../shared/regions'
import { renderWorkspacePage } from '../print-page'
import { ensureFont } from '../font-loader'
import { layoutBalloonText } from '../balloon-text'
import { useAnimatedDialog } from '../backdrop-close'
import { error, notice, run, state } from '../editor'
import { locateComposition } from '../session'

const props = defineProps<{ format: 'cbz' | 'pdf' }>()
const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()
const closeDialog = useAnimatedDialog(dialog, () => emit('close'))
const project = computed(() => state.value?.project)
const pages = computed(() => (project.value ? adoptedPages(project.value) : []))
const presetKey = 'chiyo.manuscript-export-preset'
function savedPreset() {
  try {
    return printSettings.parse(JSON.parse(localStorage.getItem(presetKey) ?? 'null'))
  } catch {
    return { ...defaultPrintSettings }
  }
}
const settings = ref<ManuscriptExportSettings>({
  format: props.format,
  first: 1,
  last: pages.value.length,
  gray: false,
  name: project.value?.name ?? '',
  print: savedPreset(),
})
const inspected = ref(false)
const exporting = ref(false)
const raster = ref<{ url: string; width: number; height: number }>()
const rasterPageId = ref('')
const rasterBusy = ref(false)
const rasterActual = ref(false)
const pixelRatio = window.devicePixelRatio || 1
const selectedPages = computed(() =>
  pages.value.slice(settings.value.first - 1, settings.value.last),
)
watch(
  [selectedPages, () => project.value?.revision],
  ([pages]) => {
    raster.value = undefined
    if (!pages.some((page) => page.id === rasterPageId.value)) {
      rasterPageId.value = pages[0]?.id ?? ''
    }
  },
  { immediate: true },
)
watch(rasterPageId, () => {
  raster.value = undefined
})
async function previewRaster() {
  const target = selectedPages.value.find((page) => page.id === rasterPageId.value)
  const revision = project.value?.revision
  if (!target || rasterBusy.value) {
    return
  }
  rasterBusy.value = true
  try {
    await run(async () => {
      const url = await renderWorkspacePage(selectedPages.value, target.id)
      if (rasterPageId.value === target.id && project.value?.revision === revision) {
        raster.value = { url, width: target.width, height: target.height }
      }
    })
  } finally {
    rasterBusy.value = false
  }
}
const grayWarnings = ref<string[]>([])
const grayProgress = ref('')
const grayFailure = ref('')
watch(
  [
    () => settings.value.gray,
    () => settings.value.first,
    () => settings.value.last,
    () => project.value?.revision,
    () => project.value?.id,
  ],
  async ([gray], _, onCleanup) => {
    let canceled = false
    onCleanup(() => {
      canceled = true
    })
    grayWarnings.value = []
    grayFailure.value = ''
    grayProgress.value = ''
    if (!gray || !selectedPages.value.length) {
      return
    }
    const first = settings.value.first
    const batch = selectedPages.value
    try {
      for (const [index, page] of batch.entries()) {
        grayProgress.value = '正在检查残色 · P' + (first + index)
        const url = await renderWorkspacePage(batch, page.id)
        if (canceled) {
          return
        }
        const image = new Image()
        image.src = url
        await image.decode()
        if (canceled) {
          return
        }
        const canvas = new OffscreenCanvas(page.width, page.height)
        const context = canvas.getContext('2d', { willReadFrequently: true })!
        context.drawImage(image, 0, 0)
        const count = residualCount(
          colorStats(context.getImageData(0, 0, page.width, page.height).data),
          0,
        )
        if (count) {
          grayWarnings.value.push(
            'P' + (first + index) + ' · 原稿含 ' + count + ' 个非纯灰像素，导出时转为灰度',
          )
        }
      }
    } catch (cause) {
      if (!canceled) {
        grayFailure.value = '残色预检失败：' + String(cause)
      }
    } finally {
      if (!canceled) {
        grayProgress.value = ''
      }
    }
  },
)
const checked = computed(() => {
  const options = manuscriptExportSettings.safeParse(settings.value)
  if (
    !options.success ||
    settings.value.first > settings.value.last ||
    settings.value.last > pages.value.length
  ) {
    return { message: '请填写有效的页范围和出稿参数', warnings: [] }
  }
  const warnings = [...grayWarnings.value]
  if (settings.value.format === 'pdf') {
    try {
      for (const [index, page] of selectedPages.value.entries()) {
        const geometry = pressGeometry({ ...page, ink: null }, options.data.print)
        const number = settings.value.first + index
        const assets = project.value?.assets ?? []
        for (const layer of resolvedArtwork(page, assets, 'final').filter(
          (layer) => layer.kind === 'image' && layer.opacity && isLayerVisible(page.layers, layer),
        )) {
          const asset = assets.find((asset) => asset.id === layer.assetId)
          if (!asset) {
            continue
          }
          const viewport = imageViewport(layer, asset)
          const scale = Math.max(layer.width / viewport.width, layer.height / viewport.height)
          const dpi = Math.min(geometry.effectiveDpi, geometry.effectiveDpi / scale)
          if (dpi < 300 && dpi < geometry.effectiveDpi - 0.5) {
            warnings.push(
              'P' + number + ' · ' + layer.name + ' · 画稿约 ' + Math.round(dpi) + ' DPI',
            )
          }
        }
        if (geometry.effectiveDpi < 300) {
          warnings.push(
            'P' +
              (settings.value.first + index) +
              ' · 成品有效分辨率 ' +
              Math.round(geometry.effectiveDpi) +
              ' DPI',
          )
        }
      }
    } catch (error) {
      return { message: error instanceof Error ? error.message : String(error), warnings }
    }
  }
  return { options: options.data, warnings }
})
const issues = computed(() => {
  if (!project.value || !inspected.value) {
    return []
  }
  const included = new Set(selectedPages.value.map((page) => page.id))
  return preflight(project.value, layoutBalloonText).filter((issue) => included.has(issue.pageId))
})
async function inspect() {
  await run(async () => {
    await Promise.all((project.value?.fonts ?? []).map(ensureFont))
    inspected.value = true
  })
}
function savePreset() {
  if (checked.value.options) {
    localStorage.setItem(presetKey, JSON.stringify(checked.value.options.print))
    notice.value = '已保存印刷预设'
  }
}
async function exportPages() {
  const options = checked.value.options
  const current = project.value
  if (!current || !options || exporting.value || grayProgress.value || grayFailure.value) {
    return
  }
  if (
    document.activeElement instanceof HTMLElement &&
    dialog.value?.contains(document.activeElement)
  ) {
    document.activeElement.blur()
  }
  window.chiyo.setEditing(false)
  exporting.value = true
  try {
    await run(async () => {
      const path = await window.chiyo.exportManuscript(current.id, current.revision, options)
      if (path) {
        notice.value = '已导出：' + path
        closeDialog()
      }
    })
  } finally {
    exporting.value = false
  }
}
function locate(pageId: string, annotationId?: string, layerId?: string) {
  closeDialog()
  void locateComposition(pageId, annotationId, layerId)
}
onMounted(() => {
  dialog.value?.showModal()
  void inspect()
})
</script>

<template>
  <dialog
    ref="dialog"
    class="manuscript-export"
    aria-label="书稿出稿"
    @cancel.prevent="closeDialog()"
    @keydown.stop
  >
    <header class="export-heading">
      <h2>书稿出稿</h2>
      <button
        :disabled="exporting"
        @click="closeDialog()"
      >
        关闭
      </button>
    </header>
    <form @submit.prevent="exportPages">
      <fieldset :disabled="exporting || state?.busy">
        <div class="export-settings">
          <label
            >文件名<input
              v-model="settings.name"
              maxlength="150"
          /></label>
          <label
            >格式<select v-model="settings.format">
              <option value="cbz">漫画 CBZ</option>
              <option value="pdf">印刷 PDF</option>
            </select></label
          >
          <label
            >起始页<input
              v-model.number="settings.first"
              type="number"
              min="1"
              :max="pages.length"
              required
          /></label>
          <label
            >结束页<input
              v-model.number="settings.last"
              type="number"
              min="1"
              :max="pages.length"
              required
          /></label>
          <label
            ><input
              v-model="settings.gray"
              type="checkbox"
            />输出灰度</label
          >
        </div>
        <div
          v-if="settings.format === 'pdf'"
          class="export-settings"
        >
          <label
            >纸张<select v-model="settings.print.paper">
              <option value="native">沿用原稿</option>
              <option value="uniform">统一净裁尺寸</option>
            </select></label
          >
          <template v-if="settings.print.paper === 'uniform'">
            <label
              >净裁宽 · mm<input
                v-model.number="settings.print.width"
                type="number"
                min="10"
                max="1500"
                step="0.1"
                required
            /></label>
            <label
              >净裁高 · mm<input
                v-model.number="settings.print.height"
                type="number"
                min="10"
                max="1500"
                step="0.1"
                required
            /></label>
            <label
              >放置方式<select v-model="settings.print.fit">
                <option value="inside">页内留白</option>
                <option value="contain">完整适配</option>
                <option value="cover">铺满出血区</option>
              </select></label
            >
            <label v-if="settings.print.fit === 'inside'"
              >页内留白 · mm<input
                v-model.number="settings.print.inset"
                type="number"
                min="0"
                max="100"
                step="0.1"
                required
            /></label>
          </template>
          <label
            >四边出血 · mm<input
              v-model.number="settings.print.bleed"
              type="number"
              min="0"
              max="20"
              step="0.1"
              required
          /></label>
          <label
            ><input
              v-model="settings.print.marks"
              type="checkbox"
            />添加裁切标记</label
          >
          <button
            type="button"
            :disabled="!checked.options"
            @click="savePreset"
          >
            保存印刷预设
          </button>
        </div>
      </fieldset>
      <p
        v-if="checked.message || error"
        role="alert"
      >
        {{ checked.message || error }}
      </p>
      <section
        v-if="inspected"
        class="export-check"
        aria-label="出稿预检"
      >
        <p
          v-if="grayProgress || grayFailure"
          role="status"
        >
          {{ grayProgress || grayFailure }}
        </p>
        <strong>所选页面 · {{ issues.length + checked.warnings.length }} 项提示</strong>
        <ul v-if="issues.length || checked.warnings.length">
          <li
            v-for="warning in checked.warnings"
            :key="warning"
          >
            {{ warning }}
          </li>
          <li
            v-for="(issue, index) in issues"
            :key="index"
          >
            <button
              type="button"
              :disabled="exporting"
              @click="locate(issue.pageId, issue.annotationId, issue.layerId)"
            >
              {{ issue.label }}
            </button>
          </li>
        </ul>
      </section>
      <details
        v-if="checked.options"
        class="export-proof"
      >
        <summary>成稿像素校样</summary>
        <div class="proof-tools">
          <label
            >校样页<select
              v-model="rasterPageId"
              :disabled="rasterBusy"
            >
              <option
                v-for="(page, index) in selectedPages"
                :key="page.id"
                :value="page.id"
              >
                P{{ settings.first + index }} · {{ page.name }}
              </option>
            </select></label
          >
          <button
            type="button"
            :disabled="rasterBusy || exporting"
            @click="previewRaster"
          >
            {{ rasterBusy ? '正在生成校样…' : '查看画稿' }}
          </button>
          <label v-if="raster"
            ><input
              v-model="rasterActual"
              type="checkbox"
            />原始像素 100%</label
          >
        </div>
        <div
          v-if="raster"
          class="proof-image"
        >
          <img
            :src="raster.url"
            :width="raster.width"
            :height="raster.height"
            :class="{ actual: rasterActual, gray: settings.gray }"
            :style="{ width: rasterActual ? raster.width / pixelRatio + 'px' : undefined }"
            alt="所选页成稿校样"
          />
        </div>
      </details>
      <footer class="export-footer">
        <button
          type="submit"
          class="primary"
          :disabled="
            !checked.options || exporting || state?.busy || !!grayProgress || !!grayFailure
          "
        >
          {{ exporting ? '正在出稿…' : '导出 ' + settings.format.toUpperCase() }}
        </button>
      </footer>
    </form>
  </dialog>
</template>

<style scoped lang="less">
.manuscript-export {
  width: min(620px, 92vw);
  max-height: 88vh;
  overflow: auto;
  padding: 18px;
  color: var(--text);
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 8px;
}

.manuscript-export::backdrop {
  background: rgb(0 0 0 / 60%);
}

.export-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.export-heading h2 {
  margin: 0;
}

.manuscript-export fieldset {
  padding: 0;
  border: 0;
  margin: 12px 0;
}

.export-settings {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(134px, 1fr));
  align-items: end;
  gap: 8px;
  margin-bottom: 8px;
}

.export-settings input,
.export-settings select {
  max-width: 100%;
}

.export-check {
  max-height: 22vh;
  overflow: auto;
  margin: 12px 0;
}

.export-check button {
  text-align: left;
}

.export-proof {
  margin: 12px 0;
}

.proof-tools {
  display: flex;
  align-items: end;
  flex-wrap: wrap;
  gap: 8px;
  margin: 8px 0;
}

.proof-image {
  max-height: 44vh;
  overflow: auto;
}

.proof-image img {
  display: block;
  height: auto;
  max-width: 100%;
}

.proof-image img.actual {
  max-width: none;
}

.proof-image img.gray {
  filter: grayscale(1);
}

.export-settings label:has(input[type='checkbox']),
.proof-tools label:has(input[type='checkbox']) {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 6px;
}

.export-footer {
  position: sticky;
  bottom: -18px;
  display: flex;
  justify-content: flex-end;
  padding: 9px 0;
  background: var(--surface);
  border-top: 1px solid var(--line);
}
</style>
