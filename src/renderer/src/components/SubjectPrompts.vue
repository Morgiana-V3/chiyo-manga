<script setup lang="ts">
import { computed, ref } from 'vue'
import { castShots, nextShotCast } from '../../../shared/cast-shots'
import ReferenceCropPreview from './ReferenceCropPreview.vue'
import type { GenerationSubject, GenerationInput } from '../../../shared/model'
import { state, assetUrl, characterDesigns as designs } from '../editor'

defineProps<{ wholePage?: boolean; mapImage?: string; mapRatio?: number }>()
const mapping = ref(-1)
const cellName = (cell: number) => String.fromCharCode(65 + (cell % 5)) + (Math.floor(cell / 5) + 1)
const markers = computed(() =>
  subjects.value.flatMap((s, i) => {
    const point = s.center ?? (s.position && s.position.map((v) => (v - 0.5) / 5))
    return point ? [{ number: i + 1, x: point[0] * 100, y: point[1] * 100 }] : []
  }),
)
const subjects = defineModel<GenerationSubject[]>({ required: true })
const origin = defineModel<GenerationInput['castSource']>('origin')
const sourceId = ref('')
const shots = computed(() => (state.value ? castShots(state.value.project) : []))
const shot = computed(() => shots.value.find((s) => s.origin.layerId === sourceId.value))
function useShot() {
  if (!shot.value) return
  subjects.value = nextShotCast(shot.value.subjects)
  origin.value = { ...shot.value.origin }
}
const previous = computed(
  () =>
    [...(state.value?.project.generations ?? [])]
      .reverse()
      .find((record) => record.input.subjects?.length && record.status === 'succeeded')?.input
      .subjects,
)
function reuse() {
  origin.value = undefined
  if (previous.value)
    subjects.value = previous.value.map((subject) => ({
      ...subject,
      position: subject.position ? [...subject.position] : undefined,
    }))
}
function update(index: number, patch: Partial<GenerationSubject>) {
  subjects.value = subjects.value.map((subject, i) =>
    i === index ? { ...subject, ...patch } : subject,
  )
}
function selectDesign(index: number, id: string) {
  const asset = designs.value.find((item) => item.id === id)
  update(index, { designId: asset?.id, prompt: subjects.value[index].prompt || asset?.notes || '' })
}
function choosePosition(index: number, value: string) {
  const cell = Number(value)
  update(index, {
    center: undefined,
    position: value ? [(cell % 5) + 1, Math.floor(cell / 5) + 1] : undefined,
  })
}
</script>
<template>
  <details class="subject-prompts">
    <summary>分角色提示与站位（{{ subjects.length }}）</summary>
    <p class="muted">
      <template v-if="wholePage"
        >每次出场占一个位置。同一人物跨格出现时可复制出场，再改描述、动作和站位。双人互动可分别填写
        source# 与 target# 动作。</template
      ><template v-else
        >总提示词填写场景与人数。角色设计稿帮助填写描述，实际发送的参考图在生图面板选择。</template
      >
    </p>
    <div
      v-if="shots.length"
      class="cast-source"
    >
      <label
        >从已入册镜头承接角色<select v-model="sourceId">
          <option value="">选择漫画页和镜头</option>
          <option
            v-for="s in shots"
            :key="s.origin.layerId"
            :value="s.origin.layerId"
          >
            第 {{ s.pageNumber }} 页 · {{ s.origin.label }}
          </option>
        </select></label
      >
      <template v-if="shot"
        ><ReferenceCropPreview
          class="cast-thumbnail"
          :asset="shot.asset"
          :crop="shot.crop"
          label="来源镜头画稿取景"
        />
        <button @click="useShot">沿用此镜的角色与站位</button></template
      >
      <p
        v-if="origin"
        class="muted"
      >
        角色承接自 {{ origin.label }}
      </p>
    </div>
    <article
      v-for="(subject, index) in subjects"
      :key="index"
    >
      <div class="section-heading">
        <strong>{{ wholePage ? '出场' : '角色' }} {{ index + 1 }}</strong
        ><button
          v-if="wholePage"
          :disabled="subjects.length >= 6"
          @click="
            subjects = [
              ...subjects,
              { designId: subject.designId, prompt: subject.prompt, negative: subject.negative },
            ]
          "
        >
          复制为另一次出场</button
        ><button @click="subjects = subjects.filter((_, i) => i !== index)">移除</button>
      </div>
      <label
        >角色设计稿<select
          :value="subject.designId ?? ''"
          @change="selectDesign(index, ($event.target as HTMLSelectElement).value)"
        >
          <option value="">自定义角色</option>
          <option
            v-for="asset in designs"
            :key="asset.id"
            :value="asset.id"
          >
            {{ asset.name }} · v{{ asset.version }}
          </option>
        </select></label
      >
      <img
        v-if="subject.designId"
        :src="assetUrl(subject.designId)"
        alt="此角色的设计稿"
      />
      <label
        >角色描述<textarea
          :value="subject.prompt"
          rows="3"
          maxlength="3000"
          @input="update(index, { prompt: ($event.target as HTMLTextAreaElement).value })"
        />
      </label>
      <label
        >本镜动作<textarea
          :value="subject.action ?? ''"
          rows="2"
          maxlength="1500"
          @input="update(index, { action: ($event.target as HTMLTextAreaElement).value })"
        />
      </label>
      <label
        >此角色要避免的特征<input
          :value="subject.negative"
          maxlength="2000"
          @input="update(index, { negative: ($event.target as HTMLInputElement).value })"
      /></label>
      <label
        >画面站位<select
          :value="
            subject.center
              ? 'exact'
              : subject.position
                ? String((subject.position[1] - 1) * 5 + subject.position[0] - 1)
                : ''
          "
          @change="choosePosition(index, ($event.target as HTMLSelectElement).value)"
        >
          <option value="">由模型安排</option>
          <option
            v-if="subject.center"
            value="exact"
          >
            导入坐标 {{ subject.center.join(', ') }}
          </option>
          <option
            v-for="n in 25"
            :key="n"
            :value="String(n - 1)"
          >
            {{ ['上', '中上', '中', '中下', '下'][Math.floor((n - 1) / 5)] }} ·
            {{ ['左', '偏左', '中央', '偏右', '右'][(n - 1) % 5] }}
          </option>
        </select></label
      >
      <template v-if="wholePage">
        <button
          :aria-expanded="mapping === index"
          @click="mapping = mapping === index ? -1 : index"
        >
          {{ mapping === index ? '收起位置图' : '在整页上定位' }}
        </button>
        <div
          v-if="mapping === index"
          class="cast-map"
          :style="{ aspectRatio: String(mapRatio || 1) }"
          role="group"
          :aria-label="'出场 ' + (index + 1) + ' 的全页位置图'"
        >
          <img
            v-if="mapImage"
            :src="mapImage"
            alt="当前候选的构图"
          />
          <button
            v-for="n in 25"
            :key="n"
            type="button"
            :aria-label="'移到 ' + cellName(n - 1)"
            @click="choosePosition(index, String(n - 1))"
          >
            {{ cellName(n - 1) }}
          </button>
          <span
            v-for="m in markers"
            :key="m.number"
            :class="{ active: m.number === index + 1 }"
            :style="{ left: m.x + '%', top: m.y + '%' }"
            >{{ m.number }}</span
          >
        </div>
      </template>
    </article>
    <div class="button-row">
      <button
        :disabled="subjects.length >= 6"
        @click="subjects = [...subjects, { prompt: '', negative: '' }]"
      >
        添加角色</button
      ><button
        v-if="previous"
        @click="reuse"
      >
        沿用上次角色
      </button>
    </div>
  </details>
</template>
<style scoped lang="less">
.cast-thumbnail {
  display: block;
  width: 100%;
  height: 108px;
  margin: 6px 0;
}

.subject-prompts article {
  margin: 8px 0;
  padding: 8px;
  border: 1px solid #55515a;
}

.subject-prompts img {
  display: block;
  max-width: 100%;
  max-height: 120px;
}

.cast-map {
  isolation: isolate;
  position: relative;
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  grid-template-rows: repeat(5, 1fr);
  width: min(100%, 280px);
  overflow: hidden;
  background: #33333a;
}

.cast-map img {
  position: absolute;
  inset: 0;
  z-index: -1;
  width: 100%;
  height: 100%;
  max-width: none;
  max-height: none;
  opacity: 0.58;
}

.cast-map button {
  min-width: 0;
  padding: 2px;
  border: 1px solid #ffffff60;
  border-radius: 0;
  background: transparent;
  color: white;
  text-shadow: 0 1px 3px black;
  font-size: 11px;
  text-align: left;
  align-content: start;
}

.cast-map button:focus-visible,
.cast-map button:hover {
  background: #ffffff32;
}

.cast-map span {
  position: absolute;
  transform: translate(-50%, -50%);
  pointer-events: none;
  color: #222;
  background: white;
  border-radius: 50%;
  padding: 0 4px;
}

.cast-map span.active {
  background: #fbadc5;
}
</style>
