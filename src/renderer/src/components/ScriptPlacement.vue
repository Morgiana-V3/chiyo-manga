<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { BookOpenText } from 'lucide-vue-next'
import { execute, page, state, error } from '../editor'
import { isLayerLocked } from '../../../shared/layers'
import type { Layer } from '../../../shared/model'
import { placeScriptLine, scriptLineMime, scriptLines } from '../board/script-placement'
import BoardPopover from '../board/BoardPopover.vue'

const props = defineProps<{ panel?: Layer }>()
const position = ref<{ x: number; y: number }>()
const source = ref('')
watch(
  [() => page.value?.id, () => page.value?.story],
  () => {
    source.value = page.value?.story ?? ''
  },
  { immediate: true },
)
const dirty = computed(() => source.value !== (page.value?.story ?? ''))
const canPlace = computed(
  () => !!props.panel && !!page.value && !isLayerLocked(page.value.layers, props.panel),
)
function open(event: MouseEvent) {
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
  position.value = { x: rect.left, y: rect.bottom }
}
async function save() {
  const current = page.value
  if (current) {
    await execute(
      { type: 'page.update', pageId: current.id, patch: { story: source.value } },
      state.value?.project.revision,
    )
  }
}
function start(event: DragEvent, offset: number) {
  if (dirty.value || !event.dataTransfer || !page.value) {
    event.preventDefault()
    return
  }
  event.dataTransfer.effectAllowed = 'copy'
  event.dataTransfer.setData(scriptLineMime, JSON.stringify([page.value.id, offset]))
}
async function place(offset: number) {
  if (canPlace.value && props.panel && (await placeScriptLine(offset, props.panel))) {
    position.value = undefined
  }
}
</script>

<template>
  <button
    aria-label="剧本台词"
    data-tooltip="剧本台词"
    :aria-expanded="!!position"
    @click="open"
  >
    <BookOpenText :size="16" />
  </button>
  <BoardPopover
    v-if="position"
    :x="position.x"
    :y="position.y"
    label="剧本台词"
    @close="position = undefined"
  >
    <div class="script-box">
      <label
        >本页剧本<textarea
          v-model="source"
          rows="5"
          maxlength="10000"
          placeholder="角色：对白&#10;旁白：叙述文字&#10;拟声：轰隆"
        />
      </label>
      <button
        v-if="dirty"
        :disabled="state?.busy"
        @click="save"
      >
        保存剧本
      </button>
      <p v-if="!dirty && !scriptLines.length">输入带引号的对白，或用「角色：对白」分行。</p>
      <ol v-if="!dirty && scriptLines.length">
        <li
          v-for="line in scriptLines"
          :key="line.from"
        >
          <button
            :draggable="!line.placed"
            :disabled="line.placed || state?.busy"
            :title="canPlace ? '放入选中格，或拖入其他画格' : '拖入画格'"
            @dragstart="start($event, line.from)"
            @click="place(line.from)"
          >
            <span v-if="line.speaker">{{ line.speaker }} · </span>{{ line.text
            }}{{ line.placed ? ' · 已上页' : '' }}
          </button>
        </li>
      </ol>
      <p
        v-if="error"
        role="alert"
      >
        {{ error }}
      </p>
    </div>
  </BoardPopover>
</template>

<style scoped lang="less">
.script-box textarea {
  width: 100%;
  resize: vertical;
}

.script-box ol {
  display: grid;
  gap: 4px;
  max-height: 32vh;
  padding: 0;
  overflow: auto;
  list-style: none;
}

.script-box li button {
  width: 100%;
  overflow-wrap: anywhere;
  text-align: left;
}

.script-box [draggable='true'] {
  cursor: grab;
}
</style>
