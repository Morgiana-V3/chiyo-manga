<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  ArrowDownToLine,
  BookmarkPlus,
  Check,
  CircleStop,
  Plus,
  Settings2,
  Sparkles,
} from 'lucide-vue-next'
import { allBoardItems, naiV5RecipeSchema, type NaiV5Card } from '../../../shared/board'
import { aiSettingsOpen, assetUrl, execute, run, state } from '../editor'
import NaiV5ConfigModal from './NaiV5ConfigModal.vue'

const emit = defineEmits<{
  insert: [assetId: string]
  assetPointer: [event: PointerEvent, assetId: string]
}>()

const configuringId = ref<string>()
const creating = ref(false)
const requestedJobs = ref(new Set<string>())
const project = computed(() => state.value?.project)

const cards = computed(() =>
  (project.value ? allBoardItems(project.value) : [])
    .filter((item): item is NaiV5Card => item.kind === 'nai-v5')
    .reverse(),
)
const assetsById = computed(() => new Map(project.value?.assets.map((asset) => [asset.id, asset])))
const configuringCard = computed(() => cards.value.find((card) => card.id === configuringId.value))
const activeCount = computed(() => cards.value.filter(isActive).length)

watch(
  () => project.value?.id,
  () => {
    configuringId.value = undefined
  },
)

function isActive(card: NaiV5Card): boolean {
  return card.status === 'queued' || card.status === 'running'
}

function statusLabel(card: NaiV5Card): string {
  if (card.status === 'idle') {
    return card.runAssetIds.length ? '已生成' : '未提交'
  }
  return { queued: '排队中', running: '生成中', failed: '失败' }[card.status]
}

async function newJob(): Promise<void> {
  if (creating.value || !project.value) {
    return
  }
  creating.value = true
  const id = crypto.randomUUID()
  try {
    await execute({
      type: 'board.item.add',
      item: {
        id,
        kind: 'nai-v5',
        title: 'NovelAI V5 生图',
        x: 0,
        y: 0,
        width: 360,
        height: 500,
        z: 0,
        recipe: naiV5RecipeSchema.parse({}),
        runAssetIds: [],
        status: 'idle',
      },
    })
    if (cards.value.some((card) => card.id === id)) {
      configuringId.value = id
    }
  } finally {
    creating.value = false
  }
}

async function changeJobStatus(card: NaiV5Card): Promise<void> {
  if (requestedJobs.value.has(card.id)) {
    return
  }
  requestedJobs.value.add(card.id)
  try {
    if (isActive(card)) {
      await run(async () => {
        state.value = await window.chiyo.boardCancelNaiV5(card.id)
      })
      return
    }
    await run(async () => {
      const settings = await window.chiyo.aiSettingsGet()
      if (!settings.hasNaiToken) {
        aiSettingsOpen.value = true
        return
      }
      state.value = await window.chiyo.boardRunNaiV5(card.id)
    })
  } finally {
    requestedJobs.value.delete(card.id)
  }
}

function isCollected(assetId: string): boolean {
  return assetsById.value.get(assetId)?.libraryRole === 'reference'
}

function collectResult(assetId: string): void {
  if (assetsById.value.has(assetId) && !isCollected(assetId)) {
    void execute({ type: 'asset.update', id: assetId, patch: { libraryRole: 'reference' } })
  }
}
</script>

<template>
  <aside
    class="generation-drawer"
    aria-label="AI 生图"
  >
    <div class="generation-toolbar">
      <button
        type="button"
        class="primary"
        :disabled="creating || !project || state?.busy"
        @click="newJob"
      >
        <Plus :size="14" />新建生图
      </button>
      <span
        v-if="activeCount"
        class="generation-active"
        role="status"
      >
        {{ activeCount }} 项进行中
      </span>
      <button
        type="button"
        class="icon-button"
        aria-label="AI 生图设置"
        title="AI 设置"
        @click="aiSettingsOpen = true"
      >
        <Settings2 :size="16" />
      </button>
    </div>

    <div
      v-if="!cards.length"
      class="generation-empty"
    >
      <Sparkles
        :size="24"
        aria-hidden="true"
      />
      <p>暂无生图任务</p>
    </div>
    <ul
      v-else
      class="generation-jobs"
    >
      <li
        v-for="card in cards"
        :key="card.id"
        class="generation-job"
      >
        <div class="generation-job-heading">
          <div class="generation-job-name">
            <h3 :title="card.title">{{ card.title || 'NovelAI V5 生图' }}</h3>
            <span
              class="generation-job-status"
              :class="{ active: isActive(card), failed: card.status === 'failed' }"
            >
              {{ statusLabel(card) }}
            </span>
          </div>
          <button
            type="button"
            class="icon-button"
            :disabled="isActive(card) || state?.busy"
            aria-label="配置生图任务"
            title="设置提示词与参考图"
            @click="configuringId = card.id"
          >
            <Settings2 :size="15" />
          </button>
          <button
            type="button"
            :disabled="requestedJobs.has(card.id) || state?.busy"
            @click="changeJobStatus(card)"
          >
            <CircleStop
              v-if="isActive(card)"
              :size="13"
            />
            {{ isActive(card) ? '停止' : '生成' }}
          </button>
        </div>
        <p
          v-if="card.errorMessage"
          class="generation-error"
          role="alert"
        >
          {{ card.errorMessage }}
        </p>
        <p
          v-else-if="card.recipe.prompt.trim()"
          class="generation-prompt"
          :title="card.recipe.prompt"
        >
          {{ card.recipe.prompt }}
        </p>
        <div
          v-if="card.runAssetIds.length"
          class="generation-results"
        >
          <div
            v-for="assetId in card.runAssetIds.slice().reverse()"
            :key="assetId"
            class="generation-result"
          >
            <button
              type="button"
              class="generation-result-insert"
              :disabled="state?.busy"
              :title="assetsById.get(assetId)?.name"
              @click="emit('insert', assetId)"
              @pointerdown="emit('assetPointer', $event, assetId)"
            >
              <img
                :src="assetUrl(assetId)"
                :alt="assetsById.get(assetId)?.name || 'NovelAI 生成结果'"
                draggable="false"
                loading="lazy"
              />
              <span><ArrowDownToLine :size="12" />放入画布</span>
            </button>
            <button
              type="button"
              class="generation-result-collect"
              :disabled="isCollected(assetId) || state?.busy"
              @click="collectResult(assetId)"
            >
              <component
                :is="isCollected(assetId) ? Check : BookmarkPlus"
                :size="12"
              />
              {{ isCollected(assetId) ? '已收录' : '收录为素材' }}
            </button>
          </div>
        </div>
      </li>
    </ul>

    <NaiV5ConfigModal
      v-if="configuringCard"
      :key="configuringCard.id"
      :card="configuringCard"
      @close="configuringId = undefined"
    />
  </aside>
</template>

<style scoped lang="less">
.generation-drawer {
  display: flex;
  flex-direction: column;
  width: 100%;
  min-width: 0;
  min-height: 0;
  flex: 1;
  background: var(--surface);
}

.generation-toolbar,
.generation-job-heading {
  display: flex;
  align-items: center;
  gap: 8px;
}

.generation-toolbar {
  flex-shrink: 0;
  padding: 10px 12px;
  border-bottom: 1px solid var(--line);
}

.generation-toolbar .icon-button {
  margin-inline-start: auto;
}

.generation-active {
  color: var(--accent);
  white-space: nowrap;
}

.generation-empty {
  display: grid;
  justify-items: center;
  gap: 10px;
  padding: 30px 12px;
  color: var(--text-muted);
}

.generation-jobs {
  min-height: 0;
  padding: 0;
  margin: 0;
  overflow: auto;
  list-style: none;
}

.generation-job {
  padding: 12px;
  border-bottom: 1px solid var(--line);
}

.generation-job-name {
  display: grid;
  flex: 1;
  gap: 3px;
  min-width: 0;
}

.generation-job-name h3 {
  overflow: hidden;
  font-size: 13px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.generation-job-status,
.generation-prompt {
  color: var(--text-muted);
}

.generation-job-status.active {
  color: var(--accent);
}

.generation-job-status.failed,
.generation-error {
  color: #f1a3ad;
}

.generation-prompt,
.generation-error {
  margin-top: 7px;
  overflow-wrap: anywhere;
}

.generation-prompt {
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.generation-results {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(82px, 1fr));
  gap: 6px;
  margin-top: 10px;
}

.generation-result {
  display: grid;
  gap: 3px;
  min-width: 0;
}

.generation-result-insert {
  display: flex;
  flex-direction: column;
  gap: 0;
  min-width: 0;
  padding: 0;
  overflow: hidden;
  touch-action: pan-y;
  user-select: none;
  -webkit-user-drag: none;
}

.generation-result-insert img {
  width: 100%;
  aspect-ratio: 1;
  object-fit: contain;
  background: var(--surface);
}

.generation-result-insert span {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 5px 2px;
  white-space: nowrap;
}

.generation-result-collect {
  gap: 3px;
  min-width: 0;
  min-height: 25px;
  padding: 3px 2px;
  color: var(--text-muted);
  white-space: nowrap;
  background: transparent;
  border-color: transparent;
}
</style>
