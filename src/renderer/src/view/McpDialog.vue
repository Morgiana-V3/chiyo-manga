<template>
  <dialog
    ref="dialog"
    class="view--mcp-dialog mcp-dialog dialog-panel"
    aria-label="MCP 连接与外部 Agent"
    @cancel.prevent="closeDialog()"
    @keydown.stop
  >
    <header class="section-heading section-heading-row">
      <h2 class="section-title">MCP 外部协作</h2>
      <button
        class="control-btn"
        @click="closeDialog()"
      >
        关闭
      </button>
    </header>
    <div
      class="mcp-health"
      role="status"
    >
      <template v-if="health">
        <strong class="emphasis-text">本机服务 · {{ health.tools }} 个工具</strong>
        <span
          v-if="health.lastCallAt"
          class="item-text"
          >最近调用 {{ clock(health.lastCallAt) }}</span
        >
        <span
          v-else-if="health.listedAt"
          class="item-text"
          >最近读取清单 {{ clock(health.listedAt) }}</span
        >
        <span
          v-else-if="health.initializedAt"
          class="item-text"
          >已握手 · 尚未读取清单</span
        >
        <span
          v-else
          class="item-text"
          >本次启动尚无客户端握手</span
        >
      </template>
      <span
        v-else
        class="item-text"
        >暂未获取本机服务状态</span
      >
    </div>
    <section class="mcp-section content-section">
      <div class="section-heading">
        <button
          class="mcp-disclosure control-btn"
          :aria-expanded="isConfigOpen"
          aria-controls="mcp-options"
          @click="isConfigOpen = !isConfigOpen"
        >
          <ChevronRight
            :size="14"
            aria-hidden="true"
          />连接配置
        </button>
        <button
          class="control-btn"
          @click="copyConfiguration"
        >
          <component
            :is="isCopied ? Check : Copy"
            :size="14"
          />{{ isCopied ? '已复制' : '复制 JSON' }}
        </button>
      </div>
      <div
        v-show="isConfigOpen"
        id="mcp-options"
      >
        <div
          v-if="isReusable"
          class="mcp-switch"
          role="group"
          aria-label="配置有效期"
        >
          <button
            class="control-btn"
            :aria-pressed="!isInstance"
            @click="changeConfig({ isValue: false })"
          >
            可复用配置
          </button>
          <button
            class="control-btn"
            :aria-pressed="isInstance"
            @click="changeConfig({ isValue: true })"
          >
            仅本次启动
          </button>
        </div>
        <p class="muted mcp-instructions desc-text">
          将配置合并到本机支持 stdio 的客户端，确保它能运行 Node.js，并保持千代打开。{{
            isThisRun ? '千代重启后需要重新复制配置。' : '千代重启后，在客户端重新连接即可。'
          }}
        </p>
        <pre
          class="mcp-config code-block"
          tabindex="0"
          aria-label="MCP 连接配置"
          >{{ config }}</pre>
        <p class="muted mcp-instructions desc-text">
          连接后，先让 Agent 调用
          <code>chiyo_get_canvas</code> 核对画布。仅连接可信客户端，它可以查看并编辑当前工程。
        </p>
      </div>
    </section>
    <section class="mcp-section content-section">
      <h3 class="subsection-title">{{ pending ? '待处理方案（' + pending + '）' : '协作记录' }}</h3>
      <p
        v-if="!state?.proposals.length"
        class="muted desc-text"
      >
        暂无外部 Agent 提交的方案。
      </p>
      <article
        v-for="proposal in proposals"
        :key="proposal.id"
        class="proposal"
      >
        <div class="proposal-heading">
          <strong class="emphasis-text">{{ proposal.title }}</strong>
          <span class="item-text">{{
            { pending: '待采纳', adopted: '已执行', rejected: '已拒绝' }[proposal.status]
          }}</span>
        </div>
        <p class="desc-text">{{ proposal.reason }}</p>
        <ol
          v-if="proposal.status === 'pending'"
          class="proposal-steps"
        >
          <li
            v-for="(step, index) in proposal.steps"
            :key="index"
            class="list-item"
          >
            {{ step }}
          </li>
        </ol>
        <small class="tip-text"
          >{{ proposal.steps.length }} 项修改 · 版本 {{ proposal.revision }}</small
        >
        <p
          v-if="proposal.stale"
          class="stale desc-text"
        >
          工程已变化，请让 Agent 重新读取画布并提交方案。
        </p>
        <div
          v-if="proposal.status === 'pending'"
          class="button-row"
        >
          <button
            class="primary control-btn"
            :disabled="state?.busy || proposal.stale"
            @click="adopt({ id: proposal.id, isAccepted: true })"
          >
            <Check :size="14" />采纳并执行
          </button>
          <button
            class="control-btn"
            :disabled="state?.busy"
            @click="adopt({ id: proposal.id, isAccepted: false })"
          >
            <X :size="14" />拒绝
          </button>
        </div>
      </article>
    </section>
  </dialog>
</template>

<script lang="ts" setup>
/** 展示本地 MCP 接入状态和待确认的外部方案，供作者查看步骤、采用或拒绝。 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { Check, Copy, X, ChevronRight } from 'lucide-vue-next'

import { UserIssue } from '@/shared/outcome'
import { useAnimatedDialog } from '@/renderer/src/lib/backdrop-close'
import type { McpHealth } from '@/shared/model'
import { proposalSteps } from '@/shared/action-description'
import { editorFeedback, editorSession, state, commandService } from '@/renderer/src/service/editor'

const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()
const closeDialog = useAnimatedDialog(dialog, () => emit('close'))

const proposals = computed(() => {
  const host = state.value
  if (!host) return []
  const latest = [...host.proposals].reverse()
  const pending = latest.filter((p) => p.status === 'pending')
  const history = latest.filter((p) => p.status !== 'pending').slice(0, 8)
  return [...pending, ...history].map((p) => ({
    ...p,
    steps: proposalSteps(p, host.project),
    stale: p.status === 'pending' && p.revision !== host.project.revision,
  }))
})
const pending = computed(() => proposals.value.filter((p) => p.status === 'pending').length)
const isConfigOpen = ref(!pending.value)
const isCopied = ref(false)
const health = ref<McpHealth>()
const isInstance = ref(false)
const isReusable = computed(() => !!state.value?.runtime.mcpInstanceConfig)
const isThisRun = computed(() => isInstance.value || !isReusable.value)
const config = computed(
  () =>
    (isInstance.value ? state.value?.runtime.mcpInstanceConfig : undefined) ??
    state.value?.runtime.mcpConfig,
)
const changeConfig = ({ isValue }: { isValue: boolean }) => {
  isInstance.value = isValue
  isCopied.value = false
}
const clock = (time: number) => {
  return new Date(time).toLocaleTimeString('zh-CN', { hour12: false })
}
const refresh = async () => {
  try {
    health.value = await window.chiyo.mcpHealth()
  } catch {
    health.value = undefined
  }
}
let monitor: ReturnType<typeof setInterval> | undefined
let resetTimer: ReturnType<typeof setTimeout> | undefined
defineExpose({ dialog })
onBeforeUnmount(() => {
  clearTimeout(resetTimer)
  clearInterval(monitor)
})

const adopt = async ({ id, isAccepted }: { id: string; isAccepted: boolean }): Promise<void> => {
  await commandService.run(async () => {
    editorSession.applyReply(await window.chiyo.proposal({ id, isAdoptionRequested: isAccepted }))
  })
}

const copyConfiguration = async (): Promise<void> => {
  await commandService.run(async () => {
    if (!config.value) {
      throw new UserIssue('连接配置尚未就绪')
    }
    await navigator.clipboard.writeText(config.value)
    editorFeedback.notify(isThisRun.value ? '已复制本次启动的 MCP 配置' : '已复制可复用的 MCP 配置')
    if (dialog.value) {
      isCopied.value = true
      clearTimeout(resetTimer)
      resetTimer = setTimeout(() => {
        isCopied.value = false
      }, 1500)
    }
  })
}

onMounted(() => {
  dialog.value?.showModal()
  void refresh()
  monitor = setInterval(() => void refresh(), 2000)
})
</script>

<style lang="less" scoped>
:where(.view--mcp-dialog) {
  &.mcp-dialog {
    width: min(600px, 92vw);
    max-height: 84vh;
    padding: 20px;
    overflow: auto;
    border: 1px solid #4c4d56;
    border-radius: 10px;
    background: #25262b;
    color: #e7e3e7;

    &::backdrop {
      background: rgb(0 0 0 / 60%);
    }
  }

  .mcp-section {
    margin-top: 14px;
  }

  .mcp-health {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 6px 12px;
    padding: 10px 12px;
    margin-top: 12px;
    border-radius: 7px;
    background: #1c1d21;
    font-size: 12px;
    color: #cbcbd5;

    .emphasis-text {
      font-weight: 600;
      color: #e4e5ef;
    }
  }

  .mcp-switch {
    display: inline-flex;
    gap: 3px;
    padding: 3px;
    margin-top: 8px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: #1c1d21;

    .control-btn {
      min-height: 28px;
      padding: 4px 12px;
      border-color: transparent;
      background: transparent;
      font-size: 12px;
    }

    .control-btn:hover {
      background: #30313a;
    }

    .control-btn[aria-pressed='true'] {
      background: #444552;
      color: #fff;
    }
  }

  .mcp-instructions {
    margin: 8px 0 0;
    font-size: 12px;
    line-height: 1.65;
  }

  .mcp-disclosure {
    padding: 4px 0;
    border-color: transparent;
    background: transparent;
    font-size: 13px;
    font-weight: 600;

    :where(.vector-img, .lucide) {
      transition: transform 0.14s ease;
    }

    &[aria-expanded='true'] :where(.vector-img, .lucide) {
      transform: rotate(90deg);
    }
  }

  .proposal-steps {
    max-height: 24vh;
    padding: 10px 12px 10px 30px;
    margin: 10px 0;
    overflow: auto;
    border-radius: 6px;
    background: #1c1d21;
    font-size: 12px;
    line-height: 1.8;
    overflow-wrap: anywhere;
  }

  .proposal-heading .emphasis-text {
    overflow-wrap: anywhere;
  }

  .proposal .stale {
    color: var(--accent);
  }

  .proposal .tip-text {
    display: block;
    margin-bottom: 8px;
    color: #bebec7;
  }

  .mcp-config {
    max-height: min(200px, 30vh);
    padding: 10px;
    margin: 8px 0 0;
    overflow: auto;
    border: 1px solid var(--line);
    border-radius: 6px;
    background: #1c1d21;
    font-size: 11px;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    user-select: text;
  }
}
</style>
