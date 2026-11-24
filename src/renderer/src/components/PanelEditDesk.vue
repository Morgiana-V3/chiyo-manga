<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import type { Layer, Page } from '../../../shared/model'
import type { PanelEdit } from '../../../shared/draft-schema'
import { panelSignature } from '../../../shared/draft-studio'
import { canvasPanelSource } from '../../../shared/canvas-panel'
import type { Point } from '../../../shared/panel-geometry'
import { assetUrl, state, execute, error, referenceLibrary as library } from '../editor'
import { renderPanelInk, printHash } from '../print-page'
const props = defineProps<{ page: Page; panel: Layer; source: 'draft' | 'canvas' }>()
const anchor = computed(() => props.page.approvedDraft)
const project = computed(() => state.value!.project)
const base = computed(() => project.value.assets.find((a) => a.id === anchor.value?.assetId))
const style = computed(() => library.value.find((a) => a.id === anchor.value?.styleId))
const instruction = ref(props.panel.editBrief?.instruction ?? '')
const refIds = ref(
  (props.panel.editBrief?.referenceIds ?? props.panel.referenceIds).filter(
    (id) => id !== anchor.value?.styleId && library.value.some((a) => a.id === id),
  ),
)
const ids = computed(() => [
  ...new Set([...refIds.value, ...(style.value ? [style.value.id] : [])]),
])
const returns = computed(() =>
  project.value.assets
    .filter(
      (a) =>
        a.panelEdit?.pageId === props.page.id &&
        a.panelEdit.panelId === props.panel.id &&
        (a.panelEdit.source ?? 'draft') === props.source,
    )
    .reverse(),
)
const pick = ref(returns.value[0]?.id ?? '')
const candidate = computed(() => returns.value.find((a) => a.id === pick.value))
const adopted = computed(
  () =>
    !!candidate.value &&
    props.page.layers.some(
      (l) => l.parentId === props.panel.id && l.assetId === candidate.value?.id,
    ),
)
const busy = ref(false)
const ready = ref(false)
const key = ref('')
const message = ref('')
const zoom = ref(false)
const refresh = ref(0)
const preview = ref<{ url: string; hash: string; signature: string }>()
const previewError = ref('')
const capture = computed(() => {
  if (props.source !== 'canvas') return
  try {
    return { signature: canvasPanelSource(props.page, props.panel).signature }
  } catch (e) {
    return { error: String(e) }
  }
})
watch(
  [() => capture.value?.signature, () => capture.value?.error, refresh],
  async (_, __, onCleanup) => {
    let active = true
    onCleanup(() => {
      active = false
    })
    preview.value = undefined
    previewError.value = capture.value?.error ?? ''
    const signature = capture.value?.signature
    if (!signature) return
    try {
      const url = await renderPanelInk(props.page, props.panel)
      const hash = await printHash(url)
      if (active) preview.value = { url, hash, signature }
    } catch (e) {
      if (active) previewError.value = String(e)
    }
  },
  { immediate: true },
)
const stale = computed(() => {
  const req = candidate.value?.panelEdit
  return (
    req?.source === 'canvas' &&
    (req.signature !== preview.value?.signature || req.sourceHash !== preview.value?.hash)
  )
})
const enabled = computed(
  () =>
    instruction.value.trim() &&
    !busy.value &&
    !state.value?.busy &&
    (props.source === 'canvas'
      ? !!preview.value
      : refIds.value.some((id) => library.value.some((a) => a.id === id && a.kind !== 'style'))),
)
const outline = (p: Point[]) => p.map((v) => v.join(',')).join(' ')
onMounted(async () => {
  ready.value = await window.chiyo.studioKey()
})
async function updateKey() {
  ready.value = await window.chiyo.studioKey(key.value)
  key.value = ''
}
async function edit(mode: 'api' | 'export' | 'import') {
  if (!enabled.value) return
  busy.value = true
  message.value = ''
  try {
    const l = props.panel
    const brief = { instruction: instruction.value.trim(), referenceIds: ids.value }
    const common = { ...brief, pageId: props.page.id, panelId: l.id }
    const req: PanelEdit =
      props.source === 'canvas'
        ? {
            ...common,
            source: 'canvas',
            sourceHash: preview.value!.hash,
            signature: preview.value!.signature,
          }
        : { ...common, draftId: base.value!.id, signature: panelSignature(props.page, l) }
    if (JSON.stringify(l.editBrief) !== JSON.stringify(brief)) {
      await execute({ type: 'layer.update', id: l.id, patch: { editBrief: brief } })
      if (error.value) throw new Error(error.value)
    }
    const result = await window.chiyo.studioEdit(
      JSON.parse(JSON.stringify(req)),
      project.value.revision,
      mode,
    )
    if (result?.assetId) {
      state.value = await window.chiyo.state()
      pick.value = result.assetId
      message.value = '返图已进入本格候选，请核对后采用。'
    } else if (result?.file) message.value = '编辑包已保存：' + result.file
  } catch (e) {
    message.value = String(e)
  } finally {
    busy.value = false
  }
}
async function adopt() {
  if (!candidate.value || stale.value || busy.value) return
  busy.value = true
  try {
    await execute({ type: 'draft.adopt', assetId: candidate.value.id })
    message.value = error.value || '已采用本格返图'
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <section class="panel-edit">
    <h3>{{ panel.name }} · GPT 单格修订</h3>
    <p v-if="source === 'draft' && panel.draftFrame">
      底稿局部 {{ panel.draftFrame.width }} × {{ panel.draftFrame.height }} px · 出稿
      {{ Math.ceil(panel.width) }} × {{ Math.ceil(panel.height) }} px
    </p>
    <template v-if="source === 'canvas'">
      <figure v-if="preview && !candidate">
        <figcaption>将发送的格内墨稿</figcaption>
        <img
          :src="preview.url"
          alt="格内墨稿预览"
        />
      </figure>
      <p>输入包含格内可见笔画和画稿，分层文字与气泡单独保留。采用时会新建裁切到本格的修订层。</p>
      <p
        v-if="previewError"
        role="alert"
      >
        {{ previewError }} <button @click="refresh++">重新取景</button>
      </p>
    </template>
    <fieldset>
      <legend>参考素材{{ source === 'canvas' ? '（可选）' : '' }}</legend>
      <label
        v-for="a in library.filter((a) => a.id !== anchor?.styleId)"
        :key="a.id"
        ><input
          v-model="refIds"
          type="checkbox"
          :value="a.id"
        />{{ a.name }}</label
      >
    </fieldset>
    <p v-if="anchor?.toneLpi">本页网点标尺 · {{ anchor.toneLpi }} LPI / 45° · {{ page.dpi }} DPI</p>
    <p v-if="style">本页画风母版 · {{ style.name }}</p>
    <label
      >替换要求<textarea
        v-model="instruction"
        maxlength="2500"
        rows="3"
        placeholder="写下要修改的内容，以及需要保留的线条、动作或取景。"
      />
    </label>
    <details>
      <summary>OpenAI API 会话凭证{{ ready ? ' · 已设置' : '' }}</summary>
      <input
        v-model="key"
        type="password"
        placeholder="OpenAI API Key"
        autocomplete="off"
      /><button @click="updateKey">更新本次凭证</button>
    </details>
    <div class="cut-tools">
      <button
        :disabled="!enabled || !ready"
        @click="edit('api')"
      >
        提交 GPT 单格编辑</button
      ><button
        :disabled="!enabled"
        @click="edit('export')"
      >
        导出单格编辑包…</button
      ><button
        :disabled="!enabled"
        @click="edit('import')"
      >
        导入编辑包返图…
      </button>
    </div>
    <small
      >编辑包包含遮去格外内容的底稿、选中的设定图、画风图和编辑要求，可交给外部 GPT
      编辑后回传。</small
    >
    <template v-if="returns.length"
      ><label
        >本格返图<select v-model="pick">
          <option
            v-for="a in returns"
            :key="a.id"
            :value="a.id"
          >
            {{ a.name }} · {{ a.createdAt }}
          </option>
        </select></label
      ></template
    >
    <div
      v-if="candidate"
      class="edit-compare"
    >
      <figure>
        <figcaption>{{ source === 'canvas' ? '当前格内墨稿' : '锚定底稿' }}</figcaption>
        <img
          v-if="source === 'canvas' && preview"
          :src="preview.url"
          alt="当前格内墨稿"
        />
        <svg
          v-else-if="base && panel.draftFrame"
          :viewBox="
            [
              panel.draftFrame.left,
              panel.draftFrame.top,
              panel.draftFrame.width,
              panel.draftFrame.height,
            ].join(' ')
          "
        >
          <defs>
            <clipPath id="draft-proof-clip">
              <polygon
                :points="
                  outline(
                    panel.draftFrame.vertices.map(([x, y]) => [
                      panel!.draftFrame!.left + x * panel!.draftFrame!.width,
                      panel!.draftFrame!.top + y * panel!.draftFrame!.height,
                    ]),
                  )
                "
              />
            </clipPath>
          </defs>
          <image
            clip-path="url(#draft-proof-clip)"
            :href="assetUrl(base.id)"
            :width="base.width"
            :height="base.height"
          />
        </svg>
      </figure>
      <figure>
        <figcaption>GPT 候选 · {{ candidate.width }} × {{ candidate.height }}</figcaption>
        <img
          :src="assetUrl(candidate.id)"
          alt="本格返图"
        />
      </figure>
    </div>
    <template v-if="candidate"
      ><button @click="zoom = !zoom">{{ zoom ? '收起' : '按成页像素核对线条与网点' }}</button>
      <div
        v-if="zoom"
        class="pixel-proof"
      >
        <img
          :src="assetUrl(candidate.id)"
          :width="Math.ceil(panel.width)"
          alt="成页像素预览"
        /><img
          v-if="style"
          :src="assetUrl(style.id)"
          :width="style.width"
          alt="母版原始像素"
        />
      </div>
      <button
        :disabled="adopted || stale || busy || state?.busy"
        @click="adopt"
      >
        {{ adopted ? '已采用' : stale ? '取景已变化，请重新准备候选' : '采用此返图到本格' }}
      </button></template
    >
    <p
      v-if="busy"
      role="status"
    >
      正在准备或等待本格返图…
    </p>
    <p
      v-if="message"
      role="status"
    >
      {{ message }}
    </p>
  </section>
</template>
<style scoped>
.panel-edit,
.panel-edit > label {
  display: grid;
  gap: 7px;
  min-width: 0;
}

.panel-edit fieldset {
  max-height: 150px;
  overflow: auto;
  display: grid;
}

.cut-tools {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}

.panel-edit figure {
  margin: 0;
}

.panel-edit :where(figure) img {
  width: 100%;
  max-height: 220px;
  object-fit: contain;
}

.edit-compare {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
}

.edit-compare figure {
  margin: 0;
  min-width: 0;
}

.edit-compare img,
.edit-compare svg {
  width: 100%;
  height: 150px;
  object-fit: contain;
}

.pixel-proof {
  max-height: 210px;
  overflow: auto;
}

.pixel-proof img {
  display: block;
  max-width: none;
}
</style>
