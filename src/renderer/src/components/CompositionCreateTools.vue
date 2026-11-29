<script setup lang="ts">
import { creationOptions } from '../board/composition-create'
import { ref } from 'vue'
import { LayoutTemplate, AudioLines, Scan } from 'lucide-vue-next'
import { templateIds, templateNames, buildTemplatePanels } from '../../../shared/panel-templates'
import { execute, page, state } from '../editor'
import { composition } from '../board/composition-context'
import { openMenu } from '../context-menu'
import BoardPopover from '../board/BoardPopover.vue'
const popup = ref<{ x: number; y: number }>()
const templates = templateIds.map((id) => ({
  id,
  label: templateNames[id],
  frames: buildTemplatePanels({ width: 120, height: 160, margin: 5 }, id, { gap: 4 }),
}))
function applyTemplate(id: (typeof templateIds)[number]) {
  if (page.value)
    void execute({
      type: 'panel.apply-template',
      pageId: page.value.id,
      templateId: id,
      gap: composition.splitGap,
    })
  popup.value = undefined
}
function choose(event: MouseEvent) {
  const r = (event.currentTarget as HTMLElement).getBoundingClientRect()
  popup.value = { x: r.left, y: r.bottom }
}
function menu(e: MouseEvent, kind: 'sound' | 'effect') {
  openMenu(e, creationOptions(kind))
}
</script>
<template>
  <button
    aria-label="分镜模板"
    title="分镜模板"
    :disabled="state?.busy"
    @click="choose"
  >
    <LayoutTemplate :size="16" />
  </button>
  <button
    aria-label="拟声字"
    title="拟声字"
    :disabled="state?.busy"
    @click="menu($event, 'sound')"
  >
    <AudioLines :size="16" />
  </button>
  <button
    aria-label="效果层"
    title="效果层"
    :disabled="state?.busy"
    @click="menu($event, 'effect')"
  >
    <Scan :size="16" />
  </button>
  <BoardPopover
    v-if="popup"
    v-bind="popup"
    label="分镜模板"
    @close="popup = undefined"
  >
    <div class="template-grid">
      <button
        v-for="t in templates"
        :key="t.id"
        @click="applyTemplate(t.id)"
      >
        <svg
          viewBox="0 0 120 160"
          aria-hidden="true"
        >
          <g
            v-for="(f, i) in t.frames"
            :key="i"
            :transform="`translate(${f.x} ${f.y})`"
          >
            <polygon
              v-if="f.vertices"
              :points="f.vertices.map(([x, y]) => [x * f.width, y * f.height].join(',')).join(' ')"
            />
            <rect
              v-else
              :width="f.width"
              :height="f.height"
            />
          </g></svg
        ><span>{{ t.label }}</span>
      </button>
    </div>
  </BoardPopover>
</template>
<style scoped lang="less">
.template-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 4px;
}

.template-grid button {
  display: grid;
  justify-items: center;
  gap: 3px;
  padding: 4px 0;
  font-size: 10px;
}

.template-grid svg {
  height: 48px;
  fill: #bebbc1;
  stroke: #242329;
  stroke-width: 2px;
}
</style>
