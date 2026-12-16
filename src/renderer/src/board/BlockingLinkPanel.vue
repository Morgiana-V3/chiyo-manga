<script setup lang="ts">
import { computed, ref } from 'vue'
import { ChevronDown, Link2, Pin, Unlink } from 'lucide-vue-next'
import { resolveBlocking, type NaiV5Recipe } from '../../../shared/board'
import {
  blockingDescription,
  blockingSubjects,
  type BlockingLink,
} from '../../../shared/scene-blocking'
import { state } from '../editor'
import { obstaclePrompt } from '../../../shared/scene-obstacles'
import BlockingMap from './BlockingMap.vue'
import CameraPreview from './CameraPreview.vue'
import { cameraComposition } from '../../../shared/camera-composition'
import { subjectPosition } from './nai-v5'

const props = defineProps<{ recipe?: NaiV5Recipe }>()
const link = defineModel<BlockingLink | null>()
const layout = computed(
  () => state.value && resolveBlocking(state.value.project, link.value ?? undefined),
)
const live = computed(() => link.value && 'sourceCardId' in link.value)
const open = ref(false)
const scene = computed(() => layout.value?.lens && { ...layout.value, lens: layout.value.lens })
const shot = computed(() => scene.value && cameraComposition(scene.value))
const label = computed(() => {
  if (scene.value) return live.value ? '跟随 3D 镜头' : '已固定镜头'
  return live.value ? '跟随站位图' : '已固定站位'
})
const roles = computed(() => {
  if (props.recipe && layout.value) {
    return blockingSubjects(props.recipe, layout.value, shot.value)
  }
  return []
})
function freeze() {
  if (layout.value) {
    link.value = { snapshot: layout.value }
  }
}
</script>

<template>
  <section
    v-if="layout"
    class="blocking-link"
  >
    <div class="link-bar">
      <button
        class="subtle"
        :aria-expanded="open"
        @click="open = !open"
      >
        <component
          :is="live ? Link2 : Pin"
          :size="15"
        />
        {{ label }} · {{ shot?.visible.length ?? layout.actors.length }} 人
        <template v-if="layout.obstacles?.length">
          · {{ layout.obstacles.length }} 个阻挡物</template
        >
        <ChevronDown
          :size="14"
          :style="{ transform: open ? 'rotate(180deg)' : undefined }"
        />
      </button>
      <button
        v-if="live"
        title="保留当前布局并断开连线"
        @click="freeze"
      >
        {{ scene ? '固定当前镜头' : '固定当前站位' }}
      </button>
      <button @click="link = null">
        <Unlink :size="13" />{{ live ? '断开连线' : '移除固定' + (scene ? '镜头' : '站位') }}
      </button>
    </div>
    <div
      v-if="open"
      class="link-summary"
    >
      <CameraPreview
        v-if="scene"
        :scene="scene"
      />
      <BlockingMap
        v-else
        :layout="layout"
      />
      <div class="link-detail">
        <template v-if="recipe">
          <template v-if="shot">
            <p>景别和角度跟随镜头。按编号匹配，画外和完全被挡住的角色不送入 V5。</p>
            <p>{{ shot.instruction }}</p>
          </template>
          <template v-else>
            <p>按编号匹配角色，优先使用配方中的角色描述，缺省时使用站位图的特征或名称。</p>
            <p v-if="layout.obstacles?.length">场景提示 · {{ obstaclePrompt(layout) }}</p>
          </template>
          <div
            v-for="role in roles"
            :key="role.slot"
            class="link-role"
          >
            <strong :title="role.prompt">{{ role.slot }} · {{ role.prompt }}</strong>
            <span>{{ subjectPosition(role.center) }}</span>
            <small>{{ role.action || '沿用手动站位' }}</small>
          </div>
        </template>
        <p
          v-else
          class="link-text"
        >
          {{ blockingDescription(layout) }}
        </p>
      </div>
    </div>
  </section>
</template>

<style scoped lang="less">
.blocking-link {
  padding: 8px 10px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--surface);
}

.link-bar {
  display: flex;
  align-items: center;
  gap: 6px;
}

.link-bar button {
  min-height: 26px;
  padding: 4px 8px;
}

.link-bar button:first-child {
  padding-left: 4px;
  margin-right: auto;
  color: var(--success-text);
}

.link-summary {
  display: grid;
  grid-template-columns: 146px minmax(0, 1fr);
  gap: 12px;
  padding: 8px 0 4px;
}

.link-summary svg,
.link-summary .camera-preview {
  height: 146px;
  border-radius: 6px;
}

.link-detail {
  max-height: 160px;
  padding-right: 4px;
  overflow: auto;
  color: var(--text-muted);
  line-height: 1.6;
  overflow-wrap: anywhere;
  user-select: text;
}

.link-text {
  white-space: pre-wrap;
}

.link-role {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 2px 8px;
  padding-top: 6px;
  margin-top: 6px;
  border-top: 1px solid var(--line);
}

.link-role strong {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text);
}

.link-role small {
  grid-column: 1 / -1;
  font-size: 11px;
}
</style>
