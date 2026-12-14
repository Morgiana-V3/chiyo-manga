<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ArrowUpRight, CheckCircle2, ScanText, X } from 'lucide-vue-next'
import type { BookCheck } from '../../../shared/book-checks'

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
  for (const entry of props.issues) counts.set(entry.group, (counts.get(entry.group) ?? 0) + 1)
  return [...counts]
})
const items = computed(() =>
  group.value ? props.issues.filter((issue) => issue.group === group.value) : props.issues,
)
watch(groups, (values) => {
  if (!values.some(([key]) => key === group.value)) group.value = undefined
})
watch(group, () => {
  if (list.value) list.value.scrollTop = 0
})
</script>
<template>
  <section
    class="book-checks"
    aria-label="出稿预检"
  >
    <header>
      <ScanText
        v-if="issues.length || busy"
        :size="16"
      />
      <CheckCircle2
        v-else
        :size="16"
        class="checked"
      />
      <strong>{{ issues.length ? '预检 · ' + issues.length + ' 项提示' : '出稿预检' }}</strong>
      <span
        v-if="busy"
        role="status"
        >{{ busy }}</span
      >
      <span
        v-else-if="!issues.length"
        class="checked"
        >未发现问题</span
      >
      <button
        v-if="collapsible"
        aria-label="收起整话预检"
        class="close"
        @click="emit('close')"
      >
        <X :size="14" />
      </button>
    </header>
    <nav
      v-if="groups.length > 1"
      aria-label="按类型筛选预检结果"
    >
      <button
        type="button"
        :aria-pressed="!group"
        @click="group = undefined"
      >
        全部
      </button>
      <button
        v-for="[kind, count] in groups"
        :key="kind"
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
    >
      <li
        v-for="(issue, i) in items"
        :key="[issue.pageId, issue.layerId, issue.annotationId, issue.label, i].join('/')"
        :class="{ viewing: previewId === issue.pageId }"
      >
        <button
          type="button"
          class="issue"
          :disabled="disabled"
          :data-tooltip="previewId ? '在左侧预览这页' : '回到画布检查'"
          @click="previewId ? emit('preview', issue.pageId) : emit('locate', issue)"
        >
          <strong>{{ issue.folio }}</strong
          ><span>{{ issue.label }}</span>
        </button>
        <button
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

<style scoped lang="less">
.book-checks {
  border: 1px solid var(--line);
  padding: 12px;
  background: var(--surface-sunken);
  border-radius: 9px;
}

header,
nav,
li {
  display: flex;
  align-items: center;
  gap: 8px;
}

header {
  flex-wrap: wrap;
  color: var(--text-muted);

  strong {
    color: var(--text);
  }
}

.checked {
  color: var(--success-text);
}

button {
  min-height: 25px;
  padding: 3px 7px;
  border-color: transparent;
  background: transparent;
  color: var(--text-muted);
}

.close {
  margin-left: auto;
}

nav {
  gap: 4px;
  flex-wrap: wrap;
  margin-top: 8px;

  button[aria-pressed='true'] {
    background: var(--control-hover);
    color: var(--text);
  }
}

ol {
  overflow: auto;
  margin: 8px 0 0;
  max-height: clamp(100px, 21vh, 240px);
  padding: 0;
  list-style: none;
  overscroll-behavior: contain;
}

li {
  border-top: 1px solid var(--line);
  padding: 3px 0;
  border-radius: 3px;

  &:first-child {
    border-top: none;
  }
}

li.viewing {
  background: var(--surface-raised);
}

.issue {
  flex: 1;
  min-width: 0;
  justify-content: flex-start;
  gap: 10px;
  text-align: left;
  line-height: 1.55;

  strong {
    color: var(--text);
    flex-shrink: 0;
    min-width: 36px;
    font-variant-numeric: tabular-nums;
  }

  span {
    overflow-wrap: anywhere;
  }
}
</style>
