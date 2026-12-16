<script setup lang="ts">
import { ref, watch } from 'vue'
import { Trash2 } from 'lucide-vue-next'
import {
  moveObstacle,
  resizeObstacle,
  obstacleLetter,
  obstacleTypes,
  type BlockingObstacle,
} from '../../../shared/scene-obstacles'

const props = defineProps<{ item: BlockingObstacle; items: BlockingObstacle[] }>()
const emit = defineEmits<{
  choose: [id: number]
  edit: [item: BlockingObstacle, record?: boolean]
  remove: []
}>()
const roster = ref<HTMLElement>()
let typing = false
watch(
  () => props.item.id,
  () => {
    typing = false
    roster.value
      ?.querySelector('[aria-pressed="true"]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  },
  { immediate: true, flush: 'post' },
)

function rename(event: Event) {
  emit('edit', { ...props.item, name: (event.target as HTMLInputElement).value }, !typing)
  typing = true
}
function preset(kind: BlockingObstacle['kind']) {
  const { item } = props
  const type = obstacleTypes[kind]
  const name = item.name === obstacleTypes[item.kind].name ? type.name : item.name
  emit('edit', { ...item, name, kind, heightCm: type.heightCm })
}
const axes = { x: 'X', y: 'Y', width: '宽', height: '深' } as const
function measure(key: keyof typeof axes | 'heightCm', event: Event) {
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

<template>
  <div
    ref="roster"
    class="obstacle-list"
    role="group"
    aria-label="选择阻挡物"
  >
    <button
      v-for="entry in items"
      :key="entry.id"
      :title="entry.name"
      :aria-pressed="item.id === entry.id"
      @click="emit('choose', entry.id)"
    >
      <b>{{ obstacleLetter(entry.id) }}</b>
      <span>{{ entry.name || '未命名' }}</span>
    </button>
  </div>
  <div class="object-name">
    <label
      >名称<input
        :key="item.id"
        aria-label="阻挡物名称"
        maxlength="40"
        :value="item.name"
        @input="rename"
        @blur="typing = false"
    /></label>
    <button
      class="icon-button"
      aria-label="删除阻挡物"
      title="删除阻挡物"
      @click="emit('remove')"
    >
      <Trash2 :size="15" />
    </button>
  </div>
  <div
    class="object-presets"
    role="group"
    aria-label="阻挡物类型"
  >
    <button
      v-for="(type, kind) in obstacleTypes"
      :key="kind"
      :title="type.name + ' · ' + type.heightCm + ' 厘米'"
      :aria-pressed="item.kind === kind"
      @click="preset(kind)"
    >
      {{ type.name }}
    </button>
  </div>
  <div class="object-height">
    <label
      >高度<input
        type="number"
        aria-label="阻挡物高度"
        min="1"
        max="400"
        :value="item.heightCm"
        @change="measure('heightCm', $event)"
      />
      cm</label
    >
    <span>按不透明方块估算遮挡</span>
  </div>
  <div class="object-extents">
    <label
      v-for="(label, key) in axes"
      :key="key"
      >{{ label }}
      <input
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

<style scoped lang="less">
.obstacle-list,
.object-height,
.object-name,
.object-presets {
  display: flex;
  align-items: center;
  gap: 6px;
}

.obstacle-list {
  flex: none;
  flex-wrap: wrap;
  max-height: 74px;
  overflow: auto;
}

.obstacle-list button {
  min-width: 0;
  padding: 4px 9px 4px 5px;
}

.obstacle-list b {
  flex: none;
  width: 18px;
  border-radius: 4px;
  background: #e3b171;
  color: #382c20;
  line-height: 18px;
}

.obstacle-list span {
  max-width: 105px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

label {
  flex-direction: row;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
  margin: 0;
}

input[type='number'] {
  width: 44px;
  text-align: center;
  padding-inline: 3px;
  font-variant-numeric: tabular-nums;
}

.object-presets button,
.object-name label {
  flex: 1;
}

.obstacle-list button[aria-pressed='true'],
.object-presets button[aria-pressed='true'] {
  background: #48382a;
  color: #f9d299;
  border-color: #aa8659;
}

.object-height {
  justify-content: space-between;
  color: var(--text-muted);
}

.object-height input[type='number'] {
  width: 64px;
}

.object-extents {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
}

.object-extents label {
  gap: 3px;
}
</style>
