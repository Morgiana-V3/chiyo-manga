<script setup lang="ts">
import { useAnimatedDialog } from '../backdrop-close'
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { Check, Copy, X } from 'lucide-vue-next'
import { notice, run, state } from '../editor'

const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()
const closeDialog = useAnimatedDialog(dialog, () => emit('close'))

const copied = ref(false)
let resetTimer: ReturnType<typeof setTimeout> | undefined
defineExpose({ dialog })
onBeforeUnmount(() => clearTimeout(resetTimer))

async function adopt(id: string, accepted: boolean): Promise<void> {
  await run(async () => {
    state.value = await window.chiyo.proposal(id, accepted)
  })
}

async function copyConfiguration(): Promise<void> {
  await run(async () => {
    await navigator.clipboard.writeText(state.value?.runtime.mcpConfig ?? '')
    notice.value = '已复制当前实例的 MCP 配置'
    if (dialog.value) {
      copied.value = true
      clearTimeout(resetTimer)
      resetTimer = setTimeout(() => {
        copied.value = false
      }, 1500)
    }
  })
}

onMounted(() => dialog.value?.showModal())
</script>

<template>
  <dialog
    ref="dialog"
    class="mcp-dialog"
    aria-label="MCP 连接与外部 Agent"
    @cancel.prevent="closeDialog()"
    @keydown.stop
  >
    <header class="section-heading">
      <h2>MCP 外部协作</h2>
      <button @click="closeDialog()">关闭</button>
    </header>
    <p class="muted">
      前台 MCP 服务已就绪。外部 Agent 可通过 stdio 连接正在运行的 Chiyo，与人工共享撤销与画布状态。
    </p>
    <section class="mcp-section">
      <div class="section-heading">
        <h3>连接配置</h3>
        <button @click="copyConfiguration">
          <component
            :is="copied ? Check : Copy"
            :size="14"
          />{{ copied ? '已复制' : '复制 JSON' }}
        </button>
      </div>
      <pre class="mcp-config">{{ state?.runtime.mcpConfig }}</pre>
    </section>
    <section class="mcp-section">
      <h3>
        待处理方案（{{ state?.proposals.filter((p) => p.status === 'pending').length ?? 0 }}）
      </h3>
      <p
        v-if="!state?.proposals.length"
        class="muted"
      >
        暂无外部 Agent 提交的方案。
      </p>
      <article
        v-for="proposal in [...(state?.proposals ?? [])].reverse().slice(0, 8)"
        :key="proposal.id"
        class="proposal"
      >
        <div class="proposal-heading">
          <strong>{{ proposal.title }}</strong>
          <span>{{
            { pending: '待采纳', adopted: '已执行', rejected: '已拒绝' }[proposal.status]
          }}</span>
        </div>
        <p>{{ proposal.reason }}</p>
        <small>{{ proposal.actions.length }} 个步骤 · 版本 {{ proposal.revision }}</small>
        <div
          v-if="proposal.status === 'pending'"
          class="button-row"
        >
          <button
            class="primary"
            :disabled="state?.busy"
            @click="adopt(proposal.id, true)"
          >
            <Check :size="14" />采纳并执行
          </button>
          <button
            :disabled="state?.busy"
            @click="adopt(proposal.id, false)"
          >
            <X :size="14" />拒绝
          </button>
        </div>
      </article>
    </section>
  </dialog>
</template>

<style scoped lang="less">
.mcp-dialog {
  width: min(600px, 92vw);
  max-height: 84vh;
  overflow: auto;
  padding: 20px;
  color: #e7e3e7;
  background: #25262b;
  border: 1px solid #4c4d56;
  border-radius: 10px;

  &::backdrop {
    background: rgb(0 0 0 / 60%);
  }
}

.mcp-section {
  margin-top: 14px;
}

.mcp-config {
  margin: 8px 0 0;
  padding: 10px;
  overflow: auto;
  font-size: 11px;
  background: #1c1d21;
  border: 1px solid var(--line);
  border-radius: 6px;
}
</style>
