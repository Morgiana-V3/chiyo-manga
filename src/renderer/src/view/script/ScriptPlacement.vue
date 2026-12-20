<template>
  <button
    ref="trigger"
    class="view--script-placement control-btn"
    aria-label="剧本台词"
    data-tooltip="剧本台词"
    :aria-expanded="!!position"
    :disabled="composition.transforming"
    @click="open"
  >
    <BookOpenText :size="16" /><i
      v-if="isDirty"
      class="script-dot"
    />
  </button>
  <Popover
    v-if="position"
    :x="position.x"
    :y="position.y"
    label="剧本台词"
    @close="position = undefined"
  >
    <div class="view--script-placement script-box">
      <header class="section-heading-row">
        <strong class="emphasis-text">本页剧本</strong>
        <span
          v-if="isEditing"
          class="item-text"
          >{{ source.length }} / 10000</span
        >
        <button
          v-else
          class="control-btn"
          @click="edit"
        >
          <Pencil :size="13" />编辑
        </button>
      </header>
      <button
        v-if="differences.length"
        class="arrange control-btn"
        :disabled="state?.busy"
        @click="reconcile"
      >
        核对剧本 · {{ differences.length }} 处<ArrowRight :size="14" />
      </button>
      <template v-if="isEditing">
        <textarea
          ref="field"
          v-model="source"
          class="memo-input"
          aria-label="本页剧本"
          rows="7"
          maxlength="10000"
          :readonly="isApplyingLettering || state?.busy"
          placeholder="角色名：对白内容&#10;旁白：叙述内容&#10;拟声：声音效果"
          @keydown="scriptKey"
        />
        <p
          v-if="hasChanged"
          class="desc-text"
          role="alert"
        >
          原稿已更新，可对照草稿选择要保留的版本。
        </p>
        <p
          v-else-if="isDiscarding"
          class="desc-text"
          role="alert"
        >
          再次点击将放弃本页草稿，保留已保存的剧本。
        </p>
        <p
          v-else
          class="desc-text"
        >
          每行写一句角色对白、旁白或拟声。也可用引号标记对白。
        </p>
        <div class="save">
          <button
            v-if="hasChanged"
            class="control-btn"
            @click="compare"
          >
            对照草稿
          </button>
          <button
            v-else-if="page?.story || isDirty"
            class="control-btn"
            :disabled="state?.busy || isApplyingLettering"
            @click="load"
          >
            <template v-if="isDiscarding">确认放弃</template>
            <template v-else>{{ isDirty ? '放弃修改' : '取消' }}</template>
          </button>
          <button
            class="primary control-btn"
            :disabled="state?.busy || isApplyingLettering || hasChanged || (!source && !isDirty)"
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
          class="arrange control-btn"
          :disabled="state?.busy"
          @click="arrange()"
        >
          批量上页 · {{ pending }} 句<ArrowRight :size="14" />
        </button>
        <p
          v-if="differences.length"
          class="desc-text"
        >
          先核对已有气泡，再放入新句，可避免重复排字。
        </p>
        <p
          v-else-if="!scriptLines.length"
          class="desc-text"
        >
          还没找到台词。用引号或「角色：对白」标记。
        </p>
        <p
          v-else-if="!pending"
          class="desc-text"
        >
          全部台词已上页，点击可定位。
        </p>
        <p
          v-else-if="canPlace"
          class="desc-text"
        >
          点击放入「{{ panel?.name }}」，也可拖入其他画格。
        </p>
        <p
          v-else
          class="desc-text"
        >
          拖入画格，或点击打开排版预览。
        </p>
        <ol class="sequence-list">
          <li
            v-for="line in scriptLines"
            :key="line.from"
            class="list-item"
          >
            <button
              class="control-btn"
              :draggable="!line.placed"
              :disabled="state?.busy"
              :title="line.issue || (line.placed ? '定位台词' : '放入画格')"
              :class="{ 'is-placed': line.placed }"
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
              <span class="item-text"
                ><b v-if="line.speaker">{{ line.speaker }} · </b>{{ line.text }}</span
              >
            </button>
          </li>
        </ol>
      </template>
      <p
        v-if="error"
        class="desc-text"
        role="alert"
      >
        {{ error }}
      </p>
    </div>
  </Popover>
  <Teleport to="body">
    <ScriptReconcileDialog
      v-if="isReconciling && page && state"
      :page="page"
      :assets="state.project.assets"
      @close="closeLayout"
    />
    <ScriptLayoutDialog
      v-if="isLayout && page && state"
      :page="page"
      :assets="state.project.assets"
      :direction="(state.project.binding ?? defaultBinding).direction"
      :initial-id="panel?.id"
      :initial-offset="layoutStart"
      @close="closeLayout"
    />
  </Teleport>
</template>

<script lang="ts" setup>
/** 将剧本内容与画格目标关联，预览并提交对白或画面说明的放置位置。 */
import { computed, ref, watch, nextTick } from 'vue'
import { BookOpenText, ArrowRight, Pencil, Check, AlertCircle, GripVertical } from 'lucide-vue-next'

import {
  page,
  state,
  error,
  commandService,
  documentService,
  annotationService,
} from '@/renderer/src/service/editor'
import {
  letteringSession,
  isApplyingLettering,
  scriptDrafts,
} from '@/renderer/src/store/lettering-session'
import { defaultBinding } from '@/shared/book/book-spreads'
import { isLayerLocked } from '@/shared/layer/layers'
import { scriptDifferences } from '@/shared/script/script-reconcile'
import type { Layer } from '@/shared/model'
import { placeScriptLine, scriptLineMime, scriptLines } from '@/renderer/src/service/script'
import { composition } from '@/renderer/src/store/composition-context'
import Popover from '@/renderer/src/component/Popover.vue'

import ScriptLayoutDialog from './ScriptLayoutDialog.vue'
import ScriptReconcileDialog from './ScriptReconcileDialog.vue'

const props = defineProps<{ panel?: Layer }>()
const position = ref<{ x: number; y: number }>()
const draft = computed(() => scriptDrafts.get(page.value?.id ?? ''))
const isDirty = computed(() => !!draft.value)
const source = computed({
  get: () => draft.value?.after ?? page.value?.story ?? '',
  set: (value: string) => {
    if (page.value) {
      letteringSession.updateScript(page.value, value)
    }
  },
})
const hasChanged = computed(() => !!draft.value && draft.value.before !== (page.value?.story ?? ''))
const isEditing = ref(false)
const isLayout = ref(false)
const isReconciling = ref(false)
const differences = computed(() =>
  page.value && position.value && !isDirty.value ? scriptDifferences(page.value) : [],
)
const isDiscarding = ref(false)
const field = ref<HTMLTextAreaElement>()
const trigger = ref<HTMLButtonElement>()
const layoutStart = ref<number>()
watch(
  [() => page.value?.id, () => page.value?.story],
  () => {
    isEditing.value = isDirty.value || !page.value?.story
  },
  { immediate: true },
)
watch([source, position], () => {
  isDiscarding.value = false
})
const load = () => {
  if (isDirty.value && !isDiscarding.value) {
    isDiscarding.value = true
    return
  }
  if (page.value) {
    letteringSession.discardScript(page.value.id)
  }
  isEditing.value = !page.value?.story
}
const compare = () => {
  position.value = undefined
  letteringSession.openScriptDrafts(page.value?.id)
}
const pending = computed(() => scriptLines.value.filter((l) => !l.placed).length)
const canPlace = computed(
  () => !!props.panel && !!page.value && !isLayerLocked(page.value.layers, props.panel),
)
const open = (event: MouseEvent) => {
  if (isDirty.value) {
    isEditing.value = true
  }
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
  position.value = { x: rect.left, y: rect.bottom }
  if (isEditing.value) {
    void nextTick(() => field.value?.focus())
  }
}
const edit = () => {
  isEditing.value = true
  void nextTick(() => field.value?.focus())
}
const save = async () => {
  if (!page.value || state.value?.busy || hasChanged.value || isApplyingLettering.value) return
  if (!draft.value || (await documentService.applyLettering([], '已应用本页剧本', [draft.value]))) {
    isEditing.value = isDirty.value || !page.value?.story
  }
}
const saveFile = async () => {
  await documentService.dispatchFileCommand('save')
  if (!isDirty.value && page.value?.story) {
    isEditing.value = false
  }
}
const scriptKey = (event: KeyboardEvent) => {
  if (event.isComposing || event.keyCode === 229 || (!event.ctrlKey && !event.metaKey)) return
  if (event.key === 'Enter') {
    void save()
  } else if (event.key.toLowerCase() === 's') {
    void saveFile()
  } else {
    return
  }
  event.preventDefault()
}
const reconcile = () => {
  position.value = undefined
  isReconciling.value = true
}
const start = (event: DragEvent, offset: number) => {
  if (isDirty.value || !event.dataTransfer || !page.value) {
    event.preventDefault()
    return
  }
  event.dataTransfer.effectAllowed = 'copy'
  event.dataTransfer.setData(
    scriptLineMime,
    JSON.stringify([page.value.id, offset, state.value?.project.revision]),
  )
}
const arrange = (from?: number) => {
  layoutStart.value = from
  position.value = undefined
  isLayout.value = true
}
const closeLayout = () => {
  isLayout.value = false
  isReconciling.value = false
  trigger.value?.focus({ preventScroll: true })
}
const place = async (offset: number, targetId?: string) => {
  if (targetId) {
    annotationService.selectAnnotation(undefined)
    await commandService.execute({ type: 'selection.set', id: targetId })
    position.value = undefined
  } else if (!canPlace.value || !props.panel) {
    arrange(offset)
  } else if (await placeScriptLine(offset, props.panel)) {
    position.value = undefined
  }
}
</script>

<style lang="less" scoped>
:where(.view--script-placement) {
  &.script-box {
    display: grid;
    gap: 10px;
    min-width: 0;
  }

  &.script-box .section-heading-row,
  .save {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
  }

  .save {
    justify-content: flex-end;
  }

  &.script-box .section-heading-row .item-text,
  &.script-box .desc-text {
    font-size: 12px;
    color: var(--text-muted);
  }

  &.script-box .desc-text {
    margin: 0;
    line-height: 1.55;
    overflow-wrap: anywhere;
  }

  &.script-box .memo-input {
    width: 100%;
    min-height: 62px;
    max-height: 40vh;
    line-height: 1.6;
    resize: vertical;
  }

  &.script-box .sequence-list {
    display: grid;
    gap: 4px;
    padding: 0;
    margin: 0;
    list-style: none;
  }

  &.script-box .list-item .control-btn {
    justify-content: flex-start;
    width: 100%;
    padding: 7px;
    line-height: 1.5;
    text-align: left;
    white-space: normal;
    overflow-wrap: anywhere;
  }

  .arrange {
    justify-content: space-between;
  }

  &.script-box :where(.control-btn).is-placed {
    background: transparent;
    color: var(--text-muted);
  }

  &.script-box [draggable='true'] {
    cursor: grab;
  }

  .script-dot {
    position: absolute;
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: var(--text);
    translate: 9px -9px;
  }
}
</style>
