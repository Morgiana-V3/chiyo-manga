<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ScanLine, WandSparkles, X } from 'lucide-vue-next'
import { whitePaperMatte } from '../../../shared/foreground'
import type { Asset } from '../../../shared/model'
import { state, notifyUndo, assetUrl } from '../editor'
import { useAnimatedDialog } from '../backdrop-close'

const props = defineProps<{
  source: Asset
  revision: number
  layerId: string
  pageId: string
  partial: boolean
  canRepair: boolean
}>()
const emit = defineEmits<{ close: []; repair: [] }>()
const dialog = ref<HTMLDialogElement>()
const close = useAnimatedDialog(dialog, () => emit('close'))
const session = state.value?.documentSession
const recipe = whitePaperMatte(props.source)
const stale = computed(
  () =>
    state.value?.documentSession !== session ||
    state.value?.project.revision !== props.revision ||
    props.source.id !== recipe.sourceId ||
    props.source.sha256 !== recipe.sourceHash,
)
const preview = ref('')
const original = ref(false)
const pending = ref(false)
const saving = ref(false)
const failure = ref('')
const showSource = computed(() => original.value || !preview.value)
const busy = computed(() => !!state.value?.busy || stale.value || saving.value)
function message(e: unknown) {
  return (e instanceof Error ? e.message : '未能提取前景，请重试。').replace(
    /^Error invoking remote method '[^']+': (Error: )?/,
    '',
  )
}
async function render() {
  if (pending.value || busy.value) return
  pending.value = true
  failure.value = ''
  try {
    const result = await window.chiyo.foreground(recipe, props.revision, false)
    if (!result.url) throw new Error('未生成预览，请重试。')
    preview.value = result.url
    original.value = false
  } catch (cause) {
    failure.value = message(cause)
  } finally {
    pending.value = false
  }
}
async function save() {
  if (busy.value || pending.value || !preview.value) return
  saving.value = true
  try {
    const result = await window.chiyo.extractForeground(
      recipe,
      props.revision,
      props.pageId,
      props.layerId,
      props.partial,
    )
    if (!result.assetId) throw new Error('未能写入透明前景。')
    notifyUndo(props.partial ? '已为局部出格应用透明前景' : '已新建透明前景层')
    close()
  } catch (cause) {
    failure.value = message(cause)
  } finally {
    saving.value = false
  }
}
onMounted(() => {
  dialog.value?.showModal()
  void render()
})
</script>
<template>
  <Teleport to="body">
    <dialog
      ref="dialog"
      class="paper-dialog cutout-dialog"
      aria-label="自动去白底"
      tabindex="-1"
      @keydown.stop
      @cancel.prevent="!saving && close()"
    >
      <header>
        <ScanLine :size="18" />
        <h2>自动去白底</h2>
        <span>{{ source.name }}</span>
        <button
          type="button"
          class="icon-button"
          aria-label="关闭去白底"
          :disabled="saving"
          @click="close()"
        >
          <X :size="17" />
        </button>
      </header>
      <section>
        <div class="cutout-stage">
          <img
            :src="showSource ? assetUrl(source.id) : preview"
            :alt="showSource ? '原稿' : '透明前景预览'"
            draggable="false"
          />
        </div>
        <div
          v-if="preview"
          class="segmented"
          role="group"
          aria-label="前景对照"
        >
          <button
            :aria-pressed="showSource"
            @click="original = true"
          >
            原稿
          </button>
          <button
            :aria-pressed="!showSource"
            @click="original = false"
          >
            透明前景
          </button>
        </div>
        <p
          v-if="stale"
          role="alert"
        >
          工程已变化，请重新打开自动去白底。
        </p>
        <p
          v-else-if="failure"
          role="alert"
        >
          {{ failure }}
          <button
            v-if="!preview"
            :disabled="busy"
            @click="render"
          >
            重试
          </button>
        </p>
        <p
          v-else-if="pending"
          role="status"
        >
          正在分离白底…
        </p>
        <p v-else>
          只在本机移除与图边相连的白底。{{
            partial ? '仅用于圈选的出格部分。' : '透明前景将放在新图层，原稿保留。'
          }}
        </p>
      </section>
      <footer>
        <button
          v-if="canRepair"
          type="button"
          class="repair"
          :disabled="busy"
          title="返回原稿圈选修改范围，不发送图片"
          @click="close(() => emit('repair'))"
        >
          <WandSparkles :size="15" />转到 AI 修稿
        </button>
        <button
          :disabled="saving"
          @click="close()"
        >
          取消
        </button>
        <button
          class="primary"
          :disabled="pending || busy || !preview"
          @click="save"
        >
          {{ saving ? '正在写入…' : partial ? '用于局部出格' : '新建前景层' }}
        </button>
      </footer>
    </dialog>
  </Teleport>
</template>
<style scoped lang="less">
@import url('../board/page-layout-dialog.less');

.cutout-dialog {
  width: min(740px, 94vw);
  height: min(700px, 90vh);
}

section {
  grid-template-rows: minmax(0, 1fr) auto auto;
  gap: 12px;
}

.cutout-stage {
  min-height: 0;
  display: grid;
  place-items: center;
  grid-template: minmax(0, 1fr) / minmax(0, 1fr);
  background: var(--surface-raised);
  overflow: hidden;
  border-radius: 6px;
}

.cutout-stage img {
  display: block;
  max-width: 100%;
  max-height: 100%;
  background: repeating-conic-gradient(#515157 0% 25%, #424249 0% 50%) 0 0 / 18px 18px;
}

.segmented {
  justify-self: center;
}

p {
  margin: 0;
  text-align: center;
  font-size: 13px;
  color: var(--text-muted);
}

p[role='alert'] {
  color: var(--danger);
}

footer {
  justify-content: flex-end;
}

.repair {
  margin-right: auto;
}
</style>
