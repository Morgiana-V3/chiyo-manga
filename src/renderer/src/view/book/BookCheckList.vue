<template>
  <section
    class="view--book-check-list book-checks content-section"
    aria-label="出稿预检"
  >
    <header class="section-heading-row">
      <ScanText
        v-if="issues.length || busy"
        :size="16"
      />
      <CheckCircle2
        v-else
        :size="16"
        class="checked"
      />
      <strong class="emphasis-text">{{
        issues.length ? '预检 · ' + issues.length + ' 项提示' : '出稿预检'
      }}</strong>
      <span
        v-if="busy"
        class="item-text"
        role="status"
        >{{ busy }}</span
      >
      <span
        v-else-if="!issues.length"
        class="checked item-text"
        >未发现问题</span
      >
      <button
        v-if="collapsible"
        aria-label="收起整话预检"
        class="close control-btn"
        @click="emit('close')"
      >
        <X :size="14" />
      </button>
    </header>
    <nav
      v-if="groups.length > 1"
      class="item-nav"
      aria-label="按类型筛选预检结果"
    >
      <button
        class="control-btn"
        type="button"
        :aria-pressed="!group"
        @click="group = undefined"
      >
        全部
      </button>
      <button
        v-for="[kind, count] in groups"
        :key="kind"
        class="control-btn"
        type="button"
        :aria-pressed="group === kind"
        @click="group = kind"
      >
        {{ kind }} {{ count }}
      </button>
    </nav>
    <ol
      v-if="items.length"
      ref="list"
      class="sequence-list"
    >
      <li
        v-for="(issue, i) in items"
        :key="[issue.pageId, issue.layerId, issue.annotationId, issue.label, i].join('/')"
        class="list-item"
        :class="{ 'is-viewing': previewId === issue.pageId }"
      >
        <button
          type="button"
          class="issue control-btn"
          :disabled="disabled"
          :data-tooltip="previewId ? '在左侧预览这页' : '回到画布检查'"
          @click="openIssue(issue)"
        >
          <strong class="emphasis-text">{{ issue.folio }}</strong
          ><span class="item-text">{{ issue.label }}</span>
        </button>
        <button
          class="control-btn"
          type="button"
          :disabled="disabled"
          :aria-label="'在画布中检查 ' + issue.folio + ' ' + issue.label"
          data-tooltip="在画布中检查"
          @click="emit('locate', issue)"
        >
          <ArrowUpRight :size="14" />
        </button>
      </li>
    </ol>
  </section>
</template>

<script lang="ts" setup>
/** 展示整册出稿前的检查结果，并将问题关联到可返回修改的画页。 */
import { computed, ref, watch } from 'vue'
import { ArrowUpRight, CheckCircle2, ScanText, X } from 'lucide-vue-next'

import type { BookCheck } from '@/shared/book/book-checks'

const props = defineProps<{
  issues: BookCheck[]
  previewId?: string
  disabled?: boolean
  collapsible?: boolean
  busy?: string
}>()
const emit = defineEmits<{
  close: []
  locate: [issue: BookCheck]
  preview: [pageId: string]
}>()
const group = ref<BookCheck['group']>()
const list = ref<HTMLElement>()
const groups = computed(() => {
  const counts = new Map<BookCheck['group'], number>()
  for (const entry of props.issues) {
    counts.set(entry.group, (counts.get(entry.group) ?? 0) + 1)
  }
  return [...counts]
})
const items = computed(() =>
  group.value ? props.issues.filter((issue) => issue.group === group.value) : props.issues,
)
watch(groups, (values) => {
  if (!values.some(([key]) => key === group.value)) {
    group.value = undefined
  }
})
watch(group, () => {
  if (list.value) {
    list.value.scrollTop = 0
  }
})

const openIssue = (issue: BookCheck) => {
  if (props.previewId) return emit('preview', issue.pageId)
  emit('locate', issue)
}
</script>

<style lang="less" scoped>
:where(.view--book-check-list) {
  &.book-checks {
    padding: 12px;
    border: 1px solid var(--line);
    border-radius: 9px;
    background: var(--surface-sunken);
  }

  .section-heading-row,
  .item-nav,
  .list-item {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .section-heading-row {
    flex-wrap: wrap;
    color: var(--text-muted);

    .emphasis-text {
      color: var(--text);
    }
  }

  .checked {
    color: var(--success-text);
  }

  .control-btn {
    min-height: 25px;
    padding: 3px 7px;
    border-color: transparent;
    background: transparent;
    color: var(--text-muted);
  }

  .close {
    margin-left: auto;
  }

  .item-nav {
    flex-wrap: wrap;
    gap: 4px;
    margin-top: 8px;

    .control-btn[aria-pressed='true'] {
      background: var(--control-hover);
      color: var(--text);
    }
  }

  .sequence-list {
    max-height: clamp(100px, 21vh, 240px);
    padding: 0;
    margin: 8px 0 0;
    overflow: auto;
    overscroll-behavior: contain;
    list-style: none;
  }

  .list-item {
    padding: 3px 0;
    border-top: 1px solid var(--line);
    border-radius: 3px;

    &:first-child {
      border-top: none;
    }
  }

  .list-item.is-viewing {
    background: var(--surface-raised);
  }

  .issue {
    justify-content: flex-start;
    gap: 10px;
    flex: 1;
    min-width: 0;
    line-height: 1.55;
    text-align: left;

    .emphasis-text {
      flex-shrink: 0;
      min-width: 36px;
      color: var(--text);
      font-variant-numeric: tabular-nums;
    }

    .item-text {
      overflow-wrap: anywhere;
    }
  }
}
</style>
