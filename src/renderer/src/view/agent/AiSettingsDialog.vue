<template>
  <dialog
    ref="dialog"
    class="view--ai-settings-dialog settings-dialog dialog-panel"
    aria-label="设置"
    spellcheck="false"
    @cancel.prevent="dismiss"
    @keydown.stop
  >
    <header class="settings-header section-heading-row">
      <h2 class="section-title">设置</h2>
      <button
        class="icon-button control-btn"
        aria-label="关闭设置"
        :disabled="isSaving || isPruning"
        @click="dismiss"
      >
        <X :size="16" />
      </button>
    </header>
    <div class="settings-layout">
      <nav
        class="item-nav"
        aria-label="设置分区"
        @keydown="handleSectionKey"
      >
        <button
          v-for="(name, key) in sections"
          :key="key"
          class="control-btn"
          :tabindex="aiSettingsTab === key ? 0 : -1"
          :aria-current="aiSettingsTab === key ? 'page' : undefined"
          @click="editorDialog.openSettings(key)"
        >
          <component
            :is="sectionIcons[key]"
            :size="16"
          />{{ name }}
        </button>
      </nav>
      <section
        :key="aiSettingsTab"
        class="settings-content content-section"
      >
        <h3 class="subsection-title">{{ sections[aiSettingsTab] }}</h3>
        <template v-if="aiSettingsTab === 'storage'">
          <div class="capacity-card">
            <div class="section-heading">
              <strong class="emphasis-text">工程素材</strong
              ><span class="item-text">{{ assetCount }} / {{ maxProjectAssets }}</span>
            </div>
            <div
              class="capacity-track"
              role="meter"
              aria-label="工程素材"
              :aria-valuenow="assetCount"
              :aria-valuemax="maxProjectAssets"
              aria-valuemin="0"
            >
              <i
                class="indicator"
                :style="{ width: Math.min(100, (assetCount * 100) / maxProjectAssets) + '%' }"
              />
            </div>
          </div>
          <div class="cleanup-card">
            <strong class="emphasis-text">未使用的工作图</strong>
            <p class="desc-text">移除未使用的工作图，腾出素材空间。</p>
            <button
              class="control-btn"
              :disabled="isPruning || state?.busy"
              @click="pruneUnused"
            >
              {{ isPruning ? '清理中…' : '清理未使用的工作图' }}
            </button>
            <p
              v-if="cleanupMessage"
              class="desc-text"
              role="status"
            >
              {{ cleanupMessage }}
            </p>
          </div>
        </template>
        <p
          v-else-if="isLoading"
          class="desc-text"
        >
          正在读取本机配置…
        </p>
        <div
          v-else-if="loadError"
          role="alert"
        >
          {{ loadError }}
          <button
            class="control-btn"
            @click="load"
          >
            重试
          </button>
        </div>
        <fieldset
          v-else-if="aiSettingsTab === 'banana'"
          class="field-group"
          :disabled="isSaving || !isLoaded"
        >
          <label
            class="field-label"
            for="banana-secret"
            >Penguin Go API Key</label
          >
          <div class="banana-key">
            <input
              id="banana-secret"
              v-model="bananaKey"
              class="field-input"
              type="password"
              autocomplete="off"
              spellcheck="false"
              maxlength="4096"
              :placeholder="bananaKeyHint"
              @input="isClearBanana = false"
            />
            <button
              class="control-btn"
              type="button"
              :disabled="!hasBananaKey && !bananaKey"
              @click="toggleBananaRemoval"
            >
              {{ isClearBanana ? '撤销清除' : '清除' }}
            </button>
          </div>
          <p class="desc-text">选中画稿，按 L 圈选要改的地方，再点「AI 修稿」。</p>
          <p class="desc-text">
            仅在你点击生成时向 go.penguin.ooo 发送取景范围内的原稿、修改要求和你指定的参考图。使用
            gemini-nano-banana-3，分辨率 1K。
          </p>
        </fieldset>
        <fieldset
          v-else
          class="field-group"
          :disabled="isSaving || !isLoaded"
        >
          <div
            v-if="aiSettingsTab === 'ai'"
            class="profile-panel"
          >
            <div class="profile-switch">
              <select
                v-model="selected"
                class="choice-input"
                aria-label="模型配置"
              >
                <option
                  v-for="p in profileNames"
                  :key="p.id"
                  class="choice-item"
                  :value="p.id"
                >
                  {{ p.label }}{{ defaultId === p.id ? ' · 默认' : '' }}
                </option>
              </select>
              <button
                class="control-btn"
                type="button"
                @click="chat.addProfile"
              >
                <Plus :size="14" />新建配置
              </button>
              <button
                v-if="selected !== 'primary'"
                class="control-btn"
                type="button"
                @click="chat.removeProfile"
              >
                移除配置
              </button>
            </div>
            <div class="profile-fields">
              <label class="field-label"
                >服务商<select
                  class="choice-input"
                  :value="active.provider"
                  @change="
                    chat.changeProvider(($event.target as HTMLSelectElement).value as AiProvider)
                  "
                >
                  <option
                    v-for="(provider, id) in aiProviders"
                    :key="id"
                    class="choice-item"
                    :value="id"
                  >
                    {{ provider.label }}
                  </option>
                </select></label
              >
              <label class="field-label"
                >配置名称<input
                  v-model="active.name"
                  class="field-input"
                  :placeholder="aiProviders[active.provider].label"
                  maxlength="80"
              /></label>
            </div>
          </div>
          <div class="key-heading">
            <label
              class="field-label"
              for="service-key"
              >{{ aiSettingsTab === 'nai' ? 'NovelAI Persistent Token' : 'API Key' }}</label
            ><span
              v-if="
                aiSettingsTab === 'ai' &&
                selected === 'primary' &&
                urls.ai === aiProviders.openai.baseUrl &&
                hasEnvironmentKey &&
                !keys.ai
              "
              class="item-text"
              >来自环境变量</span
            >
          </div>
          <div class="settings-row">
            <div class="secret-field">
              <input
                id="service-key"
                v-model="keys[aiSettingsTab]"
                class="field-input"
                :type="reveal[aiSettingsTab] ? 'text' : 'password'"
                spellcheck="false"
                autocomplete="off"
                :placeholder="keyHint(aiSettingsTab)"
                @input="removed.delete(serviceId(aiSettingsTab))"
              />
              <button
                class="secret-toggle control-btn"
                :disabled="!keys[aiSettingsTab]"
                :aria-pressed="reveal[aiSettingsTab]"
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
              class="clear-key control-btn"
              :disabled="!keys[aiSettingsTab] && !removed.has(serviceId(aiSettingsTab))"
              @click="toggleRemoval(aiSettingsTab)"
            >
              {{ removed.has(serviceId(aiSettingsTab)) ? '撤销清除' : '清除' }}
            </button>
          </div>
          <label
            v-if="aiSettingsTab !== 'nai'"
            class="field-label"
            >API 地址 (Base URL)<input
              class="field-input"
              :value="urls[aiSettingsTab]"
              autocomplete="off"
              @input="changeServiceUrl"
          /></label>
          <div class="connection-test">
            <button
              class="control-btn"
              :disabled="testing[aiSettingsTab]"
              @click="fetchModels({ service: aiSettingsTab })"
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
              class="item-text"
              role="status"
              :class="{ 'is-failure': !results[aiSettingsTab]?.ok }"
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
                @open="fetchModels({ service: 'ai', isAuto: true })"
                @confirm="addModel"
              />
              <button
                class="control-btn"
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
              <span class="item-text">预设</span>
              <button
                v-for="preset in quickModels"
                :key="preset"
                class="control-btn"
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
                class="list-item"
              >
                <span
                  class="item-text"
                  :title="id"
                  >{{ id }}</span
                >
                <select
                  v-if="reasoningLevels(active.provider, id).length"
                  class="choice-input"
                  :value="active.efforts[id] ?? 'auto'"
                  :aria-label="id + ' 思考强度'"
                  @change="
                    active.efforts[id] = ($event.target as HTMLSelectElement)
                      .value as typeof defaults.reasoningEffort
                  "
                >
                  <option
                    class="choice-item"
                    value="auto"
                  >
                    思考 · 自动
                  </option>
                  <option
                    v-for="level in reasoningLevels(active.provider, id)"
                    :key="level"
                    class="choice-item"
                    :value="level"
                  >
                    思考 · {{ effortLabel(id, level) }}
                  </option>
                </select>
                <small
                  v-else
                  class="tip-text"
                  >模型默认</small
                >
                <button
                  class="control-btn"
                  type="button"
                  :aria-label="'设为默认模型 ' + id"
                  :aria-pressed="id === active.model && defaultId === selected"
                  @click="chat.makeDefault(id)"
                >
                  {{ id === active.model && defaultId === selected ? '默认' : '设为默认' }}
                </button>
                <button
                  class="control-btn"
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
              class="field-note desc-text"
            >
              添加模型后，即可在对话框中选择。
            </p>
          </template>
          <ModelField
            v-if="aiSettingsTab === 'gpt'"
            v-model="models.gpt"
            :options="results.gpt?.models ?? []"
            label="默认生图模型"
            @open="fetchModels({ service: 'gpt', isAuto: true })"
          />
          <p
            v-if="aiSettingsTab === 'ai' && registeredModels.length"
            class="field-note desc-text"
          >
            每个模型独立保存思考强度。自动沿用服务端默认值，预设模型及可用档位以服务商实际支持为准。
          </p>
        </fieldset>
      </section>
    </div>
    <footer class="section-footer">
      <span
        v-if="error"
        class="item-text"
        role="alert"
        >{{ error }}</span
      ><button
        class="control-btn"
        :disabled="isSaving || isPruning"
        @click="closeDialog()"
      >
        {{ aiSettingsTab === 'storage' && !isDirty ? '关闭' : '取消' }}</button
      ><button
        v-if="aiSettingsTab !== 'storage' || isDirty"
        class="primary control-btn"
        :disabled="!isLoaded || isSaving || isPruning"
        @click="save"
      >
        {{ isSaving ? '保存中…' : '保存设置' }}
      </button>
    </footer>
  </dialog>
</template>

<script lang="ts" setup>
/** 编辑各 AI 服务的配置、凭据和模型列表，提供连接检查与本地存储管理。 */
import { computed, onMounted, reactive, ref, watch } from 'vue'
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

import { outcome } from '@/shared/outcome'
import { navigateChoices } from '@/renderer/src/tool/choice-keys'
import { maxProjectAssets, type AiConnectionResult } from '@/shared/model'
import { useAnimatedDialog } from '@/renderer/src/lib/backdrop-close'
import { aiSettingsSchema, type AiSettingsPublic } from '@/shared/review/annotations'
import { chatModelService } from '@/renderer/src/store/workspace-chat-model'
import { useChatProfiles, serviceOrigin } from '@/renderer/src/hook/agent'
import {
  aiProviders,
  reasoningLevels,
  effortLabel,
  type AiProvider,
} from '@/shared/agent/chat-profiles'
import GptBlossom from '@/renderer/src/component/GptBlossom.vue'
import NovelAiQuill from '@/renderer/src/component/NovelAiQuill.vue'
import {
  editorFeedback,
  editorSession,
  editorDialog,
  aiSettingsTab,
  error,
  state,
  commandService,
} from '@/renderer/src/service/editor'

import ModelField from './ModelField.vue'

const handleSectionKey = (event: KeyboardEvent) => {
  navigateChoices({ event, isVertical: event.key === 'ArrowUp' || event.key === 'ArrowDown' })
}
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
const hasBananaKey = ref(false)
const bananaKey = ref('')
const isClearBanana = ref(false)
const toggleBananaRemoval = () => {
  bananaKey.value = ''
  isClearBanana.value = hasBananaKey.value && !isClearBanana.value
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
const isLoaded = ref(false)
const isLoading = ref(true)
const loadError = ref('')
const isSaving = ref(false)
const isPruning = ref(false)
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
const hasEnvironmentKey = ref(false)
const initialDraft = ref('')
const savedServices = new Set<string>()
const removed = reactive(new Map<string, string>())
const serviceId = (service: Service) => {
  return service === 'ai' ? 'ai:' + selected.value : service
}
const keyHint = (service: Service) => {
  if (savedServices.has(serviceId(service))) return '保存后清除原密钥'
  return service === 'nai' ? '输入 NovelAI Token' : '输入 API Key'
}
const draft = () => {
  return JSON.stringify([
    chat.profiles.value,
    defaultId.value,
    keys.nai,
    keys.gpt,
    urls.gpt,
    models.gpt,
    bananaKey.value,
    isClearBanana.value,
  ])
}
const isDirty = computed(() => isLoaded.value && initialDraft.value !== draft())
const dismiss = () => {
  if (isSaving.value || isPruning.value) return
  if (isDirty.value) {
    editorFeedback.confirmDiscard('设置', closeDialog)
  } else {
    closeDialog()
  }
}
const toggleRemoval = (service: Service) => {
  const id = serviceId(service)
  reveal[service] = false
  if (keys[service]) {
    removed.set(id, keys[service])
    keys[service] = ''
  } else {
    keys[service] = removed.get(id) ?? ''
    removed.delete(id)
  }
}
const changeGptUrl = (url: string) => {
  if (serviceOrigin(urls.gpt) !== serviceOrigin(url)) {
    keys.gpt = ''
  }
  urls.gpt = url
}
watch(aiSettingsTab, () => {
  Object.assign(reveal, { ai: false, gpt: false, nai: false })
})
watch(
  () => urls.gpt,
  () => removed.delete('gpt'),
  { flush: 'sync' },
)
watch(
  () => [selected.value, urls.ai] as const,
  ([id, url], [previous, oldUrl]) => {
    if (id === previous && url !== oldUrl) {
      removed.delete('ai:' + id)
    }
  },
  { flush: 'sync' },
)
const applyPublic = (data: AiSettingsPublic) => {
  hasBananaKey.value = !!data.hasBananaApiKey
  urls.gpt = data.gptImageBaseUrl
  models.gpt = data.gptImageModel
}
const load = async (): Promise<void> => {
  isLoading.value = true
  loadError.value = ''
  try {
    const [data, secrets] = await Promise.all([
      window.chiyo.aiSettingsGet(),
      window.chiyo.aiSettingsSecrets(),
    ])
    chat.load(data, secrets)
    Object.assign(keys, { nai: secrets.naiToken, gpt: secrets.gptImageApiKey })
    hasEnvironmentKey.value = data.hasApiKey && !secrets.apiKey
    applyPublic(data)
    for (const profile of chat.profiles.value) {
      if (profile.key) {
        savedServices.add('ai:' + profile.id)
      }
    }
    if (keys.gpt) {
      savedServices.add('gpt')
    }
    if (keys.nai) {
      savedServices.add('nai')
    }
    initialDraft.value = draft()
    isLoaded.value = true
  } catch (caught) {
    isLoaded.value = false
    loadError.value = outcome.fromIssue(caught, '读取 AI 配置失败').message
  } finally {
    isLoading.value = false
  }
}

const save = async (): Promise<void> => {
  if (isSaving.value || !isLoaded.value) {
    return
  }
  isSaving.value = true
  try {
    await commandService.run(async () => {
      const saved = await window.chiyo.aiSettingsSave({
        ...chat.patch(),
        naiToken: keys.nai,
        ...(isClearBanana.value || bananaKey.value.trim()
          ? { bananaApiKey: isClearBanana.value ? '' : bananaKey.value.trim() }
          : {}),
        gptImageBaseUrl: urls.gpt.trim(),
        gptImageApiKey: keys.gpt,
        gptImageModel: models.gpt.trim() || defaults.gptImageModel,
      })
      applyPublic(saved)
      chatModelService.applyChatModels(saved)
      editorFeedback.notify('设置已保存')
      closeDialog()
    })
  } finally {
    isSaving.value = false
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
const fetchModels = async ({ service, isAuto = false }: { service: Service; isAuto?: boolean }) => {
  if (
    isAuto &&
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
    const result = isAuto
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

const pruneUnused = async (): Promise<void> => {
  if (isPruning.value) {
    return
  }
  isPruning.value = true
  try {
    await commandService.run(async () => {
      const result = await window.chiyo.pruneUnusedAssets()
      editorSession.applyReply(result.state)
      cleanupMessage.value = result.removed
        ? `已安全清理 ${result.removed} 张未被引用的旧工作废稿`
        : '当前工程没有可清理的未引用工作废稿'
      if (result.removed) {
        editorFeedback.notifyUndo(cleanupMessage.value)
      }
    })
  } finally {
    isPruning.value = false
  }
}

onMounted(async () => {
  dialog.value?.showModal()
  await load()
})

const bananaKeyHint = computed(() => {
  if (isClearBanana.value) return '保存后清除密钥'
  return hasBananaKey.value ? '已配置，输入新密钥可更换' : '输入 Penguin Go 密钥'
})

const changeServiceUrl = (event: Event) => {
  const url = (event.target as HTMLInputElement).value
  if (aiSettingsTab.value === 'gpt') return changeGptUrl(url)
  chat.changeUrl(url)
}
</script>

<style lang="less" scoped>
:where(.view--ai-settings-dialog) {
  &.settings-dialog {
    width: min(780px, calc(100vw - 48px));
    height: min(710px, calc(100vh - 56px));
    padding: 0;
    overflow: hidden;
    border: 1px solid #ffffff1c;
    border-radius: 14px;
    background: var(--surface);
    box-shadow: 0 24px 80px #0005;
    color: var(--text);
  }

  &.settings-dialog[open] {
    display: grid;
    grid-template-rows: auto minmax(0, 1fr) auto;
  }

  .settings-header,
  .section-footer {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 12px 18px;
    border-bottom: 1px solid var(--line);
  }

  .section-footer .control-btn {
    flex: none;
  }

  .settings-header {
    justify-content: space-between;
  }

  .section-title {
    font-size: 15px;
  }

  .settings-layout {
    display: grid;
    grid-template-columns: 156px minmax(0, 1fr);
    min-height: 0;
  }

  .item-nav {
    padding: 16px 9px;
    border-right: 1px solid var(--line);
    background: var(--surface-sunken);
  }

  .item-nav .control-btn {
    display: flex;
    justify-content: flex-start;
    gap: 10px;
    width: 100%;
    min-height: 38px;
    padding-left: 13px;
    margin-bottom: 4px;
    border-color: transparent;
    background: transparent;
    font-size: 13px;
    color: var(--text-muted);
  }

  .item-nav .control-btn[aria-current] {
    background: var(--accent-soft);
    color: var(--accent);
  }

  .settings-content {
    min-height: 0;
    padding: 18px 25px;
    overflow: auto;
    animation: surface-in var(--motion-panel) var(--ease-out);
  }

  .subsection-title {
    margin-bottom: 14px;
    font-size: 16px;
    font-weight: 600;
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

  .key-heading .field-label {
    margin: 0;
  }

  .banana-key {
    display: flex;
    gap: 8px;
  }

  .banana-key .field-input {
    flex: 1;
    min-width: 0;
  }

  .banana-key ~ .desc-text {
    font-size: 13px;
    color: var(--text-muted);
    line-height: 1.75;
  }

  .secret-field {
    position: relative;
    flex: 1;
    min-width: 0;
  }

  .secret-field .field-input {
    width: 100%;
    height: 34px;
    padding-right: 36px;
    margin: 0;
  }

  .secret-toggle {
    position: absolute;
    top: 0;
    right: 0;
    width: 34px;
    height: 100%;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--text-muted);
  }

  .clear-key {
    flex: none;
    height: 34px;
    white-space: nowrap;
  }

  .connection-test {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 12px 0;
  }

  .spinning {
    animation: ai-settings-dialog-settings-spin 900ms linear infinite;
  }

  .connection-test .control-btn {
    flex: none;
  }

  .section-footer .item-text {
    min-width: 0;
    max-height: 20vh;
    margin-right: auto;
    overflow: auto;
    color: var(--danger-text);
    overflow-wrap: anywhere;
    user-select: text;
  }

  .connection-test .item-text {
    font-size: 12px;
    color: #aacdb6;
    overflow-wrap: anywhere;
  }

  .connection-test :where(.item-text).is-failure {
    color: #e5a4b1;
  }

  .profile-switch,
  .profile-fields,
  .model-presets {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .profile-switch .control-btn {
    flex: none;
  }

  .profile-fields .field-label {
    flex: 1;
    min-width: 0;
    margin: 12px 0 0;
  }

  .model-presets {
    flex-wrap: wrap;
    gap: 6px;
    margin: 10px 0;
    font-size: 11px;
    color: var(--text-muted);
  }

  .model-presets .control-btn {
    min-height: 23px;
    padding: 3px 6px;
    background: transparent;
  }

  .registered-models .choice-input {
    width: 138px;
    padding: 4px 6px;
    font-size: 11px;
  }

  .registered-models .tip-text {
    width: 138px;
    padding-left: 6px;
  }

  .add-model-row {
    display: grid;
    align-items: end;
    gap: 8px;
    grid-template-columns: minmax(0, 1fr) auto;
  }

  .add-model-row > .control-btn {
    height: 32px;
  }

  .registered-models {
    padding: 0;
    margin: 8px 0 0;
    list-style: none;
  }

  .registered-models .list-item {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 3px 0;
    border-bottom: 1px solid var(--line);
  }

  .registered-models .list-item > .item-text {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .registered-models .control-btn {
    min-height: 24px;
    padding: 3px 6px;
    border: 0;
    background: transparent;
    font-size: 11px;
    color: var(--text-muted);
  }

  .model-presets .control-btn:hover {
    background: var(--control-hover);
    color: var(--text);
  }

  .registered-models .control-btn:hover {
    background: var(--surface);
  }

  .registered-models .control-btn[aria-pressed] {
    min-width: 58px;
  }

  .registered-models .control-btn[aria-pressed='true'] {
    color: var(--accent);
  }

  .field-note,
  .cleanup-card .desc-text {
    margin: 8px 0 14px;
    font-size: 11px;
    color: var(--text-muted);
    line-height: 1.6;
  }

  .capacity-card,
  .cleanup-card {
    padding: 14px;
    margin-bottom: 12px;
    border: 1px solid var(--line);
    border-radius: 9px;
    background: var(--surface-raised);
  }

  .capacity-track {
    height: 4px;
    margin-top: 9px;
    overflow: hidden;
    border-radius: 4px;
    background: #ffffff12;
  }

  .capacity-track .indicator {
    display: block;
    height: 100%;
    background: var(--accent);
  }

  .section-footer {
    justify-content: flex-end;
    border: 0;
    border-top: 1px solid var(--line);
  }

  @media (width <= 675px) {
    &.settings-dialog {
      width: calc(100vw - 24px);
      height: calc(100vh - 36px);
    }

    .settings-header,
    .section-footer {
      padding: 9px 12px;
    }

    .settings-layout {
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: auto minmax(0, 1fr);
    }

    .item-nav {
      display: flex;
      gap: 4px;
      padding: 6px 8px;
      overflow-x: auto;
      scrollbar-width: thin;
      border: 0;
      border-bottom: 1px solid var(--line);
    }

    .item-nav .control-btn {
      gap: 5px;
      flex: none;
      width: auto;
      min-height: 32px;
      padding-inline: 8px;
      margin: 0;
      font-size: 12px;
      white-space: nowrap;
    }

    @media (height >= 620px) {
      .item-nav {
        flex-wrap: wrap;
        overflow-x: visible;
      }
    }

    .settings-content {
      min-width: 0;
      padding: 12px;
    }

    .profile-switch,
    .profile-fields,
    .connection-test,
    .settings-row {
      flex-wrap: wrap;
    }

    .profile-switch .choice-input,
    .profile-fields .field-label {
      flex: 1 1 132px;
      min-width: 0;
    }

    .settings-row .field-label {
      min-width: 0;
    }

    .registered-models .list-item {
      flex-wrap: wrap;
    }

    .registered-models .choice-input,
    .registered-models .tip-text {
      width: 105px;
    }

    .registered-models .list-item > .item-text {
      flex-basis: 100%;
    }

    .model-presets .control-btn {
      max-width: 100%;
      white-space: normal;
      overflow-wrap: anywhere;
    }
  }
}

@keyframes ai-settings-dialog-settings-spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
