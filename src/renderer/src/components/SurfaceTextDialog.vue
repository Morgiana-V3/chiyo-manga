<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ScanText, X, RotateCw } from 'lucide-vue-next'
import type { Layer, Asset, Page } from '../../../shared/model'
import {
  surfaceForms,
  surfaceLines,
  surfaceTextSchema,
  orientSurface,
  rotateSurface,
  type SurfaceCorners,
  type SurfaceText,
} from '../../../shared/surface-text'
import { validScreen, type ScreenPoint } from '../../../shared/screen-photo'
import { state, error, execute, assetUrl, notifyUndo } from '../editor'
import { blankAreas } from '../surface-ink'
import { useAnimatedDialog } from '../backdrop-close'
import ScreenPicture from './ScreenPicture.vue'

const props = defineProps<{ page: Page; layer: Layer; source: Asset }>()
const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()
const close = useAnimatedDialog(dialog, () => emit('close'))
const rev = state.value?.project.revision
const session = state.value?.documentSession
const { id: layerId } = props.layer
const { width: w, height: h, sha256: sourceHash } = props.source
const stale = computed(
  () =>
    props.layer.id !== layerId ||
    sourceHash !== props.source.sha256 ||
    state.value?.documentSession !== session ||
    state.value?.project.revision !== rev,
)
const previous = props.layer.surfaceText
const kind = ref<SurfaceText['kind']>(previous?.kind ?? 'call')
const phone = computed(() => kind.value === 'call' || kind.value === 'search')
const title = ref(previous?.title ?? '')
const content = ref(previous?.kind === 'search' ? '' : (previous?.content ?? ''))
const results = ref(previous?.kind === 'search' ? previous.content : '')
const signedBy = ref(previous?.signedBy ?? '')
const checked = ref(previous?.checked)
const options = computed(() => surfaceLines(content.value).slice(1))
function editContent() {
  before.value = false
  // Never silently transfer a mark to a different answer as the list is edited.
  if (kind.value === 'form') checked.value = undefined
}
const corners = ref<SurfaceCorners | undefined>(
  previous?.sourceHash === sourceHash ? previous.corners : undefined,
)
const candidates = ref<SurfaceCorners[]>([])
const points = ref<ScreenPoint[] | null>(null)
const loading = ref(true)
const saving = ref(false)
const before = ref(false)
const failure = ref('')
const slot = ref(-1)
function choose(i: number) {
  const area = candidates.value[i]
  if (!area) return
  slot.value = i
  corners.value = orientSurface(area, w, h, phone.value)
  points.value = null
  before.value = false
}
function changeKind(next: SurfaceText['kind']) {
  const portrait = phone.value
  kind.value = next
  if (corners.value && phone.value !== portrait)
    corners.value = orientSurface(corners.value, w, h, phone.value)
  before.value = false
}
function point(e: MouseEvent) {
  const track = points.value
  if (!track) return
  const svg = e.currentTarget as SVGSVGElement
  const matrix = svg.getScreenCTM()
  if (!matrix) return
  const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse())
  if (p.x < 0 || p.x > w || p.y < 0 || p.y > h) return
  if (track.length === 4) track.length = 0
  track.push([p.x / w, p.y / h])
  if (track.length === 4 && validScreen(track)) {
    corners.value = [...track] as SurfaceCorners
    points.value = null
    slot.value = -1
    before.value = false
  }
}
const inkContent = computed(() => {
  if (kind.value === 'search') return results.value
  return phone.value ? '' : content.value
})
const draft = computed(() =>
  surfaceTextSchema.safeParse({
    sourceHash,
    kind: kind.value,
    corners: corners.value,
    title: title.value,
    content: inkContent.value,
    ...(kind.value === 'form'
      ? { checked: checked.value, signedBy: signedBy.value.trim() || undefined }
      : {}),
  }),
)
const message = computed(() => {
  if (stale.value) return '底稿已变化，请重新打开。'
  if (failure.value) return failure.value
  if (points.value)
    return points.value.length === 4
      ? '四角交叉或方向相反。请从文字的左上角开始重新点选。'
      : '沿纸面顺时针点选四角，从文字的左上角开始。已点 ' + points.value.length + ' / 4'
  if (!corners.value)
    return loading.value ? '正在识别留白区域…' : '没有找到完整的留白区，可以点选四角指定范围。'
  if (!draft.value.success) return draft.value.error.issues[0].message
  return '字跟随画稿取景。无字导出会隐藏画内嵌字。'
})
async function save(remove = false) {
  const choice = draft.value
  if (stale.value || saving.value || (!remove && (!choice.success || points.value))) return
  const patch = { surfaceText: remove ? null : choice.data }
  saving.value = true
  try {
    await execute({ type: 'layer.update', id: layerId, pageId: props.page.id, patch }, rev)
    if (error.value) {
      failure.value = error.value
      return
    }
    notifyUndo(remove ? '已移除画内嵌字' : '已添加画内嵌字')
    close()
  } finally {
    saving.value = false
  }
}
onMounted(async () => {
  dialog.value?.showModal()
  try {
    candidates.value = await blankAreas(props.source.id)
    if (!corners.value && !points.value && !stale.value && candidates.value.length) {
      const [a, b, c] = candidates.value[0]
      const d = (p: ScreenPoint, q: ScreenPoint) => Math.hypot((p[0] - q[0]) * w, (p[1] - q[1]) * h)
      const ratio = d(a, b) / d(b, c)
      if (!previous && ratio > 0.54 && ratio < 1.85 && !title.value) kind.value = 'note'
      choose(0)
    }
  } catch {
    if (!corners.value && !stale.value) points.value = []
  } finally {
    loading.value = false
  }
})
</script>
<template>
  <Teleport to="body"
    ><dialog
      ref="dialog"
      class="paper-dialog surface-dialog"
      tabindex="-1"
      aria-label="画内嵌字"
      @keydown.stop
      @cancel.prevent="!saving && close()"
    >
      <header>
        <ScanText :size="17" />
        <h2>画内嵌字</h2>
        <span>{{ layer.name }}</span
        ><button
          type="button"
          class="icon-button"
          :disabled="saving"
          aria-label="关闭"
          @click="close()"
        >
          <X :size="17" />
        </button>
      </header>
      <div class="order-body">
        <section>
          <svg
            class="paper"
            :class="{ picking: points }"
            :viewBox="[0, 0, w, h].join(' ')"
            aria-label="原稿和透视嵌字预览"
            @click="point"
          >
            <image
              :href="assetUrl(source.id)"
              :width="w"
              :height="h"
            />
            <ScreenPicture
              v-if="!before && !points && draft.success"
              :spec="draft.data"
              :width="w"
              :height="h"
            />
            <polygon
              v-if="!before && !points && corners && !draft.success"
              :points="corners.map(([x, y]) => [x * w, y * h].join(',')).join(' ')"
              fill="none"
              stroke="#888"
              stroke-dasharray="9 6"
              stroke-width="2"
              vector-effect="non-scaling-stroke"
            />
            <g v-if="points">
              <polyline
                v-if="points.length > 1"
                :points="points.map(([x, y]) => [x * w, y * h].join(',')).join(' ')"
                stroke="#999"
                fill="none"
                stroke-width="2"
                vector-effect="non-scaling-stroke"
              />
              <circle
                v-for="([x, y], i) in points"
                :key="i"
                :cx="x * w"
                :cy="y * h"
                :r="w * 0.008"
                fill="white"
                stroke="black"
                stroke-width="2"
                vector-effect="non-scaling-stroke"
              />
            </g>
          </svg>
          <div class="paper-tools">
            <button
              type="button"
              :aria-pressed="before"
              :disabled="!!points"
              @click="before = !before"
            >
              {{ before ? '查看嵌字' : '对照原画' }}
            </button>
            <button
              v-if="candidates.length > 1"
              type="button"
              @click="choose((slot + 1) % candidates.length)"
            >
              换一处 {{ slot >= 0 ? slot + 1 + ' / ' + candidates.length : '' }}
            </button>
            <button
              v-else-if="candidates.length"
              type="button"
              @click="choose(0)"
            >
              重新识别
            </button>
            <button
              type="button"
              :aria-pressed="!!points"
              @click="points = points ? null : []"
            >
              {{ points ? '取消点选' : '点选四角' }}
            </button>
            <button
              type="button"
              :disabled="!corners || !!points"
              title="旋转文字方向"
              @click="corners && (corners = rotateSurface(corners))"
            >
              <RotateCw :size="14" />转向
            </button>
          </div>
        </section>
        <aside>
          <div
            class="forms"
            role="group"
            aria-label="画内文字样式"
          >
            <button
              v-for="(name, key) in surfaceForms"
              :key="key"
              type="button"
              :aria-pressed="kind === key"
              @click="changeKind(key)"
            >
              {{ name }}
            </button>
          </div>
          <label
            >{{ kind === 'call' ? '来电人' : kind === 'search' ? '搜索词' : '标题'
            }}<input
              v-model="title"
              :placeholder="
                kind === 'search'
                  ? '例　读书会'
                  : phone
                    ? '例　小林'
                    : kind === 'form'
                      ? '例　社团调查表'
                      : '例　招募通知'
              "
              maxlength="26"
              @input="before = false"
          /></label>
          <label v-if="!phone"
            >{{ kind === 'form' ? '第一行写问题，下面每行一个选项' : '正文'
            }}<textarea
              v-model="content"
              :rows="kind === 'form' ? 4 : 7"
              maxlength="280"
              :placeholder="kind === 'form' ? '你想参加哪项活动？\n读书会\n运动会' : '按回车换行'"
              @input="editContent"
            />
          </label>
          <template v-if="kind === 'form'">
            <label
              >勾选答案
              <select
                v-model="checked"
                @change="before = false"
              >
                <option :value="undefined">未勾选</option>
                <option
                  v-for="(answer, i) in options.slice(0, 5)"
                  :key="i"
                  :value="i"
                >
                  {{ answer }}
                </option>
              </select>
            </label>
            <label
              >签名<input
                v-model="signedBy"
                maxlength="9"
                placeholder="留空时不显示签名栏"
                @input="before = false"
            /></label>
          </template>
          <label v-if="kind === 'search'"
            >搜索结果<small>每行一个标题，最多三条</small
            ><textarea
              v-model="results"
              :rows="4"
              maxlength="52"
              placeholder="留空时只显示行条"
              @input="before = false"
            />
          </label>
          <p role="status">{{ message }}</p>
          <p v-if="previous && previous.sourceHash !== sourceHash">
            画稿已更换，请核对位置再应用。
          </p>
        </aside>
      </div>
      <footer>
        <button
          v-if="previous"
          type="button"
          :disabled="saving || stale"
          @click="save(true)"
        >
          移除嵌字</button
        ><span />
        <button
          type="button"
          :disabled="saving"
          @click="close()"
        >
          取消
        </button>
        <button
          class="primary"
          type="button"
          :disabled="saving || state?.busy || stale || !!points || !draft.success"
          @click="save()"
        >
          应用嵌字
        </button>
      </footer>
    </dialog></Teleport
  >
</template>
<style scoped lang="less">
@import url('../board/page-layout-dialog.less');

.surface-dialog {
  width: min(990px, 94vw);
  height: min(682px, 90dvh);
}

section {
  grid-template-rows: minmax(0, 1fr) auto;
}

.paper {
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
}

.picking {
  cursor: crosshair;
}

.paper-tools {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
  justify-content: center;
}

.forms {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 5px;
}

button[aria-pressed='true'] {
  box-shadow: inset 0 0 0 1px currentcolor;
}

aside {
  display: flex;
  flex-direction: column;
  gap: 14px;
  overflow-y: auto;
}

aside label {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 8px;
  font-size: 12px;
}

input,
select,
textarea {
  width: 100%;
  min-width: 0;
  max-width: 100%;
}

@media (width<700px) {
  .order-body {
    grid-template-columns: 1fr;
    grid-template-rows: minmax(170px, 1.35fr) minmax(120px, 1fr);
  }

  section {
    padding: 8px;
    gap: 5px;
  }
}
</style>
