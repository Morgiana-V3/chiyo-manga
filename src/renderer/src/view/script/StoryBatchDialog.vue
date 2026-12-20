<template>
  <dialog
    ref="dialog"
    class="view--story-batch-dialog workflow-dialog dialog-panel"
    aria-label="从剧本批量建页"
    @cancel.prevent="dismiss"
    @keydown.stop
  >
    <h2 class="section-title"><ScrollText :size="18" />剧本分镜</h2>
    <label class="field-label"
      >整话剧本<textarea
        v-model="source"
        class="memo-input"
        rows="8"
        :readonly="isBusy"
        aria-describedby="story-summary"
        autofocus
        placeholder="用空行分隔镜头，用引号标出对白。&#10;&#10;推开门，排练室里只亮着一盏灯。&#10;&#10;“你怎么还没走？”"
      />
    </label>
    <div class="story-options">
      <label class="field-label"
        >每页最多
        <select
          v-model.number="perPage"
          class="choice-input"
          :disabled="isBusy"
        >
          <option
            v-for="count in 6"
            :key="count"
            class="choice-item"
            :value="count"
          >
            {{ count }} 格
          </option>
        </select>
      </label>
      <label
        v-if="canUseBlank"
        class="field-label"
        ><input
          v-model="isBlankPageUsed"
          class="field-input"
          :disabled="isBusy"
          type="checkbox"
        />从当前空白页开始</label
      >
    </div>
    <p
      id="story-summary"
      class="story-summary desc-text"
      role="status"
    >
      <span class="item-text">{{
        isBlankPageUsed && canUseBlank
          ? '从「' + paper.name + '」开始'
          : '插在「' + paper.name + '」之后'
      }}</span>
      · {{ direction === 'rtl' ? '从右向左' : '从左向右' }} · {{ shots.length }} 格
    </p>
    <div class="story-preview">
      <section
        v-for="(sheet, index) in plan.pages"
        :key="sheet.layers[0].id"
        class="content-section"
      >
        <strong class="emphasis-text">第 {{ index + 1 }} 页</strong>
        <div
          v-for="panel in sheet.layers.filter((layer) => layer.kind === 'panel')"
          :key="panel.id"
          class="shot-row"
        >
          <span
            class="item-text"
            :title="sourceById.get(panel.id)"
            >{{ panel.name }} · {{ sourceById.get(panel.id) }}</span
          >
          <label
            v-if="panel.id !== shots[0]?.id"
            class="field-label"
            ><input
              v-model="breaks"
              class="field-input"
              :disabled="isBusy"
              :aria-label="'在「' + sourceById.get(panel.id)?.slice(0, 28) + '」前分页'"
              type="checkbox"
              :value="panel.id"
            />从此格另起一页</label
          >
        </div>
      </section>
    </div>
    <p
      v-if="plan.message || failure"
      class="desc-text"
      role="alert"
    >
      {{ plan.message || failure }}
    </p>
    <footer class="button-row section-footer">
      <button
        class="control-btn"
        :disabled="isBusy"
        @click="close()"
      >
        取消</button
      ><button
        class="primary control-btn"
        :disabled="!plan.pages?.length || !!plan.message || isBusy || state?.busy"
        @click="insert"
      >
        {{ submitLabel }}
      </button>
    </footer>
  </dialog>
</template>

<script lang="ts" setup>
/** 按整话剧本的段落与对白预览分镜，支持调整分页后批量建页。 */
import { computed, onMounted, ref, shallowRef, watch } from 'vue'
import { ScrollText } from 'lucide-vue-next'

import { outcome } from '@/shared/outcome'
import { adoptedPages, isBlankPage, maxBookPages, maxPageVersions, type Page } from '@/shared/model'
import type { ScriptShot } from '@/shared/script/story-layout'
import { updateStoryPreview } from '@/renderer/src/service/storyboard'
import { useAnimatedDialog } from '@/renderer/src/lib/backdrop-close'
import { state, commandService, editorFeedback, pageService } from '@/renderer/src/service/editor'

const props = defineProps<{ paper: Page; direction: 'rtl' | 'ltr' }>()
const emit = defineEmits<{ close: []; inserted: [id: string] }>()
const dialog = ref<HTMLDialogElement>()
const close = useAnimatedDialog(dialog, () => emit('close'))
const canUseBlank = computed(() => !props.paper.spread && isBlankPage(props.paper))
const isBlankPageUsed = ref(canUseBlank.value && state.value?.project.pages.length === 1)
const source = ref('')
const perPage = ref(4)
const breaks = ref<string[]>([])
const shots = shallowRef<ScriptShot[]>([])
const isBusy = ref(false)
const failure = ref('')
const sourceById = computed(() => new Map(shots.value.map((shot) => [shot.id, shot.source])))
const dismiss = () => {
  if (isBusy.value) return
  if (source.value.trim()) {
    editorFeedback.confirmDiscard('剧本分镜', close)
  } else {
    close()
  }
}
watch(
  source,
  (value) => {
    shots.value = updateStoryPreview(shots.value, value)
    breaks.value = breaks.value.filter(
      (id) => id !== shots.value[0]?.id && sourceById.value.has(id),
    )
    failure.value = ''
  },
  { flush: 'sync' },
)
const plan = computed(() => {
  try {
    if (shots.value.length > maxBookPages * perPage.value)
      return { message: '所需页数超过 ' + maxBookPages + ' 页上限，可分段导入或增加每页格数' }
    const sequence = shots.value.map((shot) => ({
      ...shot,
      pageBreakBefore: breaks.value.includes(shot.id),
    }))
    const pages = pageService.getLinkedScriptPages({
      sequence,
      paper: props.paper,
      perPage: perPage.value,
      direction: props.direction,
    })
    const isReuse = canUseBlank.value && isBlankPageUsed.value
    if (isReuse && pages.length) {
      pages[0] = { ...pages[0], id: props.paper.id, name: props.paper.name }
    }
    const project = state.value?.project
    if (project && pages.length + project.pages.length - Number(isReuse) > maxPageVersions)
      return { pages, message: `建页后超过 ${maxPageVersions} 个页面版本，请清理不用的备选` }
    if (project && pages.length + adoptedPages(project).length - Number(isReuse) > maxBookPages) {
      return { pages, message: '建页后超过工程的 100 页上限' }
    }
    return { pages, reuse: isReuse }
  } catch (cause) {
    return { message: outcome.fromIssue(cause, '无法预览批量分页，请核对剧本和页数。').message }
  }
})
const insert = async () => {
  const pages = plan.value.pages
  if (!pages?.length || plan.value.message || isBusy.value || state.value?.busy) {
    return
  }
  isBusy.value = true
  const side = plan.value.reuse ? 'use-blank' : 'after'
  const insertion = await commandService.execute({
    type: 'pages.insert',
    anchor: { id: props.paper.id, side },
    pages,
    pageBoards: true,
  })
  failure.value = insertion.success ? '' : insertion.message
  if (!failure.value) {
    editorFeedback.notifyUndo('已将剧本排成 ' + pages.length + ' 页')
    close(() => {
      emit('inserted', pages[0].id)
      emit('close')
    })
  } else {
    isBusy.value = false
  }
}
onMounted(() => dialog.value?.showModal())

const submitLabel = computed(() => {
  if (isBusy.value) return '正在建页…'
  const count = plan.value.pages?.length
  return count ? '生成 ' + count + ' 页' : '生成分镜'
})
</script>

<style lang="less" scoped>
:where(.view--story-batch-dialog) {
  .section-title,
  .story-options,
  .story-options .field-label,
  .story-summary {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .memo-input {
    height: clamp(100px, 22vh, 220px);
    max-height: 38vh;
    line-height: 1.55;
    resize: vertical;
  }

  .section-title :where(.vector-img, .lucide) {
    color: var(--accent);
  }

  .story-options {
    justify-content: space-between;
  }

  .story-options .field-label {
    flex-direction: row;
    margin-top: 0;
    white-space: nowrap;
  }

  .story-options .choice-input {
    width: 80px;
  }

  .story-summary {
    padding: 12px;
    border-radius: 8px;
    background: var(--surface-raised);
    color: var(--text-muted);
  }

  .story-summary .item-text {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .story-preview {
    max-height: 24vh;
    overflow: auto;
  }

  .story-preview .content-section {
    padding: 12px 4px;
    border-top: 1px solid var(--line);
  }

  .shot-row {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .shot-row:focus-within {
    color: var(--accent);
  }

  .shot-row .item-text {
    flex: 1;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .shot-row .field-label {
    flex-direction: row;
    align-items: center;
    margin: 7px 0;
  }

  .section-footer.button-row {
    position: sticky;
    bottom: 0;
    padding-block: 8px 2px;
    background: var(--surface);
  }

  [role='alert'] {
    color: var(--danger-text);
    overflow-wrap: anywhere;
  }

  .section-footer.button-row .control-btn {
    flex: none;
    min-width: 82px;
  }
}
</style>
