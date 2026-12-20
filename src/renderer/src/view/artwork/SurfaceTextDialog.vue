<template>
  <Teleport to="body"
    ><dialog
      ref="dialog"
      class="view--surface-text-dialog paper-dialog surface-dialog dialog-panel"
      tabindex="-1"
      aria-label="画内嵌字"
      @keydown.stop="handleKey"
      @cancel.prevent="cancel"
    >
      <header class="section-heading-row">
        <ScanText :size="17" />
        <h2 class="section-title">画内嵌字</h2>
        <span class="item-text">{{ layer.name }}</span
        ><button
          type="button"
          class="icon-button control-btn"
          :disabled="isSaving"
          aria-label="关闭"
          @click="edits.dismiss()"
        >
          <X :size="17" />
        </button>
      </header>
      <div class="order-body">
        <section class="content-section">
          <svg
            class="paper vector-img"
            :class="{ 'is-picking': points }"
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
              v-if="!isBefore && !points && draft.success"
              :spec="draft.data"
              :width="w"
              :height="h"
            />
            <polygon
              v-if="!isBefore && !points && corners && !draft.success"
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
              class="control-btn"
              type="button"
              :aria-pressed="isBefore"
              :disabled="!!points"
              @click="isBefore = !isBefore"
            >
              {{ isBefore ? '查看嵌字' : '对照原画' }}
            </button>
            <button
              v-if="candidates.length > 1"
              class="control-btn"
              type="button"
              @click="choose((slot + 1) % candidates.length)"
            >
              换一处 {{ slot >= 0 ? slot + 1 + ' / ' + candidates.length : '' }}
            </button>
            <button
              v-else-if="candidates.length"
              class="control-btn"
              type="button"
              @click="choose(0)"
            >
              重新识别
            </button>
            <button
              class="control-btn"
              type="button"
              :aria-pressed="!!points"
              @click="toggleOutline"
            >
              {{ points ? '取消点选' : '点选四角' }}
            </button>
            <button
              v-if="points?.length"
              class="control-btn"
              type="button"
              data-tooltip="撤回上一点"
              data-shortcut="Ctrl+Z"
              @click="points.pop()"
            >
              撤回上一点
            </button>
            <button
              class="control-btn"
              type="button"
              :disabled="!corners || !!points"
              title="旋转文字方向"
              @click="rotateCorners"
            >
              <RotateCw :size="14" />转向
            </button>
          </div>
        </section>
        <aside class="side-content">
          <div
            class="forms"
            role="group"
            aria-label="画内文字样式"
          >
            <button
              v-for="(name, key) in surfaceForms"
              :key="key"
              class="control-btn"
              type="button"
              :aria-pressed="kind === key"
              @click="changeKind(key)"
            >
              {{ name }}
            </button>
          </div>
          <label class="field-label"
            >{{ fieldLabel
            }}<input
              v-model="title"
              class="field-input"
              :placeholder="fieldExample"
              maxlength="26"
              @input="isBefore = false"
          /></label>
          <label
            v-if="!isPhone"
            class="field-label"
            >{{ kind === 'form' ? '第一行写问题，下面每行一个选项' : '正文'
            }}<textarea
              v-model="content"
              class="memo-input"
              :rows="kind === 'form' ? 4 : 7"
              maxlength="280"
              :placeholder="kind === 'form' ? '你想参加哪项活动？\n读书会\n运动会' : '按回车换行'"
              @input="editContent"
            />
          </label>
          <template v-if="kind === 'form'">
            <label class="field-label"
              >勾选答案
              <select
                v-model="checked"
                class="choice-input"
                @change="isBefore = false"
              >
                <option
                  class="choice-item"
                  :value="undefined"
                >
                  未勾选
                </option>
                <option
                  v-for="(answer, i) in options.slice(0, 5)"
                  :key="i"
                  class="choice-item"
                  :value="i"
                >
                  {{ answer }}
                </option>
              </select>
            </label>
            <label class="field-label"
              >签名<input
                v-model="signedBy"
                class="field-input"
                maxlength="9"
                placeholder="留空时不显示签名栏"
                @input="isBefore = false"
            /></label>
          </template>
          <label
            v-if="kind === 'search'"
            class="field-label"
            >搜索结果<small class="tip-text">每行一个标题，最多三条</small
            ><textarea
              v-model="results"
              class="memo-input"
              :rows="4"
              maxlength="52"
              placeholder="留空时只显示行条"
              @input="isBefore = false"
            />
          </label>
          <p
            class="desc-text"
            role="status"
          >
            {{ message }}
          </p>
          <p
            v-if="previous && previous.sourceHash !== sourceHash"
            class="desc-text"
          >
            画稿已更换，请核对位置再应用。
          </p>
        </aside>
      </div>
      <footer class="section-footer">
        <button
          v-if="previous"
          class="control-btn"
          type="button"
          :disabled="isSaving || isStale"
          @click="save({ isRemovalRequested: true })"
        >
          移除嵌字</button
        ><span class="item-text" />
        <button
          class="control-btn"
          type="button"
          :disabled="isSaving"
          @click="close()"
        >
          取消
        </button>
        <button
          class="primary control-btn"
          type="button"
          :disabled="isSaving || state?.busy || isStale || !!points || !draft.success"
          data-tooltip="应用嵌字"
          data-shortcut="Ctrl+S"
          aria-keyshortcuts="Control+S"
          @click="save()"
        >
          {{ isSaving ? '应用中…' : '应用嵌字' }}
        </button>
      </footer>
    </dialog></Teleport
  >
</template>

<script lang="ts" setup>
/** 识别底稿留白并预览贴在画面上的文字，确认后按目标区域应用。 */
import { computed, onMounted, ref } from 'vue'
import { ScanText, X, RotateCw } from 'lucide-vue-next'

import type { Layer, Asset, Page } from '@/shared/model'
import {
  surfaceForms,
  surfaceLines,
  surfaceTextSchema,
  orientSurface,
  rotateSurface,
  type SurfaceCorners,
  type SurfaceText,
} from '@/shared/artwork/surface-text'
import { validScreen, type ScreenPoint } from '@/shared/artwork/screen-photo'
import { state, assetUrl, commandService, editorFeedback } from '@/renderer/src/service/editor'
import { blankAreas } from '@/renderer/src/service/export'
import { useDialogDraft, saveShortcut } from '@/renderer/src/hook/workspace'
import { useAnimatedDialog } from '@/renderer/src/lib/backdrop-close'
import ScreenPicture from '@/renderer/src/view/layer/ScreenPicture.vue'

const props = defineProps<{ page: Page; layer: Layer; source: Asset }>()
const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()
const close = useAnimatedDialog(dialog, () => emit('close'))
const rev = state.value?.project.revision
const session = state.value?.documentSession
const { id: layerId } = props.layer
const { width: w, height: h, sha256: sourceHash } = props.source
const isStale = computed(
  () =>
    props.layer.id !== layerId ||
    sourceHash !== props.source.sha256 ||
    state.value?.documentSession !== session ||
    state.value?.project.revision !== rev,
)
const previous = props.layer.surfaceText
const kind = ref<SurfaceText['kind']>(previous?.kind ?? 'call')
const isPhone = computed(() => kind.value === 'call' || kind.value === 'search')
const title = ref(previous?.title ?? '')
const content = ref(previous?.kind === 'search' ? '' : (previous?.content ?? ''))
const results = ref(previous?.kind === 'search' ? previous.content : '')
const signedBy = ref(previous?.signedBy ?? '')
const checked = ref(previous?.checked)
const options = computed(() => surfaceLines(content.value).slice(1))
const editContent = () => {
  isBefore.value = false
  // 编辑条目时不得把原有标记悄悄转给另一个答案。
  if (kind.value === 'form') {
    checked.value = undefined
  }
}
const corners = ref<SurfaceCorners | undefined>(
  previous?.sourceHash === sourceHash ? previous.corners : undefined,
)
const candidates = ref<SurfaceCorners[]>([])
const points = ref<ScreenPoint[] | null>(null)
const isLoading = ref(true)
const isSaving = ref(false)
const isBefore = ref(false)
const failure = ref('')
const slot = ref(-1)
const edits = useDialogDraft(
  '画内嵌字',
  () => [
    kind.value,
    title.value,
    content.value,
    results.value,
    signedBy.value,
    checked.value,
    corners.value,
    points.value?.length ? points.value : null,
  ],
  close,
)
const cancel = () => {
  if (isSaving.value) return
  if (points.value) {
    points.value = null
  } else {
    edits.dismiss()
  }
}
const handleKey = (event: KeyboardEvent) => {
  saveShortcut(event, () => save())
  if (
    points.value?.length &&
    event.ctrlKey &&
    !event.shiftKey &&
    event.key.toLowerCase() === 'z' &&
    !(event.target as HTMLElement).matches('input, textarea, select')
  ) {
    event.preventDefault()
    points.value.pop()
  }
}
const choose = (i: number) => {
  const area = candidates.value[i]
  if (!area) return
  slot.value = i
  corners.value = orientSurface({ points: area, width: w, height: h, isPortrait: isPhone.value })
  points.value = null
  isBefore.value = false
}
const changeKind = (next: SurfaceText['kind']) => {
  const isPortrait = isPhone.value
  kind.value = next
  if (corners.value && isPhone.value !== isPortrait) {
    corners.value = orientSurface({
      points: corners.value,
      width: w,
      height: h,
      isPortrait: isPhone.value,
    })
  }
  isBefore.value = false
}
const point = (e: MouseEvent) => {
  const track = points.value
  if (!track) return
  const svg = e.currentTarget as SVGSVGElement
  const matrix = svg.getScreenCTM()
  if (!matrix) return
  const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse())
  if (p.x < 0 || p.x > w || p.y < 0 || p.y > h) return
  if (track.length === 4) {
    track.length = 0
  }
  track.push([p.x / w, p.y / h])
  if (track.length === 4 && validScreen(track)) {
    corners.value = [...track] as SurfaceCorners
    points.value = null
    slot.value = -1
    isBefore.value = false
  }
}
const inkContent = computed(() => {
  if (kind.value === 'search') return results.value
  return isPhone.value ? '' : content.value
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
  if (isStale.value) return '底稿已变化，请重新打开。'
  if (failure.value) return failure.value
  if (points.value)
    return points.value.length === 4
      ? '四角交叉或方向相反。请从文字的左上角开始重新点选。'
      : '沿纸面顺时针点选四角，从文字的左上角开始。已点 ' + points.value.length + ' / 4'
  if (!corners.value)
    return isLoading.value ? '正在识别留白区域…' : '没有找到完整的留白区，可以点选四角指定范围。'
  if (!draft.value.success) return draft.value.error.issues[0].message
  return '字跟随画稿取景。无字导出会隐藏画内嵌字。'
})
const save = async ({ isRemovalRequested = false }: { isRemovalRequested?: boolean } = {}) => {
  const choice = draft.value
  if (
    isStale.value ||
    isSaving.value ||
    state.value?.busy ||
    (!isRemovalRequested && (!choice.success || points.value))
  )
    return
  const patch = { surfaceText: isRemovalRequested ? null : choice.data }
  isSaving.value = true
  try {
    const operationResult = await commandService.execute(
      { type: 'layer.update', id: layerId, pageId: props.page.id, patch },
      rev,
    )
    if (!operationResult.success) {
      failure.value = operationResult.message
      return
    }
    editorFeedback.notifyUndo(isRemovalRequested ? '已移除画内嵌字' : '已添加画内嵌字')
    close()
  } finally {
    isSaving.value = false
  }
}
onMounted(async () => {
  dialog.value?.showModal()
  try {
    candidates.value = await blankAreas(props.source.id)
    if (!corners.value && !points.value && !isStale.value && candidates.value.length) {
      const isUntouched = !edits.dirty()
      const [a, b, c] = candidates.value[0]
      const d = (p: ScreenPoint, q: ScreenPoint) => Math.hypot((p[0] - q[0]) * w, (p[1] - q[1]) * h)
      const ratio = d(a, b) / d(b, c)
      if (isUntouched && !previous && ratio > 0.54 && ratio < 1.85 && !title.value) {
        kind.value = 'note'
      }
      choose(0)
      if (isUntouched) {
        edits.markSaved()
      }
    }
  } catch {
    if (!corners.value && !isStale.value) {
      points.value = []
    }
  } finally {
    isLoading.value = false
  }
})

const fieldLabel = computed(() => {
  if (kind.value === 'call') return '来电人'
  return kind.value === 'search' ? '搜索词' : '标题'
})

const fieldExample = computed(() => {
  if (kind.value === 'search') return '例 读书会'
  if (isPhone.value) return '例 小林'
  return kind.value === 'form' ? '例 社团调查表' : '例 招募通知'
})

const rotateCorners = () => {
  if (corners.value) {
    corners.value = rotateSurface(corners.value)
  }
}

const toggleOutline = () => {
  points.value = points.value ? null : []
}
</script>

<style lang="less" scoped>
@import '@/renderer/src/style/page-layout-dialog.less';

:where(.view--surface-text-dialog) {
  &.surface-dialog {
    width: min(990px, 94vw);
    height: min(682px, 90dvh);
  }

  .content-section {
    grid-template-rows: minmax(0, 1fr) auto;
  }

  .paper {
    width: 100%;
    min-width: 0;
    height: 100%;
    min-height: 0;
  }

  :where(.paper).is-picking {
    cursor: crosshair;
  }

  .paper-tools {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 6px;
  }

  .forms {
    display: grid;
    gap: 5px;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .control-btn[aria-pressed='true'] {
    background: var(--accent-soft);
    box-shadow: inset 0 0 0 1px currentcolor;
    color: var(--accent);
  }

  .side-content {
    display: flex;
    flex-direction: column;
    gap: 14px;
    overflow-y: auto;
  }

  .side-content .field-label {
    display: grid;
    gap: 8px;
    grid-template-columns: minmax(0, 1fr);
    font-size: 12px;
  }

  .field-input,
  .choice-input,
  .memo-input {
    width: 100%;
    min-width: 0;
    max-width: 100%;
  }

  @media (width<700px) {
    .order-body {
      grid-template-columns: 1fr;
      grid-template-rows: minmax(170px, 1.35fr) minmax(120px, 1fr);
    }

    .content-section {
      gap: 5px;
      padding: 8px;
    }
  }
}
</style>
