<template>
  <div
    ref="roster"
    class="view--obstacle-fields obstacle-list"
    role="group"
    aria-label="选择阻挡物"
  >
    <button
      v-for="entry in items"
      :key="entry.id"
      class="control-btn"
      :title="entry.name"
      :aria-pressed="item.id === entry.id"
      @click="emit('choose', entry.id)"
    >
      <b class="key-text">{{ obstacleLetter(entry.id) }}</b>
      <span class="item-text">{{ entry.name || '未命名' }}</span>
    </button>
  </div>
  <div class="view--obstacle-fields object-name">
    <label class="field-label"
      >名称<input
        :key="item.id"
        class="field-input"
        aria-label="阻挡物名称"
        maxlength="40"
        :value="item.name"
        @input="rename"
        @blur="isTyping = false"
    /></label>
    <button
      class="icon-button control-btn"
      aria-label="删除阻挡物"
      title="删除阻挡物"
      @click="emit('remove')"
    >
      <Trash2 :size="15" />
    </button>
  </div>
  <div
    class="view--obstacle-fields object-presets"
    role="group"
    aria-label="阻挡物类型"
  >
    <button
      v-for="(type, kind) in obstacleTypes"
      :key="kind"
      class="control-btn"
      :title="type.name + ' · ' + type.heightCm + ' 厘米'"
      :aria-pressed="item.kind === kind"
      @click="preset(kind)"
    >
      {{ type.name }}
    </button>
  </div>
  <div class="view--obstacle-fields object-height">
    <label class="field-label"
      >高度<input
        class="field-input"
        type="number"
        aria-label="阻挡物高度"
        min="1"
        max="400"
        :value="item.heightCm"
        @change="measure('heightCm', $event)"
      />
      cm</label
    >
    <span class="item-text">按不透明方块估算遮挡</span>
  </div>
  <div class="view--obstacle-fields object-extents">
    <label
      v-for="(label, key) in axes"
      :key="key"
      class="field-label"
      >{{ label }}
      <input
        class="field-input"
        type="number"
        :aria-label="'阻挡物' + label"
        :min="key === 'x' || key === 'y' ? 0 : 2"
        max="100"
        :value="Math.round(item[key] * 100)"
        @change="measure(key, $event)"
      />%
    </label>
  </div>
</template>

<script lang="ts" setup>
/** 按障碍物形状提供位置、朝向和尺寸字段，向场景编辑器报告修改。 */
import { ref, watch } from 'vue'
import { Trash2 } from 'lucide-vue-next'

import {
  moveObstacle,
  resizeObstacle,
  obstacleLetter,
  obstacleTypes,
  type BlockingObstacle,
} from '@/shared/blocking/scene-obstacles'

const props = defineProps<{ item: BlockingObstacle; items: BlockingObstacle[] }>()
const emit = defineEmits<{
  choose: [id: number]
  edit: [item: BlockingObstacle, record?: boolean]
  remove: []
}>()
const roster = ref<HTMLElement>()
let isTyping = false
watch(
  () => props.item.id,
  () => {
    isTyping = false
    roster.value
      ?.querySelector('[aria-pressed="true"]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  },
  { immediate: true, flush: 'post' },
)

const rename = (event: Event) => {
  emit('edit', { ...props.item, name: (event.target as HTMLInputElement).value }, !isTyping)
  isTyping = true
}
const preset = (kind: BlockingObstacle['kind']) => {
  const { item } = props
  const type = obstacleTypes[kind]
  const name = item.name === obstacleTypes[item.kind].name ? type.name : item.name
  emit('edit', { ...item, name, kind, heightCm: type.heightCm })
}
const axes = { x: 'X', y: 'Y', width: '宽', height: '深' } as const
const measure = (key: keyof typeof axes | 'heightCm', event: Event) => {
  const input = event.target as HTMLInputElement
  const item = props.item
  let next = item
  if (Number.isFinite(input.valueAsNumber)) {
    const n = Math.round(input.valueAsNumber)
    if (key === 'heightCm') {
      next = { ...item, heightCm: Math.min(400, Math.max(1, n)) }
    } else if (key === 'x' || key === 'y') {
      next = moveObstacle(item, key === 'x' ? n / 100 : item.x, key === 'y' ? n / 100 : item.y)
    } else {
      next = resizeObstacle(item, 'se', {
        x: item.x + (key === 'width' ? n / 100 : item.width),
        y: item.y + (key === 'height' ? n / 100 : item.height),
      })
    }
  }
  input.value = String(key === 'heightCm' ? next.heightCm : Math.round(next[key] * 100))
  if (next[key] !== item[key]) {
    emit('edit', next)
  }
}
</script>

<style lang="less" scoped>
:where(.view--obstacle-fields) {
  &.obstacle-list,
  &.object-height,
  &.object-name,
  &.object-presets {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  &.obstacle-list {
    flex-wrap: wrap;
    flex: none;
    max-height: 74px;
    overflow: auto;
  }

  &.obstacle-list .control-btn {
    min-width: 0;
    padding: 4px 9px 4px 5px;
  }

  &.obstacle-list .key-text {
    flex: none;
    width: 18px;
    border-radius: 4px;
    background: #e3b171;
    color: #382c20;
    line-height: 18px;
  }

  &.obstacle-list .item-text {
    max-width: 105px;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .field-label {
    flex-direction: row;
    align-items: center;
    gap: 6px;
    margin: 0;
    white-space: nowrap;
  }

  .field-input[type='number'] {
    width: 44px;
    padding-inline: 3px;
    text-align: center;
    font-variant-numeric: tabular-nums;
  }

  &.object-presets .control-btn,
  &.object-name .field-label {
    flex: 1;
  }

  &.obstacle-list .control-btn[aria-pressed='true'],
  &.object-presets .control-btn[aria-pressed='true'] {
    border-color: #aa8659;
    background: #48382a;
    color: #f9d299;
  }

  &.object-height {
    justify-content: space-between;
    color: var(--text-muted);
  }

  &.object-height .field-input[type='number'] {
    width: 64px;
  }

  &.object-extents {
    display: grid;
    gap: 8px;
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }

  &.object-extents .field-label {
    gap: 3px;
  }
}
</style>
