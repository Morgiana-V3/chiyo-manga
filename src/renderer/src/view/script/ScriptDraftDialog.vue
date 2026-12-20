<template>
  <dialog
    ref="dialog"
    class="view--script-draft-dialog script-drafts dialog-panel"
    aria-label="剧本草稿"
    @keydown.stop
    @cancel.prevent="close()"
  >
    <header class="section-heading-row">
      <BookOpenText :size="18" />
      <h2 class="section-title">{{ scope?.within ? '导出范围内的剧本草稿' : '剧本草稿' }}</h2>
      <Dropdown
        v-if="options.length"
        v-model="id"
        :options="options"
        aria-label="选择待保存剧本"
      />
      <button
        class="icon-button control-btn"
        aria-label="关闭草稿"
        @click="close()"
      >
        <X :size="16" />
      </button>
    </header>
    <main
      v-if="draft"
      class="primary-content"
    >
      <label
        v-if="page"
        class="field-label"
        >当前原稿<textarea
          class="memo-input"
          readonly
          aria-label="当前原稿"
          :value="text"
          placeholder="本页暂无剧本"
        />
      </label>
      <label class="field-label"
        >待保存草稿<textarea
          class="memo-input"
          readonly
          aria-label="待保存草稿"
          :value="draft.after"
          placeholder="清空本页剧本"
        />
      </label>
    </main>
    <p
      class="desc-text"
      role="status"
    >
      <template v-if="feedback">{{ feedback }}</template>
      <template v-else-if="pending === 'drop'">再次点击将删除此页草稿，原稿保持不变。</template>
      <template v-else-if="pending === 'replace'"
        >再次点击将用草稿替换当前剧本。应用后可撤销。</template
      >
      <template v-else-if="!page"
        >原页面已移除。你可以先复制草稿文字，或关闭后撤销删除页面的操作。</template
      >
      <template v-else-if="isConflict">原稿在编辑期间发生了变化，请核对两份内容。</template>
      <template v-else-if="scope?.within"
        >应用只会更新本页剧本。需要改动成页台词时，请回到画布核对或排字。</template
      >
      <template v-else>应用后可撤销。按 Ctrl+S 保存工程时会一并应用草稿。</template>
    </p>
    <footer class="section-footer">
      <button
        class="control-btn"
        :disabled="isBusy"
        @click="discard"
      >
        {{ pending === 'drop' ? '确认放弃' : '放弃此页草稿' }}
      </button>
      <button
        class="control-btn"
        @click="close()"
      >
        关闭
      </button>
      <button
        class="primary control-btn"
        :disabled="isBusy || !page"
        @click="accept"
      >
        {{ pending === 'replace' ? '确认替换原稿' : '应用此页草稿' }}
      </button>
    </footer>
  </dialog>
</template>

<script lang="ts" setup>
/** 查看尚未应用的剧本与排字草稿，供作者返回编辑或决定如何处理。 */
import { computed, onMounted, ref, watch } from 'vue'
import { BookOpenText, X } from 'lucide-vue-next'

import { state, documentService } from '@/renderer/src/service/editor'
import {
  letteringSession,
  isApplyingLettering,
  scriptDrafts,
  scriptDraftView,
} from '@/renderer/src/store/lettering-session'
import { useAnimatedDialog } from '@/renderer/src/lib/backdrop-close'
import Dropdown from '@/renderer/src/component/Dropdown.vue'

const dialog = ref<HTMLDialogElement>()
const close = useAnimatedDialog(dialog, () => {
  letteringSession.closeScriptDrafts()
})
const scope = scriptDraftView.value
const id = ref(scope?.initialId ?? '')
const pending = ref<'drop' | 'replace'>()
const isBusy = computed(() => isApplyingLettering.value || !!state.value?.busy)
const pages = computed(() => new Map(state.value?.project.pages.map((p) => [p.id, p])))
const options = computed(() =>
  [...scriptDrafts.values()]
    .filter((e) => !scope?.within || scope.within.has(e.pageId))
    .map((e) => ({
      value: e.pageId,
      label: pages.value.get(e.pageId)?.name ?? e.name + ' · 已删除',
    })),
)
const draft = computed(() => scriptDrafts.get(id.value))
const page = computed(() => pages.value.get(id.value))
const text = computed(() => page.value?.story ?? '')
const isConflict = computed(() => text.value !== draft.value?.before)
const feedback = ref('')
watch([id, text], () => {
  pending.value = undefined
  feedback.value = ''
})
watch(options, (opts) => {
  if (!opts.length) {
    close()
  } else if (!draft.value) {
    id.value = opts[0].value
  }
})
const discard = () => {
  if (pending.value !== 'drop') {
    pending.value = 'drop'
    return
  }
  letteringSession.discardScript(id.value)
}
const accept = async () => {
  if (!draft.value || !page.value || isBusy.value) return
  if (isConflict.value && pending.value !== 'replace') {
    pending.value = 'replace'
    return
  }
  const edit = { ...draft.value, before: text.value }
  if (
    !(await documentService.applyLettering([], '已应用「' + page.value.name + '」的剧本', [edit]))
  ) {
    feedback.value = '原稿已变化，请重新核对。'
  }
}
onMounted(() => dialog.value?.showModal())
</script>

<style lang="less" scoped>
:where(.view--script-draft-dialog) {
  &.script-drafts {
    width: min(840px, 90vw);
    height: min(580px, 86vh);
    padding: 0;
    border: 1px solid var(--line);
    border-radius: 12px;
    background: var(--surface);
    color: var(--text);
  }

  &.script-drafts[open] {
    display: grid;
    grid-template-rows: auto minmax(0, 1fr) auto auto;
  }

  .section-heading-row,
  .section-footer,
  .primary-content {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 14px 18px;
  }

  .section-heading-row {
    border-bottom: 1px solid var(--line);
  }

  .section-title {
    margin: 0;
    font-size: 16px;
    white-space: nowrap;
  }

  .section-heading-row .icon-button {
    margin-left: auto;
  }

  .primary-content {
    align-items: stretch;
  }

  .field-label {
    display: flex;
    flex-direction: column;
    gap: 9px;
    flex: 1;
    min-width: 0;
    color: var(--text-muted);
  }

  .memo-input {
    flex: 1;
    min-height: 0;
    padding: 14px;
    line-height: 1.8;
    resize: none;
  }

  .desc-text {
    margin: 0 18px 14px;
    color: var(--text-muted);
  }

  .section-footer {
    border-top: 1px solid var(--line);
  }

  .section-footer .control-btn:first-child {
    margin-right: auto;
  }
}
</style>
