<script setup lang="ts">
import { computed, inject, ref } from 'vue'
import { Box, FileUp, Plus, Trash2 } from 'lucide-vue-next'
import { error, execute, state } from '../editor'
import { unpackStage, placeStage, bindStage, type StageModel } from '../../../shared/stage-model'
import { stageShots, stageStart } from '../../../shared/stage-shots'
import AppSelect from './AppSelect.vue'
import { importStageGlb, maxGlbBytes } from '../../../shared/stage-glb'
import CameraPreview from '../board/CameraPreview.vue'

const add = inject<(id: string, sourceId?: string) => void>('board-create-stage')
const selected = ref<Record<string, string>>({})
const shots = computed(() => (state.value ? stageShots(state.value.project) : []))
const input = ref<HTMLInputElement>()
const working = ref(false)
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
async function upload(event: Event) {
  const field = event.target as HTMLInputElement
  const file = field.files?.[0]
  field.value = ''
  const project = state.value?.project
  if (!project || !file || working.value) return
  message.value = ''
  working.value = true
  try {
    if (file.size > maxGlbBytes) throw new Error('请去除贴图，导出 64 MB 以内的 GLB 灰模')
    const model = importStageGlb(await file.arrayBuffer(), file.name)
    placeStage(model)
    if (project.id !== state.value?.project.id) return
    const match = state.value.project.stageModels?.find((m) => m.id === model.id)
    if (match) {
      message.value = '已导入相同的几何模型 · ' + match.name
      return
    }
    await execute({ type: 'board.scene.add', model }, project.revision)
    if (error.value) message.value = error.value
  } catch (e) {
    message.value = e instanceof Error ? e.message : '导入失败'
  } finally {
    working.value = false
  }
}
async function remove(model: StageModel) {
  message.value = ''
  await execute({ type: 'board.scene.remove', modelId: model.id }, state.value?.project.revision)
  if (error.value) message.value = error.value
}
</script>

<template>
  <section
    class="stage-library"
    @contextmenu.prevent.stop
  >
    <input
      ref="input"
      hidden
      type="file"
      accept=".glb"
      aria-label="选择 GLB 文件"
      @change="upload"
    />
    <div class="tools">
      <strong
        >场景模型 <small>{{ models.length }}</small></strong
      >
      <button
        :disabled="working || state?.busy"
        @click="input?.click()"
      >
        <FileUp :size="14" />导入 GLB
      </button>
    </div>
    <p
      v-if="message"
      role="status"
    >
      {{ message }}
    </p>
    <div
      v-if="!models.length"
      class="empty"
    >
      <Box
        :size="30"
        :stroke-width="1.4"
      />
      <strong>导入建筑或街景灰模</strong>
      <span>从 Blender 导出静态 GLB，保留原点和米制比例。模型可在各画布的站位图里复用。</span>
    </div>
    <article
      v-for="{ model, scene, count, choices, source } in models"
      :key="model.id"
    >
      <div class="preview">
        <CameraPreview
          :scene="scene"
          hide-labels
        />
      </div>
      <div class="line">
        <div>
          <strong :title="model.name">{{ model.name }}</strong
          ><small>{{ count.toLocaleString() }} 个三角面</small>
        </div>
        <button
          class="icon-button"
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
        class="reuse"
      >
        <small>复用机位</small>
        <AppSelect
          aria-label="复用机位"
          :options="choices"
          :model-value="source?.value ?? ''"
          @update:model-value="selected[model.id] = $event"
        />
      </div>
      <button
        class="use"
        :disabled="!add || state?.busy"
        @click="add?.(model.id, source?.value)"
      >
        <Plus :size="15" />{{ source ? '复制站位和机位到当前画布' : '添加站位图和镜头' }}
      </button>
    </article>
  </section>
</template>
<style scoped lang="less">
.stage-library {
  padding: 10px 12px 20px;
  overflow: auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
  flex: 1;
}

.tools,
.line,
button {
  display: flex;
  align-items: center;
  gap: 6px;
}

.tools,
.line {
  justify-content: space-between;
}

.tools {
  border-top: 1px solid var(--line);
  padding-top: 10px;
}

.empty {
  margin: auto;
  max-width: 240px;
  text-align: center;
  display: grid;
  justify-items: center;
  gap: 10px;
}

small,
.empty span,
.empty svg {
  color: var(--text-muted);
}

small,
.empty span,
p {
  font-size: 12px;
  line-height: 1.65;
}

p {
  margin: 0;
  color: var(--accent);
  overflow-wrap: anywhere;
}

article {
  border: 1px solid var(--line);
  border-radius: 10px;
  padding: 9px;
  background: var(--surface-sunken);
  min-width: 0;
}

.preview {
  aspect-ratio: 16 / 9;
  overflow: hidden;
  border-radius: 5px;
}

.line {
  padding: 9px 2px;
}

.line div {
  min-width: 0;
}

strong {
  font-size: 13px;
}

.line strong {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

button {
  justify-content: center;
  font-size: 12px;
}

.reuse {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: center;
  gap: 8px;
  margin-bottom: 10px;
}

.use {
  width: 100%;
}
</style>
