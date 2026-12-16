<script setup lang="ts">
import { maxProjectAssets } from '../../../shared/model'
import { useAnimatedDialog } from '../backdrop-close'
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { aiSettingsSchema, type AiSettingsPublic } from '../../../shared/annotations'
import { applyChatModels } from '../board/workspace-chat-model'
import { useChatProfiles } from '../board/use-chat-profiles'
import {
  aiProviders,
  reasoningLevels,
  effortLabel,
  type AiProvider,
} from '../../../shared/chat-profiles'
import GptBlossom from '../board/GptBlossom.vue'
import NovelAiQuill from '../board/NovelAiQuill.vue'
import ModelField from '../board/ModelField.vue'
import type { AiConnectionResult } from '../../../shared/model'
import {
  Eye,
  EyeOff,
  Plus,
  X,
  HardDrive,
  Sparkles,
  LoaderCircle,
  Cable,
  WandSparkles,
} from 'lucide-vue-next'
import { aiSettingsTab, error, run, state, notifyUndo } from '../editor'

const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()
const closeDialog = useAnimatedDialog(dialog, () => emit('close'))
const sectionIcons = {
  ai: Sparkles,
  gpt: GptBlossom,
  nai: NovelAiQuill,
  banana: WandSparkles,
  storage: HardDrive,
}
const sections = {
  ai: '画布 AI',
  gpt: 'GPT 生图',
  nai: 'NovelAI V5',
  banana: 'Banana 3',
  storage: '工程与存储',
}
const savedBanana = ref(false)
const bananaKey = ref('')
const clearBanana = ref(false)
function toggleBananaRemoval() {
  bananaKey.value = ''
  clearBanana.value = savedBanana.value && !clearBanana.value
}
type Service = 'ai' | 'gpt' | 'nai'
const defaults = aiSettingsSchema.parse({})
const chat = useChatProfiles()
const {
  active,
  selected,
  defaultId,
  profileNames,
  suggestions,
  query: modelInput,
  addModel,
  removeModel,
} = chat
const loaded = ref(false)
const loading = ref(true)
const loadError = ref('')
const saving = ref(false)
const pruning = ref(false)
const cleanupMessage = ref('')
const keys = reactive({
  nai: '',
  get ai() {
    return active.value.key
  },
  set ai(value: string) {
    active.value.key = value
  },
  gpt: '',
})
const urls = reactive({
  get ai() {
    return active.value.baseUrl
  },
  set ai(value: string) {
    chat.changeUrl(value)
  },
  gpt: '',
})
const models = reactive({
  get ai() {
    return active.value.model ?? ''
  },
  gpt: defaults.gptImageModel,
})
const registeredModels = computed(() => active.value.models)
const availableModels = computed(() =>
  [...new Set([...(results.ai?.models ?? []), ...suggestions.value])].filter(
    (id) => id.length <= 150 && !registeredModels.value.includes(id),
  ),
)
const quickModels = computed(() =>
  suggestions.value.filter((name) => !registeredModels.value.includes(name)).slice(0, 4),
)
const reveal = reactive({ nai: false, ai: false, gpt: false })
const testing = reactive({ nai: false, ai: false, gpt: false })
const results = reactive<Partial<Record<Service, AiConnectionResult>>>({})
const assetCount = computed(() => state.value?.project.assets.length ?? 0)
const envKey = ref(false)
function applyPublic(data: AiSettingsPublic) {
  savedBanana.value = !!data.hasBananaApiKey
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
    chat.load(data, secrets)
    Object.assign(keys, { nai: secrets.naiToken, gpt: secrets.gptImageApiKey })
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
        ...chat.patch(),
        naiToken: keys.nai,
        ...(clearBanana.value || bananaKey.value.trim()
          ? { bananaApiKey: clearBanana.value ? '' : bananaKey.value.trim() }
          : {}),
        gptImageBaseUrl: urls.gpt.trim(),
        gptImageApiKey: keys.gpt,
        gptImageModel: models.gpt.trim() || defaults.gptImageModel,
      })
      applyPublic(saved)
      applyChatModels(saved)
      closeDialog()
    })
  } finally {
    saving.value = false
  }
}

async function clearKey(service: Service) {
  if (service === 'ai') {
    keys.ai = ''
    return
  }
  const field = { gpt: 'gptImageApiKey', nai: 'naiToken' }[service]
  saving.value = true
  try {
    await run(async () => {
      await window.chiyo.aiSettingsSave({ [field]: '' })
      keys[service] = ''
    })
  } finally {
    saving.value = false
  }
}

const revisions = { nai: 0, ai: 0, gpt: 0 }
watch([selected, () => active.value.provider], () => {
  reveal.ai = false
})
for (const service of ['ai', 'gpt', 'nai'] as const) {
  watch(
    () => [
      keys[service],
      service === 'nai' ? '' : urls[service],
      service === 'ai' ? selected.value + active.value.provider : '',
    ],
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
    (service !== 'gpt' ||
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
            ...(service === 'ai' && { profileId: selected.value, provider: active.value.provider }),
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
          <component
            :is="sectionIcons[key]"
            :size="16"
          />{{ name }}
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
              <strong>工程素材</strong><span>{{ assetCount }} / {{ maxProjectAssets }}</span>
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
            <strong>未使用的工作图</strong>
            <p>移除未使用的工作图，腾出素材空间。</p>
            <button
              :disabled="pruning || state?.busy"
              @click="pruneUnused"
            >
              {{ pruning ? '清理中…' : '清理未使用的工作图' }}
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
          v-else-if="aiSettingsTab === 'banana'"
          :disabled="saving || !loaded"
        >
          <label for="banana-secret">Penguin Go API Key</label>
          <div class="banana-key">
            <input
              id="banana-secret"
              v-model="bananaKey"
              type="password"
              autocomplete="off"
              spellcheck="false"
              maxlength="4096"
              :placeholder="
                clearBanana
                  ? '保存后清除密钥'
                  : savedBanana
                    ? '已配置，输入新密钥可更换'
                    : '输入 Penguin Go 密钥'
              "
              @input="clearBanana = false"
            />
            <button
              type="button"
              :disabled="!savedBanana && !bananaKey"
              @click="toggleBananaRemoval"
            >
              {{ clearBanana ? '撤销清除' : '清除' }}
            </button>
          </div>
          <p>选中画稿，按 L 圈选要改的地方，再点「AI 修稿」。</p>
          <p>
            仅在你点击生成时向 go.penguin.ooo 发送取景范围内的原稿、修改要求和你指定的参考图。使用
            gemini-nano-banana-3，分辨率 1K。
          </p>
        </fieldset>
        <fieldset
          v-else
          :disabled="saving || !loaded"
        >
          <div
            v-if="aiSettingsTab === 'ai'"
            class="profile-panel"
          >
            <div class="profile-switch">
              <select
                v-model="selected"
                aria-label="模型配置"
              >
                <option
                  v-for="p in profileNames"
                  :key="p.id"
                  :value="p.id"
                >
                  {{ p.label }}{{ defaultId === p.id ? ' · 默认' : '' }}
                </option>
              </select>
              <button
                type="button"
                @click="chat.addProfile"
              >
                <Plus :size="14" />新建配置
              </button>
              <button
                v-if="selected !== 'primary'"
                type="button"
                @click="chat.removeProfile"
              >
                移除配置
              </button>
            </div>
            <div class="profile-fields">
              <label
                >服务商<select
                  :value="active.provider"
                  @change="
                    chat.changeProvider(($event.target as HTMLSelectElement).value as AiProvider)
                  "
                >
                  <option
                    v-for="(provider, id) in aiProviders"
                    :key="id"
                    :value="id"
                  >
                    {{ provider.label }}
                  </option>
                </select></label
              >
              <label
                >配置名称<input
                  v-model="active.name"
                  :placeholder="aiProviders[active.provider].label"
                  maxlength="80"
              /></label>
            </div>
          </div>
          <div class="key-heading">
            <label for="service-key">{{
              aiSettingsTab === 'nai' ? 'NovelAI Persistent Token' : 'API Key'
            }}</label
            ><span
              v-if="
                aiSettingsTab === 'ai' &&
                selected === 'primary' &&
                urls.ai === aiProviders.openai.baseUrl &&
                envKey &&
                !keys.ai
              "
              >来自环境变量</span
            >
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
              <LoaderCircle
                v-if="testing[aiSettingsTab]"
                class="spinning"
                :size="14"
              /><Cable
                v-else
                :size="14"
              />
              <template v-if="testing[aiSettingsTab]">连接中…</template>
              <template v-else>{{
                aiSettingsTab === 'nai' ? '测试连接' : '测试连接并获取模型'
              }}</template>
            </button>
            <span
              v-if="results[aiSettingsTab]"
              role="status"
              :class="{ failure: !results[aiSettingsTab]?.ok }"
              >{{ results[aiSettingsTab]?.message
              }}<template v-if="results[aiSettingsTab]?.models">
                · {{ results[aiSettingsTab]?.models?.length }} 个模型</template
              >
              · {{ results[aiSettingsTab]?.latencyMs }} ms</span
            >
          </div>
          <template v-if="aiSettingsTab === 'ai'">
            <div class="add-model-row">
              <ModelField
                v-model="modelInput"
                label="对话模型"
                placeholder="选择或输入模型 ID"
                :max-length="150"
                :options="availableModels"
                @open="fetchModels('ai', true)"
                @confirm="addModel"
              />
              <button
                type="button"
                :disabled="!modelInput.trim() || registeredModels.includes(modelInput.trim())"
                @click="addModel(modelInput)"
              >
                <Plus :size="14" />添加
              </button>
            </div>
            <div
              v-if="quickModels.length"
              class="model-presets"
            >
              <span>预设</span>
              <button
                v-for="preset in quickModels"
                :key="preset"
                type="button"
                :aria-label="'添加模型 ' + preset"
                @click="addModel(preset)"
              >
                {{ preset }}
              </button>
            </div>
            <ul
              v-if="registeredModels.length"
              class="registered-models"
              aria-label="已添加的对话模型"
            >
              <li
                v-for="id in registeredModels"
                :key="id"
              >
                <span :title="id">{{ id }}</span>
                <select
                  v-if="reasoningLevels(active.provider, id).length"
                  :value="active.efforts[id] ?? 'auto'"
                  :aria-label="id + ' 思考强度'"
                  @change="
                    active.efforts[id] = ($event.target as HTMLSelectElement)
                      .value as typeof defaults.reasoningEffort
                  "
                >
                  <option value="auto">思考 · 自动</option>
                  <option
                    v-for="level in reasoningLevels(active.provider, id)"
                    :key="level"
                    :value="level"
                  >
                    思考 · {{ effortLabel(id, level) }}
                  </option>
                </select>
                <small v-else>模型默认</small>
                <button
                  type="button"
                  :aria-label="'设为默认模型 ' + id"
                  :aria-pressed="id === active.model && defaultId === selected"
                  @click="chat.makeDefault(id)"
                >
                  {{ id === active.model && defaultId === selected ? '默认' : '设为默认' }}
                </button>
                <button
                  type="button"
                  :aria-label="'移除模型 ' + id"
                  title="移除模型"
                  @click="removeModel(id)"
                >
                  <X :size="14" />
                </button>
              </li>
            </ul>
            <p
              v-else
              class="field-note"
            >
              添加模型后，即可在对话框中选择。
            </p>
          </template>
          <ModelField
            v-if="aiSettingsTab === 'gpt'"
            v-model="models.gpt"
            :options="results.gpt?.models ?? []"
            label="默认生图模型"
            @open="fetchModels('gpt', true)"
          />
          <p
            v-if="aiSettingsTab === 'ai' && registeredModels.length"
            class="field-note"
          >
            每个模型独立保存思考强度。自动沿用服务端默认值，预设模型及可用档位以服务商实际支持为准。
          </p>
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
  width: min(780px, calc(100vw - 48px));
  height: min(710px, calc(100vh - 56px));
  padding: 0;
  color: var(--text);
  background: var(--surface);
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
  background: var(--surface-sunken);
}

nav button {
  display: flex;
  width: 100%;
  gap: 10px;
  min-height: 38px;
  font-size: 13px;
  justify-content: flex-start;
  margin-bottom: 4px;
  padding-left: 13px;
  background: transparent;
  color: var(--text-muted);
  border-color: transparent;
}

nav button[aria-current] {
  color: var(--accent);
  background: var(--accent-soft);
}

.settings-content {
  min-height: 0;
  padding: 18px 25px;
  animation: surface-in var(--motion-panel) var(--ease-out);
  overflow: auto;
}

h3 {
  font-size: 16px;
  font-weight: 600;
  margin-bottom: 14px;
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

.banana-key {
  display: flex;
  gap: 8px;
}

.banana-key input {
  flex: 1;
  min-width: 0;
}

.banana-key ~ p {
  font-size: 13px;
  line-height: 1.75;
  color: var(--text-muted);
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
  margin: 12px 0;
}

.spinning {
  animation: settings-spin 900ms linear infinite;
}

@keyframes settings-spin {
  to {
    transform: rotate(360deg);
  }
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

.profile-switch,
.profile-fields,
.model-presets {
  display: flex;
  gap: 8px;
  align-items: center;
}

.profile-switch button {
  flex: none;
}

.profile-fields label {
  flex: 1;
  min-width: 0;
  margin: 12px 0 0;
}

.model-presets {
  gap: 6px;
  flex-wrap: wrap;
  margin: 10px 0;
  color: var(--text-muted);
  font-size: 11px;
}

.model-presets button {
  min-height: 23px;
  padding: 3px 6px;
  background: transparent;
}

.registered-models select {
  width: 138px;
  font-size: 11px;
  padding: 4px 6px;
}

.registered-models small {
  width: 138px;
  padding-left: 6px;
}

.add-model-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 8px;
  align-items: end;
}

.add-model-row > button {
  height: 32px;
}

.registered-models {
  margin: 8px 0 0;
  padding: 0;
  list-style: none;
}

.registered-models li {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 3px 0;
  border-bottom: 1px solid var(--line);
}

.registered-models li > span {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.registered-models button {
  min-height: 24px;
  padding: 3px 6px;
  color: var(--text-muted);
  background: transparent;
  border: 0;
  font-size: 11px;
}

.model-presets button:hover {
  color: var(--text);
  background: var(--control-hover);
}

.registered-models button:hover {
  background: var(--surface);
}

.registered-models button[aria-pressed] {
  min-width: 58px;
}

.registered-models button[aria-pressed='true'] {
  color: var(--accent);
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
  background: var(--surface-raised);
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
