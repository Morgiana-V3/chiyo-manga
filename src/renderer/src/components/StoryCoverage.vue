<script setup lang="ts">
import { computed, ref, watch, onMounted, onUnmounted, nextTick } from 'vue'
import type { Page } from '../../../shared/model'
import {
  linkedTargets,
  lineSnapshot,
  resolveStoryAnchor,
  storyAnchor,
  storyCoverage,
  storyLinkIssue,
  linkModes,
  type StoryLink,
  type StoryAnchor,
} from '../../../shared/story-links'
import { letteringParts, speakerName } from '../../../shared/lettering'
import { state, execute, error } from '../editor'
import { featureShotHash, renderPrintPage } from '../print-page'
const props = defineProps<{ page: Page; initialId?: string }>()
const emit = defineEmits<{ close: []; locate: [id: string] }>()
const dialog = ref<HTMLDialogElement>()
const source = ref<HTMLTextAreaElement>()
const text = computed(() => props.page.story ?? '')
const mode = ref<StoryLink['mode']>('adapt')
const anchor = ref<StoryAnchor>()
const targetId = ref('')
const editId = ref('')
const note = ref('')
const message = ref('')
const layers = computed(() =>
  linkedTargets(props.page, mode.value).sort(
    (a, b) => (a.readingOrder ?? 501) - (b.readingOrder ?? 501),
  ),
)
const target = computed(() => layers.value.find((l) => l.id === targetId.value))
const links = computed(() => props.page.storyLinks ?? [])
const excerpts = ref<Record<string, { image: string; hash: string }>>({})
const working = ref(false)
const saving = ref(false)
let serial = 0
const targetsToRender = computed(
  () =>
    new Set([
      ...links.value.filter((l) => l.mode === 'visual').map((l) => l.targetId),
      ...(mode.value === 'visual' && target.value ? [target.value.id] : []),
    ]),
)
const renderKey = computed(() =>
  JSON.stringify([props.page.id, props.page.width, props.page.height, props.page.layers]),
)
let cacheKey = ''
watch(
  [renderKey, () => [...targetsToRender.value].sort().join('|')],
  async () => {
    const token = ++serial
    const p = props.page
    if (cacheKey !== renderKey.value) {
      cacheKey = renderKey.value
      excerpts.value = {}
    }
    working.value = true
    try {
      for (const id of targetsToRender.value) {
        if (excerpts.value[id]) continue
        const panel = p.layers.find((l) => l.kind === 'panel' && l.id === id)
        if (!panel) continue
        const image = await renderPrintPage(p, panel, 'sample-final')
        const hash = await featureShotHash(p, panel, image)
        if (token !== serial) return
        excerpts.value = { ...excerpts.value, [id]: { image, hash } }
      }
    } catch (e) {
      if (token === serial) message.value = String(e)
    } finally {
      if (token === serial) working.value = false
    }
  },
  { immediate: true },
)
onUnmounted(() => {
  serial++
})
function issue(l: StoryLink) {
  if (
    l.mode === 'visual' &&
    !excerpts.value[l.targetId] &&
    linkedTargets(props.page, 'visual').some((t) => t.id === l.targetId)
  )
    return '正在读取画格'
  return storyLinkIssue(props.page, l, excerpts.value[l.targetId]?.hash)
}
const coverage = computed(() =>
  storyCoverage(
    text.value,
    links.value.filter((l) => !issue(l)).map((l) => l.anchor),
  ),
)
const proposal = computed<StoryLink | undefined>(() => {
  if (!anchor.value || !target.value) return
  const snapshot =
    mode.value === 'visual' ? excerpts.value[target.value.id]?.hash : lineSnapshot(target.value)
  if (!snapshot) return
  return {
    id: editId.value,
    anchor: anchor.value,
    targetId: target.value.id,
    mode: mode.value,
    snapshot,
    note: note.value,
  }
})
const problem = computed(() =>
  proposal.value
    ? storyLinkIssue(props.page, proposal.value, excerpts.value[proposal.value.targetId]?.hash)
    : '',
)
function select() {
  const t = source.value
  if (!t || t.selectionStart === t.selectionEnd) return
  try {
    anchor.value = storyAnchor(text.value, t.selectionStart, t.selectionEnd)
    message.value = ''
  } catch (e) {
    message.value = String(e)
  }
}
function reset() {
  editId.value = ''
  anchor.value = undefined
  targetId.value = layers.value[0]?.id ?? ''
  note.value = ''
  message.value = ''
}
function setMode(v: StoryLink['mode']) {
  mode.value = v
  if (!layers.value.some((l) => l.id === targetId.value)) targetId.value = layers.value[0]?.id ?? ''
}
async function open(l: StoryLink) {
  editId.value = l.id
  mode.value = l.mode
  targetId.value = l.targetId
  anchor.value = l.anchor
  note.value = l.note
  message.value = ''
  const at = resolveStoryAnchor(text.value, l.anchor)
  await nextTick()
  if (at >= 0) source.value?.setSelectionRange(at, at + l.anchor.text.length)
}
async function save() {
  const p = proposal.value
  if (!p || problem.value || saving.value) return
  saving.value = true
  try {
    const id = editId.value || crypto.randomUUID()
    await execute({ type: 'story.link.set', pageId: props.page.id, link: { ...p, id } })
    if (error.value) message.value = error.value
    else {
      editId.value = id
      message.value = '已记录原文对应'
    }
  } finally {
    saving.value = false
  }
}
async function remove() {
  if (!editId.value) return
  await execute({ type: 'story.link.remove', pageId: props.page.id, id: editId.value })
  if (error.value) message.value = error.value
  else reset()
}
function label(l: (typeof props.page.layers)[number]) {
  const panel = props.page.layers.find((p) => p.id === l.parentId)
  return l.kind === 'panel'
    ? l.name
    : [panel?.name, speakerName(l) || l.name, letteringParts(l).join(' ／ ')]
        .filter(Boolean)
        .join(' · ')
}
onMounted(() => {
  dialog.value?.showModal()
  const old = links.value.find((l) => l.id === props.initialId)
  if (old) void open(old)
  else reset()
})
</script>
<template>
  <dialog
    ref="dialog"
    aria-label="原文改编对照"
    class="story-coverage"
    @close.self="emit('close')"
    @keydown.stop
  >
    <header class="section-heading">
      <h2>原文改编对照 · {{ page.name }}</h2>
      <button @click="dialog?.close()">关闭</button>
    </header>
    <p v-if="!text">这页还没有故事原文。</p>
    <div
      v-else
      class="source-columns"
    >
      <section>
        <label
          >选取原文<textarea
            ref="source"
            readonly
            :value="text"
            rows="6"
            aria-label="选取故事原文"
            @select="select"
            @pointerup="select"
            @keyup="select"
          />
        </label>
        <p>已有有效对应 {{ coverage.covered }} / {{ coverage.total }} 字</p>
        <p
          class="source-range"
          aria-label="原文覆盖"
        >
          <span
            v-for="s in coverage.segments"
            :key="s.start"
            :class="{ covered: s.covered }"
            >{{ s.text }}</span
          >
        </p>
        <div
          class="source-list"
          aria-label="原文对应记录"
        >
          <button
            v-for="l in links"
            :key="l.id"
            :aria-pressed="editId === l.id"
            @click="open(l)"
          >
            <strong>{{ linkModes[l.mode] }} · {{ issue(l) || '已核对' }}</strong
            ><span>{{ l.anchor.text }}</span>
          </button>
        </div>
      </section>
      <section class="source-form">
        <p>{{ anchor?.text || '请在左侧原文中选中要交代的词句。' }}</p>
        <label
          >对应方式<select
            aria-label="对应方式"
            :value="mode"
            @change="setMode(($event.target as HTMLSelectElement).value as StoryLink['mode'])"
          >
            <option
              v-for="(s, k) in linkModes"
              :key="k"
              :value="k"
            >
              {{ s }}
            </option>
          </select></label
        >
        <label
          >成页目标<select
            v-model="targetId"
            aria-label="成页目标"
          >
            <option
              v-if="targetId && !target"
              :value="targetId"
            >
              原目标已移除
            </option>
            <option
              v-for="l in layers"
              :key="l.id"
              :value="l.id"
            >
              {{ label(l) }}
            </option>
          </select></label
        >
        <img
          v-if="mode === 'visual' && excerpts[targetId]"
          :src="excerpts[targetId].image"
          alt="目标画格出稿预览"
        />
        <p v-else-if="mode === 'visual' && working">正在读取画格…</p>
        <blockquote v-else-if="target">{{ letteringParts(target).join(' ／ ') }}</blockquote>
        <label
          >改编说明<input
            v-model="note"
            aria-label="改编说明"
            maxlength="500"
        /></label>
        <p
          v-if="problem"
          role="alert"
        >
          {{ problem }}
        </p>
        <p
          v-if="message"
          role="status"
        >
          {{ message }}
        </p>
        <div class="source-actions">
          <button
            :disabled="!proposal || !!problem || saving || state?.busy"
            @click="save"
          >
            {{ editId ? '更新对应' : '保存对应' }}</button
          ><button
            v-if="editId"
            @click="reset"
          >
            新建对应</button
          ><button
            v-if="editId"
            @click="remove"
          >
            移除对应</button
          ><button
            v-if="target"
            @click="emit('locate', target.id)"
          >
            定位到画布
          </button>
        </div>
      </section>
    </div>
  </dialog>
</template>
<style scoped lang="less">
.story-coverage {
  width: min(920px, 94vw);
  max-height: 90vh;
  overflow: auto;
  padding: 18px;
}

.source-columns {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 16px;
}

.source-columns label,
.source-form,
.source-list {
  display: grid;
  gap: 6px;
  align-content: start;
}

.source-columns textarea {
  resize: vertical;
}

.source-range {
  white-space: pre-wrap;
  line-height: 1.8;
}

.source-range .covered {
  background: #174d45;
  color: #dcfff3;
}

.source-list button {
  display: grid;
  gap: 3px;
  text-align: left;
}

.source-form img {
  width: 100%;
  height: 180px;
  object-fit: contain;
  background: #eee;
}

.source-form p,
.source-form blockquote {
  margin: 4px 0;
}

.source-actions {
  display: flex;
  gap: 5px;
  flex-wrap: wrap;
}
</style>
