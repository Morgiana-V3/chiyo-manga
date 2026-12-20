<template>
  <section
    class="view--stage-library stage-library content-section"
    @contextmenu.prevent.stop
  >
    <input
      ref="input"
      class="field-input"
      hidden
      type="file"
      accept=".glb"
      aria-label="选择 GLB 文件"
      @change="upload"
    />
    <div class="tools content-wrap">
      <strong class="emphasis-text"
        >场景模型 <small class="tip-text">{{ models.length }}</small></strong
      >
      <button
        class="control-btn"
        :disabled="isWorking || state?.busy"
        @click="input?.click()"
      >
        <FileUp :size="14" />导入 GLB
      </button>
    </div>
    <p
      v-if="message"
      class="desc-text"
      role="status"
    >
      {{ message }}
    </p>
    <div
      v-if="!models.length"
      class="empty content-wrap"
    >
      <Box
        :size="30"
        :stroke-width="1.4"
      />
      <strong class="emphasis-text">导入建筑或街景灰模</strong>
      <span class="item-text"
        >从 Blender 导出静态 GLB，保留原点和米制比例。模型可在各画布的站位图里复用。</span
      >
    </div>
    <article
      v-for="{ model, scene, count, choices, source } in models"
      :key="model.id"
      class="content-item"
    >
      <div class="preview content-wrap">
        <CameraPreview
          :scene="scene"
          hide-labels
        />
      </div>
      <div class="line content-wrap">
        <div class="content-wrap">
          <strong
            class="emphasis-text"
            :title="model.name"
            >{{ model.name }}</strong
          ><small class="tip-text">{{ count.toLocaleString() }} 个三角面</small>
        </div>
        <button
          class="icon-button control-btn"
          :disabled="state?.busy"
          :aria-label="'移除场景 ' + model.name"
          title="移除未使用的场景，可撤销"
          @click="remove(model)"
        >
          <Trash2 :size="14" />
        </button>
      </div>
      <div
        v-if="choices.length > 1"
        class="reuse content-wrap"
      >
        <small class="tip-text">复用机位</small>
        <Dropdown
          aria-label="复用机位"
          :options="choices"
          :model-value="source?.value ?? ''"
          @update:model-value="selected[model.id] = $event"
        />
      </div>
      <button
        class="use control-btn"
        :disabled="!add || state?.busy"
        @click="add?.(model.id, source?.value)"
      >
        <Plus :size="15" />{{ source ? '复制站位和机位到当前画布' : '添加站位图和镜头' }}
      </button>
    </article>
  </section>
</template>

<script lang="ts" setup>
/** 展示三维场景可用的模型和预设，供作者放入当前镜头。 */
import { computed, inject, ref } from 'vue'
import { Box, FileUp, Plus, Trash2 } from 'lucide-vue-next'

import { UserIssue, outcome } from '@/shared/outcome'
import { state, commandService } from '@/renderer/src/service/editor'
import { unpackStage, placeStage, bindStage, type StageModel } from '@/shared/stage/stage-model'
import { stageShots, stageStart } from '@/shared/stage/stage-shots'
import { importStageGlb, maxGlbBytes } from '@/shared/stage/stage-glb'
import Dropdown from '@/renderer/src/component/Dropdown.vue'

import CameraPreview from './CameraPreview.vue'

const add = inject<(id: string, sourceId?: string) => void>('board-create-stage')
const selected = ref<Record<string, string>>({})
const shots = computed(() => (state.value ? stageShots(state.value.project) : []))
const input = ref<HTMLInputElement>()
const isWorking = ref(false)
const message = ref('')
const models = computed(() =>
  (state.value?.project.stageModels ?? []).map((model) => {
    const available = shots.value.filter((s) => s.scene.stage?.modelId === model.id)
    const source = available.find((s) => s.value === selected.value[model.id])
    const choices = [
      { label: '新建机位', value: '' },
      ...available.map((s) => ({ value: s.value, label: s.label })),
    ]
    const { layout, lens } = stageStart(model, source?.scene)
    const scene = bindStage(
      { ...layout, lens: source ? lens : { ...lens, backgroundOnly: true } },
      { stageModels: [model] },
    )
    return { model, scene, choices, source, count: unpackStage(model).indices.length / 3 }
  }),
)
const upload = async (event: Event) => {
  const field = event.target as HTMLInputElement
  const file = field.files?.[0]
  field.value = ''
  const project = state.value?.project
  if (!project || !file || isWorking.value) return
  message.value = ''
  isWorking.value = true
  try {
    if (file.size > maxGlbBytes) {
      throw new UserIssue('请去除贴图，导出 64 MB 以内的 GLB 灰模')
    }
    const model = importStageGlb(await file.arrayBuffer(), file.name)
    placeStage(model)
    if (project.id !== state.value?.project.id) return
    const match = state.value.project.stageModels?.find((m) => m.id === model.id)
    if (match) {
      message.value = '已导入相同的几何模型 · ' + match.name
      return
    }
    const operationResult = await commandService.execute(
      { type: 'board.scene.add', model },
      project.revision,
    )
    if (!operationResult.success) {
      message.value = operationResult.message
    }
  } catch (e) {
    message.value = outcome.fromIssue(e, '导入失败').message
  } finally {
    isWorking.value = false
  }
}
const remove = async (model: StageModel) => {
  message.value = ''
  const operationResult = await commandService.execute(
    { type: 'board.scene.remove', modelId: model.id },
    state.value?.project.revision,
  )
  if (!operationResult.success) {
    message.value = operationResult.message
  }
}
</script>

<style lang="less" scoped>
:where(.view--stage-library) {
  &.stage-library {
    display: flex;
    flex-direction: column;
    gap: 12px;
    flex: 1;
    min-height: 0;
    padding: 10px 12px 20px;
    overflow: auto;
  }

  .tools,
  .line,
  .control-btn {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .tools,
  .line {
    justify-content: space-between;
  }

  .tools {
    padding-top: 10px;
    border-top: 1px solid var(--line);
  }

  .empty {
    display: grid;
    gap: 10px;
    justify-items: center;
    max-width: 240px;
    margin: auto;
    text-align: center;
  }

  .tip-text,
  .empty .item-text,
  .empty :where(.vector-img, .lucide) {
    color: var(--text-muted);
  }

  .tip-text,
  .empty .item-text,
  .desc-text {
    font-size: 12px;
    line-height: 1.65;
  }

  .desc-text {
    margin: 0;
    color: var(--accent);
    overflow-wrap: anywhere;
  }

  .content-item {
    min-width: 0;
    padding: 9px;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: var(--surface-sunken);
  }

  .preview {
    aspect-ratio: 16 / 9;
    overflow: hidden;
    border-radius: 5px;
  }

  .line {
    padding: 9px 2px;
  }

  .line .content-wrap {
    min-width: 0;
  }

  .emphasis-text {
    font-size: 13px;
  }

  .line .emphasis-text {
    display: block;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .control-btn {
    justify-content: center;
    font-size: 12px;
  }

  .reuse {
    display: grid;
    align-items: center;
    gap: 8px;
    grid-template-columns: auto minmax(0, 1fr);
    margin-bottom: 10px;
  }

  .use {
    width: 100%;
  }
}
</style>
