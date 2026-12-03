<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import type { Page } from '../../../shared/model'
import { parseStory } from '../../../shared/story-layout'
import { useAnimatedDialog } from '../backdrop-close'
import { state, error, execute, notifyUndo, linkedScriptPages } from '../editor'

const props = defineProps<{ paper: Page; direction: 'rtl' | 'ltr' }>()
const emit = defineEmits<{ close: []; inserted: [id: string] }>()
const dialog = ref<HTMLDialogElement>()
const close = useAnimatedDialog(dialog, () => emit('close'))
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
    if (pages.length + (state.value?.project.pages.length ?? 0) > 100) {
      return { pages, message: '建页后超过工程的 100 页上限' }
    }
    return { pages }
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
  await execute({ type: 'pages.insert', anchor: { id: props.paper.id, side: 'after' }, pages })
  failure.value = error.value
  if (!failure.value) {
    notifyUndo('已从剧本插入 ' + pages.length + ' 页')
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
    <h2>从剧本批量建页</h2>
    <label
      >整话剧本<textarea
        v-model="source"
        rows="6"
        autofocus
        placeholder="用空行分隔镜头，用引号标记对白"
      />
    </label>
    <label
      >每页最多格数<input
        v-model.number="perPage"
        type="number"
        min="1"
        max="6"
        step="1"
    /></label>
    <p>
      插入「{{ paper.name }}」之后 · {{ direction === 'rtl' ? '从右向左' : '从左向右' }} ·
      {{ plan.pages?.length ?? 0 }} 页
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
            />格前翻页</label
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
        插入 {{ plan.pages?.length ?? 0 }} 页
      </button>
    </footer>
  </dialog>
</template>
<style scoped lang="less">
.story-preview {
  max-height: 32vh;
  overflow: auto;
}

.story-preview section {
  padding: 6px 0;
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
  flex-direction: row;
  align-items: center;
}
</style>
