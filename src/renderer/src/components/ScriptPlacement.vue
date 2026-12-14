<script setup lang="ts">
import { computed, ref, watch, nextTick } from 'vue'
import { BookOpenText, ArrowRight, Pencil, Check, AlertCircle, GripVertical } from 'lucide-vue-next'
import { execute, page, state, error, file, applyLettering, selectAnnotation } from '../editor'
import {
  applyingLettering,
  scriptDrafts,
  openScriptDrafts,
  updateScript,
} from '../lettering-session'
import { defaultBinding } from '../../../shared/book-spreads'
import { isLayerLocked } from '../../../shared/layers'
import { scriptDifferences } from '../../../shared/script-reconcile'
import type { Layer } from '../../../shared/model'
import { placeScriptLine, scriptLineMime, scriptLines } from '../board/script-placement'
import { composition } from '../board/composition-context'
import BoardPopover from '../board/BoardPopover.vue'
import ScriptLayoutDialog from './ScriptLayoutDialog.vue'
import ScriptReconcileDialog from './ScriptReconcileDialog.vue'

const props = defineProps<{ panel?: Layer }>()
const position = ref<{ x: number; y: number }>()
const draft = computed(() => scriptDrafts.get(page.value?.id ?? ''))
const dirty = computed(() => !!draft.value)
const source = computed({
  get: () => draft.value?.after ?? page.value?.story ?? '',
  set: (value: string) => {
    if (page.value) updateScript(page.value, value)
  },
})
const changed = computed(() => !!draft.value && draft.value.before !== (page.value?.story ?? ''))
const editing = ref(false)
const layout = ref(false)
const reconciling = ref(false)
const differences = computed(() =>
  page.value && position.value && !dirty.value ? scriptDifferences(page.value) : [],
)
const discarding = ref(false)
const field = ref<HTMLTextAreaElement>()
const trigger = ref<HTMLButtonElement>()
const layoutStart = ref<number>()
watch(
  [() => page.value?.id, () => page.value?.story],
  () => {
    editing.value = dirty.value || !page.value?.story
  },
  { immediate: true },
)
watch([source, position], () => {
  discarding.value = false
})
function load() {
  if (dirty.value && !discarding.value) {
    discarding.value = true
    return
  }
  if (page.value) scriptDrafts.delete(page.value.id)
  editing.value = !page.value?.story
}
function compare() {
  position.value = undefined
  openScriptDrafts(page.value?.id)
}
const pending = computed(() => scriptLines.value.filter((l) => !l.placed).length)
const canPlace = computed(
  () => !!props.panel && !!page.value && !isLayerLocked(page.value.layers, props.panel),
)
function open(event: MouseEvent) {
  if (dirty.value) editing.value = true
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
  position.value = { x: rect.left, y: rect.bottom }
  if (editing.value) void nextTick(() => field.value?.focus())
}
function edit() {
  editing.value = true
  void nextTick(() => field.value?.focus())
}
async function save() {
  if (!page.value || state.value?.busy || changed.value || applyingLettering.value) return
  if (!draft.value || (await applyLettering([], '已应用本页剧本', [draft.value]))) {
    editing.value = dirty.value || !page.value?.story
  }
}
async function saveFile() {
  await file('save')
  if (!dirty.value && page.value?.story) editing.value = false
}
function scriptKey(event: KeyboardEvent) {
  if (event.isComposing || event.keyCode === 229 || (!event.ctrlKey && !event.metaKey)) return
  if (event.key === 'Enter') void save()
  else if (event.key.toLowerCase() === 's') void saveFile()
  else return
  event.preventDefault()
}
function reconcile() {
  position.value = undefined
  reconciling.value = true
}
function start(event: DragEvent, offset: number) {
  if (dirty.value || !event.dataTransfer || !page.value) {
    event.preventDefault()
    return
  }
  event.dataTransfer.effectAllowed = 'copy'
  event.dataTransfer.setData(
    scriptLineMime,
    JSON.stringify([page.value.id, offset, state.value?.project.revision]),
  )
}
function arrange(from?: number) {
  layoutStart.value = from
  position.value = undefined
  layout.value = true
}
function closeLayout() {
  layout.value = false
  reconciling.value = false
  trigger.value?.focus({ preventScroll: true })
}
async function place(offset: number, targetId?: string) {
  if (targetId) {
    selectAnnotation(undefined)
    await execute({ type: 'selection.set', id: targetId })
    position.value = undefined
  } else if (!canPlace.value || !props.panel) arrange(offset)
  else if (await placeScriptLine(offset, props.panel)) position.value = undefined
}
</script>
<template>
  <button
    ref="trigger"
    aria-label="剧本台词"
    data-tooltip="剧本台词"
    :aria-expanded="!!position"
    :disabled="composition.transforming || !!composition.templatePreview"
    @click="open"
  >
    <BookOpenText :size="16" /><i
      v-if="dirty"
      class="script-dot"
    />
  </button>
  <BoardPopover
    v-if="position"
    :x="position.x"
    :y="position.y"
    label="剧本台词"
    @close="position = undefined"
  >
    <div class="script-box">
      <header>
        <strong>本页剧本</strong>
        <span v-if="editing">{{ source.length }} / 10000</span>
        <button
          v-else
          @click="edit"
        >
          <Pencil :size="13" />编辑
        </button>
      </header>
      <button
        v-if="differences.length"
        class="arrange"
        :disabled="state?.busy"
        @click="reconcile"
      >
        核对剧本 · {{ differences.length }} 处<ArrowRight :size="14" />
      </button>
      <template v-if="editing">
        <textarea
          ref="field"
          v-model="source"
          aria-label="本页剧本"
          rows="7"
          maxlength="10000"
          :readonly="applyingLettering || state?.busy"
          placeholder="角色名：对白内容&#10;旁白：叙述内容&#10;拟声：声音效果"
          @keydown="scriptKey"
        />
        <p
          v-if="changed"
          role="alert"
        >
          原稿已更新，可对照草稿选择要保留的版本。
        </p>
        <p
          v-else-if="discarding"
          role="alert"
        >
          再次点击将放弃本页草稿，保留已保存的剧本。
        </p>
        <p v-else>每行写一句角色对白、旁白或拟声。也可用引号标记对白。</p>
        <div class="save">
          <button
            v-if="changed"
            @click="compare"
          >
            对照草稿
          </button>
          <button
            v-else-if="page?.story || dirty"
            :disabled="state?.busy || applyingLettering"
            @click="load"
          >
            <template v-if="discarding">确认放弃</template>
            <template v-else>{{ dirty ? '放弃修改' : '取消' }}</template>
          </button>
          <button
            class="primary"
            :disabled="state?.busy || applyingLettering || changed || (!source && !dirty)"
            title="保存剧本（Ctrl+Enter）"
            @click="save"
          >
            保存剧本
          </button>
        </div>
      </template>
      <template v-else>
        <button
          v-if="pending"
          class="arrange"
          :disabled="state?.busy"
          @click="arrange()"
        >
          批量上页 · {{ pending }} 句<ArrowRight :size="14" />
        </button>
        <p v-if="differences.length">先核对已有气泡，再放入新句，可避免重复排字。</p>
        <p v-else-if="!scriptLines.length">还没找到台词。用引号或「角色：对白」标记。</p>
        <p v-else-if="!pending">全部台词已上页，点击可定位。</p>
        <p v-else-if="canPlace">点击放入「{{ panel?.name }}」，也可拖入其他画格。</p>
        <p v-else>拖入画格，或点击打开排版预览。</p>
        <ol>
          <li
            v-for="line in scriptLines"
            :key="line.from"
          >
            <button
              :draggable="!line.placed"
              :disabled="state?.busy"
              :title="line.issue || (line.placed ? '定位台词' : '放入画格')"
              :class="{ placed: line.placed }"
              @dragstart="start($event, line.from)"
              @click="place(line.from, line.targetId)"
            >
              <AlertCircle
                v-if="line.issue"
                :size="13"
              />
              <Check
                v-else-if="line.placed"
                :size="13"
              />
              <GripVertical
                v-else
                :size="13"
              />
              <span
                ><b v-if="line.speaker">{{ line.speaker }} · </b>{{ line.text }}</span
              >
            </button>
          </li>
        </ol>
      </template>
      <p
        v-if="error"
        role="alert"
      >
        {{ error }}
      </p>
    </div>
  </BoardPopover>
  <Teleport to="body">
    <ScriptReconcileDialog
      v-if="reconciling && page && state"
      :page="page"
      :assets="state.project.assets"
      @close="closeLayout"
    />
    <ScriptLayoutDialog
      v-if="layout && page && state"
      :page="page"
      :assets="state.project.assets"
      :direction="(state.project.binding ?? defaultBinding).direction"
      :initial-id="panel?.id"
      :initial-offset="layoutStart"
      @close="closeLayout"
    />
  </Teleport>
</template>
<style scoped lang="less">
.script-box {
  display: grid;
  gap: 10px;
  min-width: 0;
}

.script-box header,
.save {
  display: flex;
  align-items: center;
  gap: 6px;
  justify-content: space-between;
}

.save {
  justify-content: flex-end;
}

.script-box header span,
.script-box p {
  font-size: 12px;
  color: var(--text-muted);
}

.script-box p {
  margin: 0;
  line-height: 1.55;
  overflow-wrap: anywhere;
}

.script-box textarea {
  width: 100%;
  resize: vertical;
  line-height: 1.6;
}

.script-box ol {
  display: grid;
  gap: 4px;
  padding: 0;
  margin: 0;
  list-style: none;
}

.script-box li button {
  width: 100%;
  overflow-wrap: anywhere;
  text-align: left;
  justify-content: flex-start;
  white-space: normal;
  line-height: 1.5;
  padding: 7px;
}

.arrange {
  justify-content: space-between;
}

.script-box .placed {
  color: var(--text-muted);
  background: transparent;
}

.script-box [draggable='true'] {
  cursor: grab;
}

.script-dot {
  position: absolute;
  translate: 9px -9px;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--text);
}
</style>
