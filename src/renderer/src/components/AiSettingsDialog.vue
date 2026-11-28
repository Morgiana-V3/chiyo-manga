<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { aiSettingsSchema, type AiSettingsPublic } from '../../../shared/annotations'
import { notice, run, state } from '../editor'

const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()
const defaults = aiSettingsSchema.parse({})
const loaded = ref(false)
const loading = ref(true)
const loadError = ref('')
const saving = ref(false)
const pruning = ref(false)
const hasApiKey = ref(false)
const hasNaiToken = ref(false)
const apiKeyInput = ref('')
const naiTokenInput = ref('')

const assetCount = computed(() => state.value?.project.assets.length ?? 0)

const form = reactive({
  baseUrl: defaults.baseUrl,
  model: defaults.model,
  quality: defaults.quality,
  concurrency: defaults.concurrency,
  systemPrompt: defaults.systemPrompt,
})

function applyPublic(data: AiSettingsPublic): void {
  hasApiKey.value = data.hasApiKey
  hasNaiToken.value = data.hasNaiToken
  form.baseUrl = data.baseUrl
  form.model = data.model
  form.quality = data.quality
  form.concurrency = data.concurrency
  form.systemPrompt = data.systemPrompt
}

async function load(): Promise<void> {
  loading.value = true
  loadError.value = ''
  try {
    const data = await window.chiyo.aiSettingsGet()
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
      const patch: Record<string, unknown> = {
        baseUrl: form.baseUrl.trim() || defaults.baseUrl,
        model: form.model.trim() || defaults.model,
        quality: form.quality,
        concurrency: form.concurrency,
        systemPrompt: form.systemPrompt.trim() || defaults.systemPrompt,
      }
      if (apiKeyInput.value.trim()) {
        patch.apiKey = apiKeyInput.value.trim()
      }
      if (naiTokenInput.value.trim()) {
        patch.naiToken = naiTokenInput.value.trim()
      }
      const saved = await window.chiyo.aiSettingsSave(patch)
      applyPublic(saved)
      apiKeyInput.value = ''
      naiTokenInput.value = ''
      notice.value = 'AI 修订与 NovelAI V5 配置已保存到本机'
      emit('close')
    })
  } finally {
    saving.value = false
  }
}

async function clearKey(kind: 'openai' | 'nai'): Promise<void> {
  if (saving.value || !loaded.value) {
    return
  }
  saving.value = true
  try {
    await run(async () => {
      const saved = await window.chiyo.aiSettingsSave(
        kind === 'openai' ? { apiKey: '' } : { naiToken: '' },
      )
      if (kind === 'openai') {
        hasApiKey.value = saved.hasApiKey
        apiKeyInput.value = ''
        notice.value = '已清除本地保存的 OpenAI API Key'
      } else {
        hasNaiToken.value = saved.hasNaiToken
        naiTokenInput.value = ''
        notice.value = '已清除本地保存的 NovelAI Token'
      }
    })
  } finally {
    saving.value = false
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
      notice.value = result.removed
        ? `已安全清理 ${result.removed} 张未被引用的旧工作废稿`
        : '当前工程没有可清理的未引用工作废稿'
    })
  } finally {
    pruning.value = false
  }
}

function resetPrompt(): void {
  form.systemPrompt = defaults.systemPrompt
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
    aria-label="AI 引擎设置"
    @close.self="emit('close')"
    @keydown.stop
  >
    <header class="section-heading">
      <h2>AI 生图与精准修图设置</h2>
      <button @click="emit('close')">关闭</button>
    </header>
    <p class="muted">所有密钥仅保存在本机用户数据目录，不会写入 .chiyo 工程文件。</p>

    <div
      v-if="loading"
      class="settings-status"
    >
      正在读取本机配置…
    </div>
    <div
      v-else-if="loadError"
      class="settings-status error"
    >
      <span>{{ loadError }}</span>
      <button
        type="button"
        @click="load"
      >
        重试读取
      </button>
    </div>

    <fieldset
      class="settings-fieldset"
      :disabled="!loaded || saving"
    >
      <section class="settings-block">
        <h3>NovelAI Diffusion V5（工作板精确参考生图）</h3>
        <label>
          NovelAI Persistent Token（{{ hasNaiToken ? '已配置' : '未配置' }}）
          <div class="inline-row">
            <input
              v-model="naiTokenInput"
              type="password"
              autocomplete="off"
              :placeholder="hasNaiToken ? '留空保持当前 Token，或输入新 Token 覆盖' : 'pst-...'"
            />
            <button
              v-if="hasNaiToken"
              type="button"
              :disabled="saving"
              @click="clearKey('nai')"
            >
              清除
            </button>
          </div>
        </label>
      </section>

      <section class="settings-block">
        <h3>GPT 局部批注修图（OpenAI Images Edits）</h3>
        <label>
          API Key（{{ hasApiKey ? '已配置' : '未配置' }}）
          <div class="inline-row">
            <input
              v-model="apiKeyInput"
              type="password"
              autocomplete="off"
              :placeholder="hasApiKey ? '留空保持当前密钥，或输入新密钥覆盖' : 'sk-...'"
            />
            <button
              v-if="hasApiKey"
              type="button"
              :disabled="saving"
              @click="clearKey('openai')"
            >
              清除
            </button>
          </div>
        </label>
        <label>
          API 地址（Base URL · 仅支持 HTTPS，更换域名时需重填密钥）
          <input
            v-model="form.baseUrl"
            placeholder="https://api.openai.com/v1"
          />
        </label>
        <div class="field-grid">
          <label>
            模型名称
            <input
              v-model="form.model"
              list="chiyo-model-presets"
              placeholder="gpt-image-1.5"
            />
            <datalist id="chiyo-model-presets">
              <option value="gpt-image-1.5" />
              <option value="gpt-image-1" />
              <option value="gpt-image-2" />
            </datalist>
          </label>
          <label>
            输出画质
            <select v-model="form.quality">
              <option value="high">高画质（high）</option>
              <option value="medium">标准（medium）</option>
              <option value="low">快速草稿（low）</option>
            </select>
          </label>
        </div>
        <label>
          跨格并发数（{{ form.concurrency }} 格同时请求）
          <input
            v-model.number="form.concurrency"
            type="range"
            min="1"
            max="3"
            step="1"
          />
        </label>
        <div class="prompt-header">
          <span>全局系统提示词</span>
          <button
            type="button"
            class="link-button"
            @click="resetPrompt"
          >
            恢复默认
          </button>
        </div>
        <textarea
          v-model="form.systemPrompt"
          rows="3"
          aria-label="全局系统提示词"
        />
      </section>
    </fieldset>

    <section class="settings-block">
      <div class="section-heading">
        <h3>工程素材容量治理（{{ assetCount }} / 1000）</h3>
        <button
          type="button"
          :disabled="pruning || state?.busy"
          @click="pruneUnused"
        >
          {{ pruning ? '清理中…' : '清理未引用工作废稿' }}
        </button>
      </div>
      <small
        >仅移除未被任何正式页、备选方案页、工作板、批注和设定库引用的废稿，绝不误删有用图片。</small
      >
    </section>

    <footer class="dialog-footer">
      <button
        type="button"
        @click="emit('close')"
      >
        取消
      </button>
      <button
        type="button"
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
.settings-fieldset {
  margin: 0;
  padding: 0;
  border: 0;
}

.settings-status {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 10px;
  padding: 8px 10px;
  font-size: 12px;
  background: #1d1e23;
  border: 1px solid var(--line);
  border-radius: 6px;

  &.error {
    color: #f7b6ba;
    border-color: #8c3f48;
  }
}

.settings-dialog {
  width: min(580px, 92vw);
  max-height: 90vh;
  overflow-y: auto;
  padding: 20px;
  color: #e7e3e7;
  background: #25262b;
  border: 1px solid #4c4d56;
  border-radius: 10px;

  &::backdrop {
    background: rgb(0 0 0 / 60%);
  }
}

.settings-block {
  margin-top: 12px;
  padding-top: 12px;
  border-top: 1px solid var(--line);
}

.inline-row {
  display: flex;
  gap: 8px;
}

.prompt-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin: 12px 0 6px;
  color: #bbbcc5;
}

.link-button {
  min-height: 24px;
  padding: 2px 8px;
  font-size: 11px;
}

.dialog-footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 16px;
}
</style>
