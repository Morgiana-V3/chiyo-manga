<script setup lang="ts">
import { useAnimatedDialog } from '../backdrop-close'
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { aiSettingsSchema, type AiSettingsPublic } from '../../../shared/annotations'
import { chatModel, saveChatModel } from '../board/workspace-chat-model'
import ModelField from '../board/ModelField.vue'
import type { AiConnectionResult } from '../../../shared/model'
import { Eye, EyeOff, X } from 'lucide-vue-next'
import { aiSettingsTab, error, run, state, notifyUndo } from '../editor'

const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()
const closeDialog = useAnimatedDialog(dialog, () => emit('close'))
const sections = { ai: '主 Agent', gpt: 'GPT 生图', nai: 'NovelAI V5', storage: '工程与存储' }
type Service = 'ai' | 'gpt' | 'nai'
const defaults = aiSettingsSchema.parse({})
const effort = ref(defaults.reasoningEffort)
const effortLabels = { auto: '自动', none: '关闭', low: '低', medium: '中', high: '高' }
const loaded = ref(false)
const loading = ref(true)
const loadError = ref('')
const saving = ref(false)
const pruning = ref(false)
const cleanupMessage = ref('')
const keys = reactive({ nai: '', ai: '', gpt: '' })
const urls = reactive({ ai: '', gpt: '' })
const models = reactive({ ai: chatModel.value, gpt: defaults.gptImageModel })
const reveal = reactive({ nai: false, ai: false, gpt: false })
const testing = reactive({ nai: false, ai: false, gpt: false })
const results = reactive<Partial<Record<Service, AiConnectionResult>>>({})
const assetCount = computed(() => state.value?.project.assets.length ?? 0)
const envKey = ref(false)
function applyPublic(data: AiSettingsPublic) {
  effort.value = data.reasoningEffort
  models.ai = data.agentModel ?? chatModel.value
  urls.ai = data.baseUrl
  urls.gpt = data.gptImageBaseUrl
  models.gpt = data.gptImageModel
}
async function load(): Promise<void> {
  loading.value = true
  loadError.value = ''
  try {
    const [data, secrets] = await Promise.all([
      window.chiyo.aiSettingsGet(),
      window.chiyo.aiSettingsSecrets(),
    ])
    Object.assign(keys, { ai: secrets.apiKey, nai: secrets.naiToken, gpt: secrets.gptImageApiKey })
    envKey.value = data.hasApiKey && !secrets.apiKey
    applyPublic(data)
    loaded.value = true
  } catch (caught) {
    loaded.value = false
    loadError.value = caught instanceof Error ? caught.message : '读取 AI 配置失败'
  } finally {
    loading.value = false
  }
}

async function save(): Promise<void> {
  if (saving.value || !loaded.value) {
    return
  }
  saving.value = true
  try {
    await run(async () => {
      const saved = await window.chiyo.aiSettingsSave({
        reasoningEffort: effort.value,
        agentModel: models.ai.trim() || chatModel.value,
        baseUrl: urls.ai.trim(),
        apiKey: keys.ai,
        naiToken: keys.nai,
        gptImageBaseUrl: urls.gpt.trim(),
        gptImageApiKey: keys.gpt,
        gptImageModel: models.gpt.trim() || defaults.gptImageModel,
      })
      applyPublic(saved)
      saveChatModel(saved.agentModel ?? models.ai)
      closeDialog()
    })
  } finally {
    saving.value = false
  }
}

async function clearKey(service: Service) {
  const field = { ai: 'apiKey', gpt: 'gptImageApiKey', nai: 'naiToken' }[service]
  saving.value = true
  try {
    await run(async () => {
      const saved = await window.chiyo.aiSettingsSave({ [field]: '' })
      keys[service] = ''
      if (service === 'ai') {
        envKey.value = saved.hasApiKey
      }
    })
  } finally {
    saving.value = false
  }
}

const revisions = { nai: 0, ai: 0, gpt: 0 }
for (const service of ['ai', 'gpt', 'nai'] as const) {
  watch(
    () => [keys[service], service === 'nai' ? '' : urls[service]],
    () => {
      revisions[service]++
      testing[service] = false
      delete results[service]
    },
    { flush: 'sync' },
  )
}
async function fetchModels(service: Service, auto = false) {
  if (
    auto &&
    (service === 'nai' ||
      !keys[service].trim() ||
      !urls[service].trim() ||
      testing[service] ||
      results[service]?.ok)
  ) {
    return
  }
  const revision = ++revisions[service]
  testing[service] = true
  try {
    const input =
      service === 'nai'
        ? { service, naiToken: keys.nai }
        : {
            service: service === 'ai' ? ('openai' as const) : ('gpt-image' as const),
            baseUrl: urls[service],
            apiKey: keys[service],
            model: models[service],
          }
    const result = auto
      ? await window.chiyo.aiSettingsModels(input)
      : await window.chiyo.aiSettingsTest(input)
    if (revisions[service] === revision) {
      results[service] = result
    }
  } catch {
    if (revisions[service] === revision) {
      results[service] = { ok: false, message: '连接未完成，请重试', latencyMs: 0 }
    }
  } finally {
    if (revisions[service] === revision) {
      testing[service] = false
    }
  }
}

async function pruneUnused(): Promise<void> {
  if (pruning.value) {
    return
  }
  pruning.value = true
  try {
    await run(async () => {
      const result = await window.chiyo.pruneUnusedAssets()
      state.value = result.state
      cleanupMessage.value = result.removed
        ? `已安全清理 ${result.removed} 张未被引用的旧工作废稿`
        : '当前工程没有可清理的未引用工作废稿'
      if (result.removed) {
        notifyUndo(cleanupMessage.value)
      }
    })
  } finally {
    pruning.value = false
  }
}

onMounted(async () => {
  dialog.value?.showModal()
  await load()
})
</script>

<template>
  <dialog
    ref="dialog"
    class="settings-dialog"
    aria-label="设置"
    spellcheck="false"
    @cancel.prevent="closeDialog()"
    @keydown.stop
  >
    <header class="settings-header">
      <h2>设置</h2>
      <button
        class="icon-button"
        aria-label="关闭设置"
        @click="closeDialog()"
      >
        <X :size="16" />
      </button>
    </header>
    <div class="settings-layout">
      <nav aria-label="设置分区">
        <button
          v-for="(name, key) in sections"
          :key="key"
          :aria-current="aiSettingsTab === key ? 'page' : undefined"
          @click="aiSettingsTab = key"
        >
          {{ name }}
        </button>
      </nav>
      <section
        :key="aiSettingsTab"
        class="settings-content"
      >
        <h3>{{ sections[aiSettingsTab] }}</h3>
        <template v-if="aiSettingsTab === 'storage'">
          <div class="capacity-card">
            <div class="section-heading">
              <strong>工程素材</strong><span>{{ assetCount }} / 1000</span>
            </div>
            <div
              class="capacity-track"
              role="meter"
              aria-label="工程素材"
              :aria-valuenow="assetCount"
              :aria-valuemax="1000"
              aria-valuemin="0"
            >
              <i :style="{ width: assetCount / 10 + '%' }" />
            </div>
          </div>
          <div class="cleanup-card">
            <strong>未引用的工作废稿</strong>
            <p>清理工程中已无引用的工作图，释放素材槽位。</p>
            <button
              :disabled="pruning || state?.busy"
              @click="pruneUnused"
            >
              {{ pruning ? '清理中…' : '清理未引用工作废稿' }}
            </button>
            <p
              v-if="cleanupMessage"
              role="status"
            >
              {{ cleanupMessage }}
            </p>
          </div>
        </template>
        <p v-else-if="loading">正在读取本机配置…</p>
        <div
          v-else-if="loadError"
          role="alert"
        >
          {{ loadError }} <button @click="load">重试</button>
        </div>
        <fieldset
          v-else
          :disabled="saving || !loaded"
        >
          <div class="key-heading">
            <label for="service-key">{{
              aiSettingsTab === 'nai' ? 'NovelAI Persistent Token' : 'API Key'
            }}</label
            ><span v-if="aiSettingsTab === 'ai' && envKey && !keys.ai">来自环境变量</span>
          </div>
          <div class="settings-row">
            <div class="secret-field">
              <input
                id="service-key"
                v-model="keys[aiSettingsTab]"
                :type="reveal[aiSettingsTab] ? 'text' : 'password'"
                spellcheck="false"
                autocomplete="off"
                @blur="fetchModels(aiSettingsTab, true)"
              />
              <button
                class="secret-toggle"
                :aria-label="reveal[aiSettingsTab] ? '隐藏密钥' : '显示密钥'"
                @click="reveal[aiSettingsTab] = !reveal[aiSettingsTab]"
              >
                <component
                  :is="reveal[aiSettingsTab] ? EyeOff : Eye"
                  :size="15"
                />
              </button>
            </div>
            <button
              class="clear-key"
              :disabled="!keys[aiSettingsTab]"
              @click="clearKey(aiSettingsTab)"
            >
              清除
            </button>
          </div>
          <label v-if="aiSettingsTab !== 'nai'"
            >API 地址 (Base URL)<input
              v-model="urls[aiSettingsTab]"
              @blur="fetchModels(aiSettingsTab, true)"
          /></label>
          <div class="connection-test">
            <button
              :disabled="testing[aiSettingsTab]"
              @click="fetchModels(aiSettingsTab)"
            >
              {{ testing[aiSettingsTab] ? '连接中…' : '测试连接' }}
            </button>
            <button
              v-if="aiSettingsTab !== 'nai'"
              :disabled="testing[aiSettingsTab]"
              @click="fetchModels(aiSettingsTab)"
            >
              拉取模型
            </button>
            <span
              v-if="results[aiSettingsTab]"
              role="status"
              :class="{ failure: !results[aiSettingsTab]?.ok }"
              >{{ results[aiSettingsTab]?.message }} ·
              {{ results[aiSettingsTab]?.latencyMs }} ms</span
            >
          </div>
          <ModelField
            v-if="aiSettingsTab !== 'nai'"
            v-model="models[aiSettingsTab]"
            :options="results[aiSettingsTab]?.models ?? []"
            :label="aiSettingsTab === 'ai' ? '主 Agent 模型' : '默认生图模型'"
            @open="fetchModels(aiSettingsTab, true)"
          />
          <div
            v-if="aiSettingsTab === 'ai'"
            class="effort-field"
          >
            <span>思考强度</span>
            <div
              class="effort-options"
              role="group"
              aria-label="思考强度"
            >
              <button
                v-for="(label, key) in effortLabels"
                :key="key"
                type="button"
                :aria-pressed="effort === key"
                @click="effort = key"
              >
                {{ label }}
              </button>
            </div>
            <p class="field-note">仅推理模型生效，普通模型建议选自动。</p>
          </div>
        </fieldset>
      </section>
    </div>
    <footer>
      <span
        v-if="error"
        role="alert"
        >{{ error }}</span
      ><button @click="closeDialog()">{{ aiSettingsTab === 'storage' ? '关闭' : '取消' }}</button
      ><button
        v-if="aiSettingsTab !== 'storage'"
        class="primary"
        :disabled="!loaded || saving"
        @click="save"
      >
        保存设置
      </button>
    </footer>
  </dialog>
</template>
<style scoped lang="less">
.settings-dialog {
  width: min(740px, calc(100vw - 48px));
  height: min(540px, calc(100vh - 56px));
  padding: 0;
  color: var(--text);
  background: #202126;
  border: 1px solid #ffffff1c;
  border-radius: 14px;
  overflow: hidden;
  box-shadow: 0 24px 80px #0005;
}

.settings-dialog[open] {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto;
}

.settings-header,
footer {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 18px;
  border-bottom: 1px solid var(--line);
}

.settings-header {
  justify-content: space-between;
}

h2 {
  font-size: 15px;
}

.settings-layout {
  display: grid;
  grid-template-columns: 156px minmax(0, 1fr);
  min-height: 0;
}

nav {
  padding: 16px 9px;
  border-right: 1px solid var(--line);
  background: #1c1d22;
}

nav button {
  display: flex;
  width: 100%;
  min-height: 35px;
  justify-content: flex-start;
  margin-bottom: 4px;
  padding-left: 13px;
  background: transparent;
  color: var(--text-muted);
  border-color: transparent;
}

nav button[aria-current] {
  color: #f2d6df;
  background: #332c34;
}

.settings-content {
  min-height: 0;
  padding: 23px 25px;
  overflow: auto;
}

h3 {
  font-size: 16px;
  font-weight: 600;
  margin-bottom: 20px;
}

.key-heading,
.settings-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.key-heading {
  justify-content: space-between;
  margin: 14px 0 7px;
}

.key-heading:first-child {
  margin-top: 0;
}

.key-heading label {
  margin: 0;
}

.secret-field {
  position: relative;
  min-width: 0;
  flex: 1;
}

.secret-field input {
  width: 100%;
  height: 34px;
  padding-right: 36px;
  margin: 0;
}

.secret-toggle {
  position: absolute;
  top: 0;
  right: 0;
  height: 100%;
  width: 34px;
  padding: 0;
  background: transparent;
  border: 0;
  color: var(--text-muted);
}

.clear-key {
  height: 34px;
  white-space: nowrap;
  flex: none;
}

.connection-test {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 14px 0;
}

.connection-test button {
  flex: none;
}

footer span {
  margin-right: auto;
  color: #e9aab6;
}

.connection-test span {
  color: #aacdb6;
  font-size: 12px;
  overflow-wrap: anywhere;
}

.connection-test .failure {
  color: #e5a4b1;
}

.effort-field {
  margin-top: 16px;
}

.effort-options {
  display: flex;
  gap: 2px;
  padding: 3px;
  margin-top: 6px;
  background: #191a1e;
  border-radius: 7px;
}

.effort-options button {
  flex: 1;
  background: transparent;
  border: 0;
}

.effort-options [aria-pressed='true'] {
  color: var(--accent);
  background: var(--surface-raised);
}

.field-note,
.cleanup-card p {
  margin: 8px 0 14px;
  line-height: 1.6;
  color: var(--text-muted);
  font-size: 11px;
}

.capacity-card,
.cleanup-card {
  padding: 14px;
  margin-bottom: 12px;
  background: #27282d;
  border: 1px solid var(--line);
  border-radius: 9px;
}

.capacity-track {
  height: 4px;
  margin-top: 9px;
  border-radius: 4px;
  overflow: hidden;
  background: #ffffff12;
}

.capacity-track i {
  display: block;
  height: 100%;
  background: var(--accent);
}

footer {
  justify-content: flex-end;
  border: 0;
  border-top: 1px solid var(--line);
}
</style>
