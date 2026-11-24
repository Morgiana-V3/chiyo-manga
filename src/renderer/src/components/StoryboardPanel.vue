<script setup lang="ts">
import { computed, ref } from 'vue'
import ContinuityDesk from './ContinuityDesk.vue'
const continuityOpen = ref(false)
import PageProof from './PageProof.vue'
import LetteringDesk from './LetteringDesk.vue'
const letteringOpen = ref(false)
import StoryImport from './StoryImport.vue'
import { artworkLayers, isLayerLocked } from '../../../shared/layers'
import { execute, page, state } from '../editor'

const proofOpen = ref(false)
const importOpen = ref(false)
const panels = computed(() =>
  artworkLayers(page.value?.layers ?? [], 'final')
    .filter((layer) => layer.kind === 'panel')
    .sort((first, second) => (first.readingOrder ?? Infinity) - (second.readingOrder ?? Infinity)),
)

function updatePanel(id: string, event: Event, field: 'prompt' | 'readingOrder') {
  const input = event.target as HTMLInputElement
  if (!input.reportValidity()) return
  const patch =
    field === 'prompt'
      ? { prompt: input.value }
      : { readingOrder: input.value ? Number(input.value) : null }
  void execute({ type: 'layer.update', id, patch })
}

function updateStory(event: Event) {
  void execute({
    type: 'page.update',
    patch: { story: (event.target as HTMLTextAreaElement).value },
  })
}
</script>
<template>
  <section
    v-if="page"
    class="inspector storyboard"
  >
    <h2>分镜台本</h2>
    <button
      :disabled="state?.busy"
      @click="importOpen = true"
    >
      从原文建立分镜页
    </button>
    <StoryImport
      v-if="importOpen"
      @close="importOpen = false"
    />
    <button @click="continuityOpen = true">跨格接戏对照</button>
    <ContinuityDesk
      v-if="continuityOpen"
      @close="continuityOpen = false"
    />
    <button @click="letteringOpen = true">整册台词校对</button>
    <LetteringDesk
      v-if="letteringOpen"
      @close="letteringOpen = false"
    />
    <button @click="proofOpen = true">核对最终成页与设计稿</button>
    <PageProof
      v-if="proofOpen"
      @close="proofOpen = false"
    />
    <label
      >本页剧本<textarea
        :key="page.id"
        :value="page.story"
        rows="5"
        maxlength="10000"
        :disabled="state?.busy"
        placeholder="粘贴原文或写下这一页发生的事"
        @change="updateStory"
      />
    </label>
    <p
      v-if="!panels.length"
      class="muted"
    >
      在画布上绘制漫画格，或添加四格版式，即可逐格编写台本。
    </p>
    <article
      v-for="panel in panels"
      :key="panel.id"
    >
      <button
        :disabled="state?.busy"
        @click="execute({ type: 'selection.set', id: panel.id })"
      >
        {{ panel.name }}
      </button>
      <fieldset :disabled="state?.busy || isLayerLocked(page.layers, panel)">
        <label
          >阅读顺序<input
            type="number"
            min="1"
            max="500"
            step="1"
            placeholder="未指定"
            :value="panel.readingOrder"
            @change="updatePanel(panel.id, $event, 'readingOrder')"
        /></label>
        <label
          >画面描述<textarea
            :value="panel.prompt"
            maxlength="10000"
            rows="3"
            placeholder="动作、景别与视线方向"
            @change="updatePanel(panel.id, $event, 'prompt')"
          />
        </label>
      </fieldset>
    </article>
  </section>
</template>
<style scoped lang="less">
.storyboard article {
  padding: 12px 0;
  border-top: 1px solid var(--line, #45454d);
}

.storyboard article > button {
  margin-bottom: 8px;
}
</style>
