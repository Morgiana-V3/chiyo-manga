<script setup lang="ts">
import { computed } from 'vue'
import { FolderOpen, ImagePlus, PanelsTopLeft, ScrollText, Shuffle } from 'lucide-vue-next'
import {
  isAdoptedPage,
  isBlankPage,
  maxPageVersions,
  maxBookPages,
  adoptedPages,
} from '../../../shared/model'
import { file, state } from '../editor'
import { locateComposition, openStoryBatch, pagePlacement } from '../session'
import type { Frame } from '../board/starter-art'
import StarterArt from './StarterArt.vue'

defineProps<{ strip: Frame[] }>()
const emit = defineEmits<{ create: []; import: []; shuffle: [] }>()
const pages = computed(() => state.value?.project.pages ?? [])
const firstSheet = computed(() => {
  const [sheet] = pages.value
  if (pages.value.length === 1 && isBlankPage(sheet) && !pagePlacement(sheet.id)) {
    return sheet
  }
  return undefined
})
const atLimit = computed(() => pages.value.length >= maxPageVersions)
const atBookLimit = computed(
  () => state.value && adoptedPages(state.value.project).length >= maxBookPages,
)
function startPage() {
  if (firstSheet.value) {
    void locateComposition(firstSheet.value.id)
  } else {
    emit('create')
  }
}
</script>

<template>
  <div class="canvas-start">
    <div
      class="start-strip"
      aria-hidden="true"
    >
      <div
        v-for="(frame, index) in strip"
        :key="frame.id + ':' + index"
        class="ink-frame"
      >
        <StarterArt :frame="frame" />
      </div>
      <svg
        class="marks"
        viewBox="0 0 480 140"
        fill="none"
      >
        <path
          d="M-9 0h-9m18-9v-9M489 0h9m-18-9v-9M-9 140h-9m18 9v9m489-18h9m-18 9v9"
          stroke="currentColor"
        />
        <path
          d="M399 95q0 17-12 18 12 1 12 19 1-18 13-19-12-1-13-18Zm-15-9q0 8-6 9 6 0 6 9 0-9 6-9-6-1-6-9Z"
          fill="#fff"
        />
      </svg>
    </div>
    <div
      class="start-actions"
      role="group"
      aria-label="画布起点"
    >
      <button
        class="primary"
        :disabled="state?.busy || (atLimit && !firstSheet)"
        @click="startPage"
      >
        <PanelsTopLeft :size="17" />{{ firstSheet ? '开始构图' : '新建页面草稿' }}
      </button>
      <button
        :disabled="state?.busy || atLimit || atBookLimit || !pages.some(isAdoptedPage)"
        @click="openStoryBatch"
      >
        <ScrollText :size="17" />剧本分镜
      </button>
      <button
        :disabled="state?.busy"
        @click="emit('import')"
      >
        <ImagePlus :size="17" />导入图片
      </button>
    </div>
    <div class="start-more">
      <span>可直接拖入图片</span>
      <button
        class="ghost"
        data-shortcut="Ctrl+O"
        data-tooltip="打开其他工程"
        :disabled="state?.busy"
        @click="file('open')"
      >
        <FolderOpen :size="15" />打开工程
      </button>
      <button
        class="ghost shuffle-strip"
        type="button"
        aria-label="更换画布插图"
        data-tooltip="更换画布插图"
        @click="emit('shuffle')"
      >
        <Shuffle :size="14" />
      </button>
    </div>
  </div>
</template>

<style scoped lang="less">
.canvas-start {
  position: absolute;
  // Reserve the same safe area with chat open or closed. Keep the
  // illustration near the center on wide screens, clear of the drawer on small ones.
  --strip-width: 484px;
  --start-rail: 70px;
  --start-inset: clamp(
    calc(var(--agent-width) / 2),
    calc(2 * (var(--agent-width) + 100px) + var(--strip-width) + var(--start-rail) - 100%),
    calc(var(--agent-width) + 24px)
  );

  inset: 24px var(--start-inset) 54px var(--start-rail);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  container-type: inline-size;
  pointer-events: none;
  user-select: none;
}

.start-strip {
  position: relative;
  width: min(76%, var(--strip-width));
  aspect-ratio: 24 / 7;
  margin-bottom: 38px;
  color: #88818e;
}

.start-strip .marks {
  position: absolute;
  inset: 0;
  width: 100%;
  overflow: visible;
}

.ink-frame {
  position: absolute;
  inset-block: 0;
  overflow: hidden;
  background: #ffe9e9;
  animation: print-frame 360ms var(--ease-out) backwards;
}

.ink-frame .starter-art {
  mix-blend-mode: multiply;
}

.ink-frame:first-child {
  left: 0;
  width: 44%;
  clip-path: polygon(0 0, 100% 0, 82% 100%, 0 100%);
}

.ink-frame:nth-child(2) {
  left: 37.4%;
  width: 34%;
  background: #fffaf6;
  clip-path: polygon(23% 0, 100% 0, 77% 100%, 0 100%);
  animation-delay: 55ms;
}

.ink-frame:nth-child(3) {
  right: 0;
  width: 35.2%;
  background: var(--accent);
  clip-path: polygon(22% 0, 100% 0, 100% 100%, 0 100%);
  animation-delay: 110ms;
}

.ink-frame:nth-child(3)::after {
  content: '';
  position: absolute;
  inset: 0;
  background: radial-gradient(#351d3550 0.7px, transparent 1px) 0 0 / 4px 4px;
  mask-image: linear-gradient(50deg, #000, transparent 85%);
}

@keyframes print-frame {
  from {
    opacity: 0;
    transform: translateY(8px);
  }
}

.start-actions {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 12px;
  max-width: 100%;
}

.start-actions button {
  min-height: 40px;
  padding: 0 21px;
  gap: 9px;
  font-size: 14px;
  font-weight: 500;
  border-radius: 9px;
  transition:
    var(--button-transition),
    transform var(--motion-fast) var(--ease-out);
}

.canvas-start button {
  pointer-events: auto;
}

.start-actions button:where(:enabled):hover {
  transform: translateY(-2px);
}

.start-actions button:where(:enabled):active {
  transform: translateY(0);
}

.start-more {
  display: flex;
  align-items: center;
  margin-top: 13px;
  gap: 6px;
  color: var(--text-muted);
}

.start-more span {
  padding-right: 16px;
  line-height: 1;
  border-right: 1px solid var(--line-strong);
}

.start-more .shuffle-strip {
  width: 28px;
  padding: 0;
}

.start-more button:hover {
  color: var(--text);
}

@container (width < 460px) {
  .start-actions {
    gap: 6px;
  }

  .start-actions button {
    padding: 0 10px;
    font-size: 12px;
    gap: 5px;
  }
}

@container (width < 326px) {
  .start-actions {
    grid-template-columns: 1fr;
    width: 74%;
  }
}
</style>
