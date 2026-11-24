<script setup lang="ts">
import { onMounted, onBeforeUnmount, computed, ref, watch } from 'vue'
import type { Asset } from '../../../shared/model'
import type { Matte } from '../../../shared/foreground'
import { assetUrl, state } from '../editor'
const props = defineProps<{ asset: Asset }>()
const emit = defineEmits<{ close: []; saved: [id: string] }>()
const source = state.value!.project.assets.find(
  (a) => a.id === (props.asset.matte?.sourceId ?? props.asset.id),
)!
const recipe = ref<Matte>(
  props.asset.matte
    ? JSON.parse(JSON.stringify(props.asset.matte))
    : { sourceId: source.id, sourceHash: source.sha256, threshold: 215, gap: 1, marks: [] },
)
const dialog = ref<HTMLDialogElement>()
const url = ref('')
const previewKey = ref('')
const failure = ref('')
const busy = ref(false)
const mode = ref<Matte['marks'][number]['mode']>('clearArea')
const radius = ref(8)
const backdrop = ref('dark')
const original = ref(false)
const key = computed(() => JSON.stringify(recipe.value))
let queued = false
let disposed = false
let timer: ReturnType<typeof setTimeout>
async function preview() {
  if (busy.value) {
    queued = true
    return
  }
  if (disposed || !state.value) return
  const request = key.value
  queued = false
  busy.value = true
  failure.value = ''
  try {
    const answer = await window.chiyo.foreground(
      JSON.parse(request),
      state.value.project.revision,
      false,
    )
    if (!disposed && request === key.value) {
      url.value = answer.url!
      previewKey.value = request
    }
  } catch (e) {
    failure.value = String(e)
  } finally {
    busy.value = false
    if (queued && !disposed) void preview()
  }
}
watch(key, () => {
  clearTimeout(timer)
  timer = setTimeout(preview, 150)
})
onMounted(() => {
  dialog.value?.showModal()
  void preview()
})
onBeforeUnmount(() => {
  disposed = true
  clearTimeout(timer)
})
function mark(event: MouseEvent) {
  if (original.value || !url.value || recipe.value.marks.length >= 256) return
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
  recipe.value.marks.push({
    mode: mode.value,
    x: Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)),
    y: Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height)),
    radius: Math.min(0.08, Math.max(0.001, radius.value / Math.min(source.width, source.height))),
  })
}
async function save() {
  if (!state.value || busy.value || previewKey.value !== key.value) return
  busy.value = true
  failure.value = ''
  try {
    const answer = await window.chiyo.foreground(
      JSON.parse(key.value),
      state.value.project.revision,
      true,
    )
    if (answer.assetId) {
      state.value = await window.chiyo.state()
      emit('saved', answer.assetId)
    }
  } catch (e) {
    failure.value = String(e)
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <dialog
    ref="dialog"
    aria-label="白底前景提取"
    class="matte-dialog"
    @close="emit('close')"
  >
    <header class="section-heading">
      <h2>白底前景提取</h2>
      <button @click="dialog?.close()">关闭</button>
    </header>
    <p>{{ source.name }} · {{ source.width }} × {{ source.height }}</p>
    <div class="matte-workspace">
      <div
        class="matte-stage"
        :class="backdrop"
      >
        <img
          v-if="original || url"
          :src="original ? assetUrl(source.id) : url"
          alt="前景提取预览"
          draggable="false"
          @click="mark"
        />
      </div>
      <div class="matte-controls">
        <label
          >预览底色<select v-model="backdrop">
            <option value="dark">深灰</option>
            <option value="gray">中灰</option>
            <option value="light">浅灰</option>
          </select></label
        >
        <label
          ><input
            v-model="original"
            type="checkbox"
          />对照白底原稿</label
        >
        <label
          >白底阈值 {{ recipe.threshold
          }}<input
            v-model.number="recipe.threshold"
            type="range"
            min="150"
            max="254"
            aria-label="白底阈值"
        /></label>
        <label
          >封闭线缝<select v-model.number="recipe.gap">
            <option
              v-for="n in [0, 1, 2, 3]"
              :key="n"
              :value="n"
            >
              {{ n }} 像素
            </option>
          </select></label
        >
        <label
          ><input
            v-model="recipe.onlyMarkedBackground"
            type="checkbox"
          />只清除点选的白底</label
        >
        <p v-if="recipe.onlyMarkedBackground">用「清除白区」点背景，可保留接触纸边的白衣或手臂。</p>
        <label
          >点击画稿修正<select v-model="mode">
            <option value="clearArea">清除白区</option>
            <option value="protect">恢复原稿圆点</option>
            <option value="erase">擦除圆点</option>
          </select></label
        >
        <label v-if="mode !== 'clearArea'"
          >圆点半径 {{ radius }} 像素<input
            v-model.number="radius"
            type="range"
            min="1"
            :max="Math.max(1, Math.floor(Math.min(source.width, source.height) * 0.08))"
        /></label>
        <button
          :disabled="!recipe.marks.length"
          @click="recipe.marks.pop()"
        >
          撤销修正（{{ recipe.marks.length }}）
        </button>
        <p aria-live="polite">
          {{
            failure ||
            (busy ? '正在处理画稿…' : previewKey === key ? '预览已更新' : '正在更新预览…')
          }}
        </p>
        <button
          v-if="failure"
          @click="preview"
        >
          重新预览
        </button>
        <button
          :disabled="busy || !url || previewKey !== key"
          @click="save"
        >
          保存为透明前景
        </button>
      </div>
    </div>
  </dialog>
</template>
<style scoped>
.matte-dialog {
  width: min(920px, 94vw);
  max-height: 92vh;
  padding: 20px;
}

.matte-workspace {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 190px;
  gap: 16px;
}

.matte-stage {
  display: grid;
  place-items: center;
  min-height: 200px;
}

.matte-stage.dark {
  background: #282b30;
}

.matte-stage.gray {
  background: #81858b;
}

.matte-stage.light {
  background: #e1e3e5;
}

.matte-stage img {
  display: block;
  width: auto;
  height: auto;
  max-width: 100%;
  max-height: 62vh;
  cursor: crosshair;
}

.matte-controls {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.matte-controls label {
  display: block;
}

.matte-controls select,
.matte-controls input[type='range'] {
  width: 100%;
}
</style>
