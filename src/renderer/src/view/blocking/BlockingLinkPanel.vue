<template>
  <section
    v-if="layout"
    class="view--blocking-link-panel blocking-link content-section"
  >
    <div class="link-bar">
      <button
        class="subtle control-btn"
        :aria-expanded="isOpen"
        @click="isOpen = !isOpen"
      >
        <component
          :is="live ? Link2 : Pin"
          :size="15"
        />
        {{ label }} ·
        {{
          scene?.lens.backgroundOnly
            ? '空镜'
            : (shot?.visible.length ?? layout.actors.length) + ' 人'
        }}
        <template v-if="layout.obstacles?.length">
          · {{ layout.obstacles.length }} 个阻挡物</template
        >
        <ChevronDown
          :size="14"
          :style="{ transform: isOpen ? 'rotate(180deg)' : undefined }"
        />
      </button>
      <button
        v-if="live"
        class="control-btn"
        title="保留当前布局并断开连线"
        @click="freeze"
      >
        {{ scene ? '固定当前镜头' : '固定当前站位' }}
      </button>
      <button
        class="control-btn"
        @click="link = null"
      >
        <Unlink :size="13" />{{ unlinkCaption }}
      </button>
    </div>
    <div
      v-if="scene?.stage || link?.sceneGuide"
      class="stage-guide"
    >
      <label class="field-label">
        <input
          class="field-input"
          type="checkbox"
          :checked="!!link?.sceneGuide"
          :disabled="!link?.sceneGuide && (!scene?.stage || !!recipe?.img2img)"
          @change="toggleGuide"
        />
        {{ recipe ? '用镜头取景做 V5 底图' : '把灰模取景图加为 GPT 构图参考' }}
      </label>
      <small
        v-if="recipe?.img2img"
        class="tip-text"
        >已有底图，启用灰模前请先移除原底图。</small
      >
      <small
        v-else-if="!scene?.stage"
        class="tip-text"
        >镜头已移除场景，请关闭灰模参考或重新关联。</small
      >
      <template v-else-if="recipe && link?.sceneGuide">
        <div
          v-if="canInk || link.sceneGuide.treatment"
          class="guide-looks"
          role="group"
          aria-label="V5 底图样式"
        >
          <button
            v-for="(text, key) in guideLooks"
            :key="key"
            class="control-btn"
            type="button"
            :aria-pressed="key === (link.sceneGuide.treatment ?? 'clay')"
            :disabled="key !== 'clay' && !canInk"
            @click="selectGuideLook(key)"
          >
            {{ text }}
          </button>
        </div>
        <small
          v-if="link.sceneGuide.treatment && !canInk"
          class="tip-text"
          >线稿、网点仅用于无额外阻挡物的建筑空镜，请切回灰模。</small
        >
        <div class="guide-settings">
          <label class="field-label"
            >重绘强度
            <input
              class="field-input"
              type="range"
              min="0.01"
              max="0.99"
              step="0.01"
              :value="link.sceneGuide.strength"
              @input="guide({ strength: ($event.target as HTMLInputElement).valueAsNumber })"
            />
            {{ link.sceneGuide.strength.toFixed(2) }}
          </label>
          <label class="field-label"
            >噪声
            <input
              class="field-input"
              type="range"
              min="0"
              max="0.99"
              step="0.01"
              :value="link.sceneGuide.noise ?? 0"
              @input="guide({ noise: ($event.target as HTMLInputElement).valueAsNumber })"
            />
            {{ (link.sceneGuide.noise ?? 0).toFixed(2) }}
          </label>
        </div>
      </template>
      <small
        v-if="recipe && link?.sceneGuide"
        class="tip-text"
        >将发送底图并使用图生图，可能消耗 Anlas。</small
      >
      <small
        v-else-if="recipe && scene?.stage && !recipe.img2img"
        class="tip-text"
        >此连线只传镜头文字，灰模不会上传。建筑细节请写入提示词。</small
      >
    </div>
    <div
      v-if="isOpen"
      class="link-summary"
    >
      <CameraPreview
        v-if="scene"
        :scene="scene"
        :ink="recipe && canInk ? link?.sceneGuide?.treatment : undefined"
      />
      <BlockingMap
        v-else
        :layout="layout"
      />
      <div class="link-detail">
        <template v-if="recipe">
          <template v-if="scene?.lens.backgroundOnly">
            <p class="desc-text">建筑空镜，镜头不提供人物位置。</p>
            <p class="desc-text">{{ shot?.instruction }}</p>
          </template>
          <template v-else-if="shot">
            <p class="desc-text">
              景别和角度跟随镜头。按编号匹配，画外和完全被挡住的角色不送入 V5。
            </p>
            <p class="desc-text">{{ shot.instruction }}</p>
          </template>
          <template v-else>
            <p class="desc-text">
              按编号匹配角色，优先使用配方中的角色描述，缺省时使用站位图的特征或名称。
            </p>
            <p
              v-if="layout.obstacles?.length"
              class="desc-text"
            >
              场景提示 · {{ obstaclePrompt(layout) }}
            </p>
          </template>
          <div
            v-for="role in roles"
            :key="role.slot"
            class="link-role"
          >
            <strong
              class="emphasis-text"
              :title="role.prompt"
              >{{ role.slot }} · {{ role.prompt }}</strong
            >
            <span class="item-text">{{ subjectPosition(role.center) }}</span>
            <small class="tip-text">{{ role.action || '沿用手动站位' }}</small>
          </div>
        </template>
        <p
          v-else
          class="link-text desc-text"
        >
          {{ blockingDescription(layout) }}
        </p>
      </div>
    </div>
  </section>
</template>

<script lang="ts" setup>
/** 检查站位图和关联镜头之间的同步关系，展示对应人物与联动选项。 */
import { computed, ref } from 'vue'
import { ChevronDown, Link2, Pin, Unlink } from 'lucide-vue-next'

import { resolveBlocking, type NaiV5Recipe } from '@/shared/board/element'
import {
  blockingDescription,
  blockingSubjects,
  type BlockingLink,
} from '@/shared/blocking/scene-blocking'
import { state } from '@/renderer/src/service/editor'
import { obstaclePrompt } from '@/shared/blocking/scene-obstacles'
import { cameraComposition } from '@/shared/camera/camera-composition'
import { subjectPosition } from '@/renderer/src/service/agent'
import CameraPreview from '@/renderer/src/view/camera/CameraPreview.vue'

import BlockingMap from './BlockingMap.vue'

const props = defineProps<{ recipe?: NaiV5Recipe }>()
const link = defineModel<BlockingLink | null>()
const layout = computed(
  () => state.value && resolveBlocking(state.value.project, link.value ?? undefined),
)
const live = computed(() => link.value && 'sourceCardId' in link.value)
const isOpen = ref(false)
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
const freeze = () => {
  if (layout.value) {
    link.value = { snapshot: layout.value, sceneGuide: link.value?.sceneGuide }
  }
}
type Guide = NonNullable<BlockingLink['sceneGuide']>
const canInk = computed(
  () => scene.value?.stage && scene.value.lens.backgroundOnly && !scene.value.obstacles?.length,
)
const guideLooks = { clay: '灰模', line: '线稿', tone: '网点' } as const
const guide = (patch?: Partial<Guide>) => {
  if (!link.value) return
  link.value = {
    ...link.value,
    sceneGuide: patch ? { strength: 0.7, ...link.value.sceneGuide, ...patch } : undefined,
  }
}

const unlinkCaption = computed(() => {
  if (live.value) return '断开连线'
  return scene.value ? '移除固定镜头' : '移除固定站位'
})

const toggleGuide = (event: Event) =>
  guide((event.target as HTMLInputElement).checked ? { strength: 0.7 } : undefined)

const selectGuideLook = (key: keyof typeof guideLooks) =>
  guide({ treatment: key === 'clay' ? undefined : key })
</script>

<style lang="less" scoped>
:where(.view--blocking-link-panel) {
  &.blocking-link {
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

  .link-bar .control-btn {
    min-height: 26px;
    padding: 4px 8px;
  }

  .link-bar .control-btn:where(:first-child) {
    padding-left: 4px;
    margin-right: auto;
    color: var(--success-text);
  }

  .stage-guide,
  .stage-guide .field-label {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 12px;
  }

  .stage-guide .field-label {
    flex-direction: row;
    margin: 0;
  }

  .stage-guide {
    flex-wrap: wrap;
    justify-content: space-between;
    margin-top: 6px;
  }

  .stage-guide .field-input {
    width: auto;
    margin: 0;
    accent-color: var(--accent);
  }

  .guide-looks {
    display: flex;
    gap: 2px;
  }

  .guide-looks .control-btn {
    min-height: 24px;
    padding: 3px 9px;
    font-size: 12px;
  }

  .guide-looks .control-btn[aria-pressed='true'] {
    background: var(--control-hover);
    color: var(--accent);
  }

  .guide-settings {
    display: grid;
    gap: 6px 16px;
    grid-template-columns: repeat(auto-fit, minmax(min(180px, 100%), 1fr));
    width: 100%;
    font-variant-numeric: tabular-nums;
  }

  .guide-settings .field-input {
    flex: 1;
    min-width: 0;
  }

  .stage-guide .tip-text {
    color: var(--accent);
  }

  .link-summary {
    display: grid;
    gap: 12px;
    grid-template-columns: 146px minmax(0, 1fr);
    padding: 8px 0 4px;
  }

  .link-summary :where(.vector-img, .lucide),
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
    gap: 2px 8px;
    grid-template-columns: minmax(0, 1fr) auto;
    padding-top: 6px;
    margin-top: 6px;
    border-top: 1px solid var(--line);
  }

  .link-role .emphasis-text {
    overflow: hidden;
    color: var(--text);
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .link-role .tip-text {
    grid-column: 1 / -1;
    font-size: 11px;
  }
}
</style>
