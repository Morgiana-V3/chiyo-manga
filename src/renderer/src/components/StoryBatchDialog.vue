<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { ScrollText } from 'lucide-vue-next'
import {
  adoptedPages,
  isBlankPage,
  maxBookPages,
  maxPageVersions,
  type Page,
} from '../../../shared/model'
import { parseStory } from '../../../shared/story-layout'
import { useAnimatedDialog } from '../backdrop-close'
import { state, error, execute, notifyUndo, linkedScriptPages } from '../editor'

const props = defineProps<{ paper: Page; direction: 'rtl' | 'ltr' }>()
const emit = defineEmits<{ close: []; inserted: [id: string] }>()
const dialog = ref<HTMLDialogElement>()
const close = useAnimatedDialog(dialog, () => emit('close'))
const canUseBlank = computed(() => !props.paper.spread && isBlankPage(props.paper))
const useBlank = ref(canUseBlank.value && state.value?.project.pages.length === 1)
const source = ref('')
const perPage = ref(4)
const breaks = ref<string[]>([])
const shots = computed(() => parseStory(source.value))
watch(
  shots,
  () => {
    breaks.value = []
  },
  { flush: 'sync' },
)
const busy = ref(false)
const failure = ref('')
const plan = computed(() => {
  try {
    const sequence = shots.value.map((shot) => ({
      ...shot,
      pageBreakBefore: breaks.value.includes(shot.id),
    }))
    const pages = linkedScriptPages(sequence, props.paper, perPage.value, props.direction)
    const reuse = canUseBlank.value && useBlank.value
    if (reuse && pages.length) {
      pages[0] = { ...pages[0], id: props.paper.id, name: props.paper.name }
    }
    const project = state.value?.project
    if (project && pages.length + project.pages.length - Number(reuse) > maxPageVersions)
      return { pages, message: `建页后超过 ${maxPageVersions} 个页面版本，请清理不用的备选` }
    if (project && pages.length + adoptedPages(project).length - Number(reuse) > maxBookPages) {
      return { pages, message: '建页后超过工程的 100 页上限' }
    }
    return { pages, reuse }
  } catch (cause) {
    return { message: cause instanceof Error ? cause.message : String(cause) }
  }
})
async function insert() {
  const pages = plan.value.pages
  if (!pages?.length || plan.value.message || busy.value || state.value?.busy) {
    return
  }
  busy.value = true
  const side = plan.value.reuse ? 'use-blank' : 'after'
  await execute({
    type: 'pages.insert',
    anchor: { id: props.paper.id, side },
    pages,
    pageBoards: true,
  })
  failure.value = error.value
  if (!failure.value) {
    notifyUndo('已将剧本排成 ' + pages.length + ' 页')
    close(() => {
      emit('inserted', pages[0].id)
      emit('close')
    })
  } else {
    busy.value = false
  }
}
onMounted(() => dialog.value?.showModal())
</script>
<template>
  <dialog
    ref="dialog"
    class="workflow-dialog"
    aria-label="从剧本批量建页"
    @cancel.prevent="!busy && close()"
    @keydown.stop
  >
    <h2><ScrollText :size="18" />剧本分镜</h2>
    <label
      >整话剧本<textarea
        v-model="source"
        rows="8"
        autofocus
        placeholder="用空行分隔镜头，用引号标出对白。&#10;&#10;推开门，排练室里只亮着一盏灯。&#10;&#10;“你怎么还没走？”"
      />
    </label>
    <div class="story-options">
      <label
        >每页最多
        <select v-model.number="perPage">
          <option
            v-for="count in 6"
            :key="count"
            :value="count"
          >
            {{ count }} 格
          </option>
        </select>
      </label>
      <label v-if="canUseBlank"
        ><input
          v-model="useBlank"
          type="checkbox"
        />从当前空白页开始</label
      >
    </div>
    <p class="story-summary">
      <span>{{
        useBlank && canUseBlank ? '从「' + paper.name + '」开始' : '插在「' + paper.name + '」之后'
      }}</span>
      · {{ direction === 'rtl' ? '从右向左' : '从左向右' }} · {{ shots.length }} 格
    </p>
    <div class="story-preview">
      <section
        v-for="(sheet, index) in plan.pages"
        :key="sheet.layers[0].id"
      >
        <strong>第 {{ index + 1 }} 页</strong>
        <div
          v-for="panel in sheet.layers.filter((layer) => layer.kind === 'panel')"
          :key="panel.id"
          class="shot-row"
        >
          <span>{{ panel.name }} · {{ shots.find((shot) => shot.id === panel.id)?.source }}</span>
          <label v-if="panel.id !== shots[0]?.id"
            ><input
              v-model="breaks"
              type="checkbox"
              :value="panel.id"
            />从此格另起一页</label
          >
        </div>
      </section>
    </div>
    <p
      v-if="plan.message || failure"
      role="alert"
    >
      {{ plan.message || failure }}
    </p>
    <footer class="button-row">
      <button
        :disabled="busy"
        @click="close()"
      >
        取消</button
      ><button
        class="primary"
        :disabled="!plan.pages?.length || !!plan.message || busy || state?.busy"
        @click="insert"
      >
        {{ busy ? '正在建页…' : '生成 ' + (plan.pages?.length ?? 0) + ' 页' }}
      </button>
    </footer>
  </dialog>
</template>
<style scoped lang="less">
h2,
.story-options,
.story-options label,
.story-summary {
  display: flex;
  align-items: center;
  gap: 10px;
}

h2 svg {
  color: var(--accent);
}

.story-options {
  justify-content: space-between;
}

.story-options label {
  flex-direction: row;
  white-space: nowrap;
  margin-top: 0;
}

.story-options select {
  width: 80px;
}

.story-summary {
  padding: 12px;
  background: var(--surface-raised);
  border-radius: 8px;
  color: var(--text-muted);
}

.story-summary span {
  white-space: nowrap;
  text-overflow: ellipsis;
  overflow: hidden;
}

.story-preview {
  max-height: 25vh;
  overflow: auto;
}

.story-preview section {
  padding: 12px 4px;
  border-top: 1px solid var(--line);
}

.shot-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.shot-row span {
  flex: 1;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.shot-row label {
  margin: 7px 0;
  flex-direction: row;
  align-items: center;
}

footer.button-row button {
  flex: none;
  min-width: 82px;
}
</style>
