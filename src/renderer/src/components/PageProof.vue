<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { assetLabels, type DesignProof } from '../../../shared/model'
import {
  featureTargets,
  featureKey,
  featureIssue,
  type FeatureTarget,
} from '../../../shared/design-features'
import { panelPoints } from '../../../shared/panel-geometry'
import type { Point } from '../../../shared/panel-geometry'
import { assetUrl, execute, page, state, error } from '../editor'
import { printHash, renderPrintPage, featureShotHash } from '../print-page'
import ProofDetail from './ProofDetail.vue'
import ImageArtwork from './ImageArtwork.vue'
import { designCutout } from '../../../shared/design-cutout'

const props = defineProps<{
  queueMode?: boolean
  initialProofId?: string
  initialReferenceId?: string
  initialFeatureId?: string
  initialPanelId?: string
}>()
const emit = defineEmits<{ close: []; advance: [] }>()
const dialog = ref<HTMLDialogElement>()
const targetId = page.value?.id
const proofPage = computed(() => state.value?.project.pages.find((p) => p.id === targetId))
const designs = computed(
  () => state.value?.project.assets.filter((a) => a.kind !== 'artwork') ?? [],
)
const bound = new Set(proofPage.value?.layers.flatMap((layer) => layer.referenceIds))
const referenceId = ref((designs.value.find((a) => bound.has(a.id)) ?? designs.value[0])?.id ?? '')
const reference = computed(() => designs.value.find((a) => a.id === referenceId.value))
const pageFocus = ref<Point>([0.5, 0.5])
const referenceFocus = ref<Point>([0.5, 0.5])
const pageSpan = ref(160)
const referenceSpan = ref(160)
const cutting = ref(false)
const contour = ref<Point[]>([])
const stampWidth = ref(48)
const grayscale = ref(true)
const stampId = ref(crypto.randomUUID())
const stamp = computed(() => {
  if (cutting.value && reference.value && proofPage.value)
    return designCutout(
      reference.value,
      proofPage.value,
      contour.value,
      pageFocus.value,
      stampWidth.value,
      grayscale.value,
      stampId.value,
    )
  return undefined
})
function startCutout() {
  cutting.value = true
  contour.value = []
  stampId.value = crypto.randomUUID()
}
async function placeCutout() {
  if (!stamp.value || targetId !== page.value?.id || saving.value) return
  saving.value = true
  try {
    await execute({ type: 'layer.add', layer: stamp.value })
    if (error.value) message.value = error.value
    else {
      cutting.value = false
      message.value = '已放入独立贴片图层'
    }
  } finally {
    saving.value = false
  }
}
watch(referenceId, () => {
  contour.value = []
})
const source = ref('')
const pageHash = ref('')
const shotHashes = ref<Record<string, string>>({})
const message = ref('')
const saving = ref(false)
const note = ref('')
const verdict = ref<DesignProof['verdict']>('revise')
const editingId = ref('')
const targets = computed(() =>
  proofPage.value ? featureTargets(proofPage.value, state.value?.project.assets ?? []) : [],
)
const featureSelection = ref('')
const choices = computed(() => targets.value.filter((t) => t.reference.id === referenceId.value))
const target = computed(() => choices.value.find((t) => t.key === featureSelection.value))
const feature = computed<DesignProof['feature']>(() => {
  const t = target.value
  return t?.view.requirement
    ? { view: { ...t.view, requirement: t.view.requirement }, panelId: t.panel?.id ?? null }
    : undefined
})
const positionIssue = computed(() => {
  if (!featureSelection.value) return ''
  if (!feature.value || !proofPage.value)
    return '这项特征已移除，请选择当前画格的特征或移除旧记录。'
  return featureIssue(
    {
      feature: feature.value,
      referenceId: referenceId.value,
      pageFocus: pageFocus.value,
      referenceFocus: referenceFocus.value,
      verdict: verdict.value,
    },
    targets.value,
    proofPage.value,
  )
})
function prepare(t: FeatureTarget) {
  featureSelection.value = t.key
  referenceFocus.value = [
    (t.view.left + t.view.width / 2) / t.reference.width,
    (t.view.top + t.view.height / 2) / t.reference.height,
  ]
  referenceSpan.value = Math.min(1024, Math.max(32, t.view.width, t.view.height))
  if (t.panel && proofPage.value) {
    pageFocus.value = [
      Math.max(0, Math.min(1, (t.panel.x + t.panel.width / 2) / proofPage.value.width)),
      Math.max(0, Math.min(1, (t.panel.y + t.panel.height / 2) / proofPage.value.height)),
    ]
  }
}
function chooseFeature(key: string) {
  const t = choices.value.find((t) => t.key === key)
  if (!t) {
    reset()
    return
  }
  const prior = proofPage.value?.proofs?.find(
    (p) =>
      p.referenceId === referenceId.value &&
      p.feature &&
      featureKey(p.feature.view.id, p.feature.panelId) === key,
  )
  if (prior) {
    selectProof(prior)
    if (featureIssue(prior, targets.value, proofPage.value!)) prepare(t)
  } else {
    reset()
    prepare(t)
  }
}
let sequence = 0
const latest = computed(() =>
  JSON.stringify([
    proofPage.value?.width,
    proofPage.value?.height,
    proofPage.value?.layers,
    targets.value.map((t) => [t.reference.id, t.panel?.id, t.view]),
  ]),
)
watch(
  latest,
  async () => {
    const p = proofPage.value
    if (!p) return
    const current = ++sequence
    pageHash.value = ''
    shotHashes.value = {}
    source.value = ''
    message.value = ''
    try {
      const url = await renderPrintPage(p)
      const digest = await printHash(url)
      const hashes: Record<string, string> = {}
      const panels = new Map(
        targets.value.flatMap((t) => (t.panel ? [[t.panel.id, t.panel] as const] : [])),
      )
      for (const panel of panels.values()) {
        if (sequence !== current) return
        hashes[panel.id] = await featureShotHash(p, panel)
      }
      if (sequence !== current) return
      shotHashes.value = hashes
      pageHash.value = digest
      source.value = url
    } catch (e) {
      if (sequence === current) message.value = e instanceof Error ? e.message : String(e)
    }
  },
  { immediate: true },
)
watch(
  () => page.value?.id,
  (id) => {
    if (id !== targetId) dialog.value?.close()
  },
)
function status(proof: DesignProof) {
  if (!pageHash.value) return '比对中'
  const issue = proofPage.value ? featureIssue(proof, targets.value, proofPage.value) : ''
  if (issue) return issue
  if (
    (proof.feature?.shotHash && proof.feature.panelId
      ? proof.feature.shotHash !== shotHashes.value[proof.feature.panelId]
      : proof.pageHash !== pageHash.value) ||
    designs.value.find((a) => a.id === proof.referenceId)?.sha256 !== proof.referenceHash
  )
    return '画面已变 · 需复核'
  return { match: '该处符合', revise: '该处待修', hidden: '本格不可见' }[proof.verdict]
}
function selectProof(proof: DesignProof) {
  cutting.value = false
  editingId.value = proof.id
  referenceId.value = proof.referenceId
  pageFocus.value = [...proof.pageFocus]
  referenceFocus.value = [...proof.referenceFocus]
  pageSpan.value = proof.pageSpan
  referenceSpan.value = proof.referenceSpan
  verdict.value = proof.verdict
  featureSelection.value = proof.feature
    ? featureKey(proof.feature.view.id, proof.feature.panelId)
    : ''
  note.value = proof.note
}
function reset() {
  cutting.value = false
  featureSelection.value = ''
  editingId.value = ''
  note.value = ''
  verdict.value = 'revise'
}
async function save(advance = false) {
  const design = reference.value
  if (
    !design ||
    !pageHash.value ||
    !targetId ||
    !note.value.trim() ||
    saving.value ||
    positionIssue.value
  )
    return
  saving.value = true
  const id = editingId.value || crypto.randomUUID()
  try {
    await execute({
      type: 'proof.set',
      pageId: targetId,
      proof: {
        id,
        referenceId: design.id,
        feature: feature.value
          ? {
              ...feature.value,
              shotHash: target.value?.panel ? shotHashes.value[target.value.panel.id] : undefined,
            }
          : undefined,
        referenceHash: design.sha256,
        pageHash: pageHash.value,
        pageFocus: [...pageFocus.value],
        referenceFocus: [...referenceFocus.value],
        pageSpan: pageSpan.value,
        referenceSpan: referenceSpan.value,
        verdict: verdict.value,
        note: note.value.trim(),
      },
    })
    if (error.value) message.value = error.value
    else {
      editingId.value = id
      message.value = '核对记录已写入工程'
      if (advance) emit('advance')
    }
  } finally {
    saving.value = false
  }
}
async function remove() {
  if (!editingId.value || !targetId) return
  await execute({ type: 'proof.remove', pageId: targetId, id: editingId.value })
  if (error.value) message.value = error.value
  else reset()
}
onMounted(() => {
  const proof = proofPage.value?.proofs?.find((p) => p.id === props.initialProofId)
  if (proof) selectProof(proof)
  else if (designs.value.some((a) => a.id === props.initialReferenceId))
    referenceId.value = props.initialReferenceId!
  if (!proof && props.initialFeatureId)
    chooseFeature(featureKey(props.initialFeatureId, props.initialPanelId))
  dialog.value?.showModal()
})
</script>
<template>
  <dialog
    ref="dialog"
    class="page-proof"
    aria-label="成页设计核对"
    @keydown.stop
    @close="emit('close')"
  >
    <header>
      <h2>成页设计核对 · {{ proofPage?.name }}</h2>
      <button @click="dialog?.close()">关闭</button>
    </header>
    <template v-if="designs.length && proofPage">
      <label
        >核对用设计稿<select
          v-model="referenceId"
          :disabled="queueMode"
          @change="reset"
        >
          <option
            v-for="asset in designs"
            :key="asset.id"
            :value="asset.id"
          >
            {{ assetLabels[asset.kind] }} · {{ asset.name }} · v{{ asset.version }}
          </option>
        </select></label
      >
      <label v-if="choices.length || featureSelection"
        >画格与必核特征<select
          aria-label="画格与必核特征"
          :disabled="queueMode"
          :value="featureSelection"
          @change="chooseFeature(($event.target as HTMLSelectElement).value)"
        >
          <option value="">自由局部核对</option>
          <option
            v-if="featureSelection && !target"
            :value="featureSelection"
          >
            原特征已移除
          </option>
          <option
            v-for="t in choices"
            :key="t.key"
            :value="t.key"
          >
            {{ t.panel?.name ?? '页上自由图层' }} · {{ t.view.name }}
          </option>
        </select></label
      >
      <p v-if="target">{{ target.view.requirement }}</p>
      <p
        v-if="positionIssue"
        role="status"
      >
        {{ positionIssue }}
      </p>
      <p class="muted">分别点击两张全图取景，用方向键微调位置。</p>
      <div
        v-if="reference && source"
        class="proof-pair"
      >
        <ProofDetail
          v-model:focus="referenceFocus"
          v-model:span="referenceSpan"
          title="设计稿"
          :source="assetUrl(reference.id)"
          :width="reference.width"
          :height="reference.height"
          @detail="
            (point) => {
              if (cutting && contour.length < 512) contour.push(point)
            }
          "
        >
          <template #overview
            ><rect
              v-if="target"
              :x="target.view.left"
              :y="target.view.top"
              :width="target.view.width"
              :height="target.view.height"
              stroke="#62d2ce"
              stroke-width="2"
              fill="none"
              vector-effect="non-scaling-stroke"
          /></template>
          <polygon
            v-if="cutting && contour.length"
            :points="
              contour.map(([x, y]) => x * reference!.width + ',' + y * reference!.height).join(' ')
            "
            fill="none"
            stroke="#e46387"
            stroke-width="1.5"
            vector-effect="non-scaling-stroke"
          />
        </ProofDetail>
        <ProofDetail
          v-model:focus="pageFocus"
          v-model:span="pageSpan"
          title="最终成页"
          :source="source"
          :width="proofPage.width"
          :height="proofPage.height"
          @detail="
            (point) => {
              if (cutting) pageFocus = point
            }
          "
        >
          <template #overview
            ><polygon
              v-if="target?.panel"
              :points="panelPoints(target.panel, true)"
              :transform="`rotate(${target.panel.rotation} ${target.panel.x + target.panel.width / 2} ${target.panel.y + target.panel.height / 2})`"
              stroke="#62d2ce"
              stroke-width="2"
              fill="none"
              vector-effect="non-scaling-stroke"
          /></template>
          <g
            v-if="stamp"
            :transform="`translate(${stamp.x} ${stamp.y})`"
          >
            <ImageArtwork :layer="stamp" />
          </g>
        </ProofDetail>
      </div>
      <p v-else-if="!message">正在合成页面…</p>
      <button
        v-if="!cutting"
        :disabled="!source"
        @click="startCutout"
      >
        从设计稿剪取贴片
      </button>
      <template v-else>
        <p>在左侧局部图逐点圈出轮廓，在右侧局部图点击落点。</p>
        <div class="proof-actions">
          <label
            >贴片宽度（成页像素）<input
              v-model.number="stampWidth"
              type="number"
              min="8"
              max="10000"
          /></label>
          <label
            ><input
              v-model="grayscale"
              type="checkbox"
            />转换为黑白</label
          >
          <button
            :disabled="!contour.length"
            @click="contour.pop()"
          >
            撤回一点
          </button>
          <button
            :disabled="!stamp || saving || state?.busy"
            @click="placeCutout"
          >
            放入贴片图层
          </button>
          <button @click="cutting = false">取消剪取</button>
        </div>
      </template>
      <label
        >核对说明<input
          v-model="note"
          maxlength="1000"
          placeholder="例如：发夹位于人物左侧，夹面仍偏亮"
      /></label>
      <div class="proof-actions">
        <select
          v-model="verdict"
          aria-label="核对结论"
        >
          <option value="revise">该处待修</option>
          <option value="match">该处符合</option>
          <option
            v-if="featureSelection"
            value="hidden"
          >
            本格不可见（说明原因）
          </option>
        </select>
        <button
          :disabled="
            !pageHash || !note.trim() || saving || state?.busy || cutting || !!positionIssue
          "
          @click="save()"
        >
          {{ editingId ? '更新记录' : '保存核对记录' }}
        </button>
        <button
          v-if="queueMode"
          :disabled="
            !pageHash ||
            !note.trim() ||
            saving ||
            state?.busy ||
            cutting ||
            !!positionIssue ||
            !target
          "
          @click="save(true)"
        >
          保存并检查下一格
        </button>
        <button
          v-if="editingId && !queueMode"
          @click="reset"
        >
          新建记录
        </button>
        <button
          v-if="editingId"
          :disabled="state?.busy"
          @click="remove"
        >
          移除记录
        </button>
      </div>
      <ul v-if="!queueMode && proofPage.proofs?.length">
        <li
          v-for="item in proofPage.proofs"
          :key="item.id"
        >
          <button @click="selectProof(item)">
            {{ status(item) }} · {{ item.feature ? item.feature.view.name + ' · ' : ''
            }}{{ item.note }}
          </button>
        </li>
      </ul>
    </template>
    <p v-else>请先在素材库导入人物、服装、道具、场景或画风设计稿。</p>
    <p
      v-if="message"
      role="status"
    >
      {{ message }}
    </p>
  </dialog>
</template>
<style scoped lang="less">
.page-proof {
  width: min(900px, 90vw);
  max-height: 90vh;
  overflow: auto;
  padding: 18px;
  border: 1px solid #55515a;
  border-radius: 10px;
  color: #eee;
  background: #25262b;
}

.page-proof::backdrop {
  background: rgb(0 0 0 / 65%);
}

.page-proof header,
.proof-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.page-proof header {
  justify-content: space-between;
}

.proof-actions {
  flex-wrap: wrap;
}

.proof-actions select {
  width: auto;
}

.proof-actions button {
  white-space: nowrap;
}

.page-proof h2 {
  margin: 0 0 10px;
}

.proof-pair {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
}

.page-proof label {
  display: grid;
  gap: 4px;
  margin: 8px 0;
}

.page-proof ul {
  padding: 0;
  list-style: none;
}

.page-proof li button {
  text-align: left;
  overflow-wrap: anywhere;
}
</style>
