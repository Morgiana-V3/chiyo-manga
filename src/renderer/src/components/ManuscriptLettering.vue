<script setup lang="ts">
import { computed, ref } from 'vue'
import { isLayerLocked } from '../../../shared/layers'
import { auditDialogue, letteringValues, pageLettering } from '../../../shared/lettering'
import { lineSnapshot, resolveStoryAnchor, storyLinkIssue } from '../../../shared/story-links'
import { balloonOverflows } from '../../../shared/text-layout'
import type { Action, Page } from '../../../shared/model'
import { layoutBalloonText } from '../balloon-text'
import { error, execute, notifyUndo, state } from '../editor'
import { locateComposition } from '../session'

const props = defineProps<{ pages: Page[] }>()
const find = ref('')
const replacement = ref('')
const showReplacement = ref(false)
type Edit = Extract<Action, { type: 'lettering.edit' }>
const drafts = ref<Record<string, Edit>>({})
const entries = computed(() =>
  props.pages.flatMap((page, index) => {
    const lettering = pageLettering(page)
    const changedOrder = new Set(
      auditDialogue(page.story ?? '', lettering)
        .filter((line) => line.status === '顺序有变')
        .flatMap((line) => line.layerIds),
    )
    const links = new Map(page.storyLinks?.map((link) => [link.targetId, link]))
    let previousOffset = -1
    let previousId: string | undefined
    for (const entry of lettering) {
      const link = links.get(entry.layer.id)
      if (link) {
        const offset = resolveStoryAnchor(page.story ?? '', link.anchor)
        if (offset >= 0 && offset < previousOffset) {
          changedOrder.add(entry.layer.id)
          if (previousId) {
            changedOrder.add(previousId)
          }
        }
        if (offset >= 0) {
          previousOffset = offset
          previousId = entry.layer.id
        }
      }
    }
    return lettering.map((entry) => ({
      ...entry,
      pageId: page.id,
      number: index + 1,
      locked: isLayerLocked(page.layers, entry.layer),
      link: links.get(entry.layer.id),
      canConfirm:
        links.has(entry.layer.id) &&
        resolveStoryAnchor(page.story ?? '', links.get(entry.layer.id)!.anchor) >= 0 &&
        !!storyLinkIssue(page, links.get(entry.layer.id)!),
      issues: [
        entry.layer.kind === 'balloon' && balloonOverflows(entry.layer, layoutBalloonText)
          ? '对白溢出'
          : '',
        changedOrder.has(entry.layer.id) ? '原文顺序有变' : '',
        links.get(entry.layer.id) && storyLinkIssue(page, links.get(entry.layer.id)!),
      ].filter(Boolean),
    }))
  }),
)
const visible = computed(() =>
  entries.value.filter(
    (entry) =>
      !find.value || [...entry.parts, entry.speaker].some((value) => value.includes(find.value)),
  ),
)
const changes = computed(() => {
  const term = find.value
  if (!term) {
    return []
  }
  return visible.value
    .filter((entry) => !entry.locked && entry.parts.some((part) => part.includes(term)))
    .map((entry) => ({
      entry,
      after: entry.parts.map((part) => part.split(term).join(replacement.value)),
    }))
    .filter(({ entry, after }) => entry.parts.some((part, index) => part !== after[index]))
})
type Entry = (typeof entries.value)[number]
function edit(entry: Entry, parts: string[]): Edit {
  const before = letteringValues(entry.layer)
  return {
    type: 'lettering.edit',
    pageId: entry.pageId,
    id: entry.layer.id,
    before,
    after: { ...before, parts },
  }
}
function draft(entry: Entry) {
  return (drafts.value[entry.layer.id] ??= edit(entry, [...entry.parts]))
}
function update(entry: Entry, index: number, event: Event) {
  draft(entry).after.parts[index] = (event.target as HTMLTextAreaElement).value
}
function updateSpeaker(entry: Entry, event: Event) {
  draft(entry).after.speaker = (event.target as HTMLInputElement).value
}
function updateOrder(entry: Entry, event: Event) {
  const value = (event.target as HTMLInputElement).valueAsNumber
  draft(entry).after.order = Number.isFinite(value) ? value : null
}
async function confirmAdaptation(entry: Entry) {
  if (entry.link) {
    await execute(
      {
        type: 'story.link.set',
        pageId: entry.pageId,
        link: {
          ...entry.link,
          mode: 'adapt',
          snapshot: lineSnapshot(entry.layer),
        },
      },
      state.value?.project.revision,
    )
  }
}
async function save(entry: Entry) {
  const id = entry.layer.id
  const change = drafts.value[id]
  if (!change) {
    return
  }
  await execute(change, state.value?.project.revision)
  if (!error.value) {
    delete drafts.value[id]
  }
}
async function replace() {
  const edits = changes.value.map(({ entry, after }) => edit(entry, after))
  if (!edits.length) {
    return
  }
  await execute({ type: 'lettering.batch', edits }, state.value?.project.revision)
  if (!error.value) {
    showReplacement.value = false
    notifyUndo('已修改 ' + edits.length + ' 条成页文字')
  }
}
</script>

<template>
  <section
    class="lettering-panel"
    aria-label="整话台词"
  >
    <header class="lettering-tools">
      <label
        >查找<input
          v-model="find"
          @input="showReplacement = false"
      /></label>
      <label
        >替换为<input
          v-model="replacement"
          @input="showReplacement = false"
      /></label>
      <button
        :disabled="!changes.length || !!Object.keys(drafts).length"
        @click="showReplacement = !showReplacement"
      >
        预览替换
      </button>
    </header>
    <template v-if="showReplacement">
      <ol class="lettering-rows">
        <li
          v-for="{ entry, after } in changes"
          :key="entry.layer.id"
        >
          <strong>P{{ entry.number }} · {{ entry.speaker || entry.kind }}</strong>
          <del>{{ entry.parts.join(' / ') }}</del>
          <ins>{{ after.join(' / ') }}</ins>
        </li>
      </ol>
      <div class="lettering-tools">
        <button
          class="primary"
          :disabled="state?.busy || !changes.length"
          @click="replace"
        >
          替换 {{ changes.length }} 条
        </button>
        <button @click="showReplacement = false">返回校对</button>
      </div>
    </template>
    <template v-else>
      <p v-if="!visible.length">{{ find ? '没有匹配的成页文字' : '正式页上还没有台词或文字' }}</p>
      <ol
        v-else
        class="lettering-rows"
      >
        <li
          v-for="entry in visible"
          :key="entry.layer.id"
        >
          <div class="lettering-tools">
            <button @click="locateComposition(entry.pageId, undefined, entry.layer.id)">
              P{{ entry.number }} · {{ entry.panel?.name ?? '页内' }} ·
              {{ entry.speaker || entry.kind }}
            </button>
            <span v-if="entry.locked">已锁定</span>
            <span
              v-for="issue in entry.issues"
              :key="issue"
              class="lettering-issue"
              >{{ issue }}</span
            >
          </div>
          <textarea
            v-for="(part, index) in entry.parts"
            :key="index"
            :aria-label="'台词 ' + (index + 1)"
            :value="drafts[entry.layer.id]?.after.parts[index] ?? part"
            :readonly="entry.locked"
            rows="2"
            maxlength="10000"
            @input="update(entry, index, $event)"
          />
          <div class="lettering-tools">
            <label v-if="entry.kind === '对白'"
              >说话人<input
                :value="drafts[entry.layer.id]?.after.speaker ?? entry.speaker"
                maxlength="100"
                :readonly="entry.locked"
                @input="updateSpeaker(entry, $event)"
            /></label>
            <label
              >格内读序<input
                type="number"
                min="1"
                max="500"
                :value="
                  drafts[entry.layer.id]
                    ? drafts[entry.layer.id].after.order
                    : entry.layer.readingOrder
                "
                :readonly="entry.locked"
                @input="updateOrder(entry, $event)"
            /></label>
            <button
              v-if="drafts[entry.layer.id]"
              :disabled="state?.busy || entry.locked"
              @click="save(entry)"
            >
              保存台词
            </button>
            <button
              v-if="drafts[entry.layer.id]"
              @click="delete drafts[entry.layer.id]"
            >
              取消修改
            </button>
            <button
              v-if="entry.canConfirm && !drafts[entry.layer.id]"
              :disabled="state?.busy"
              @click="confirmAdaptation(entry)"
            >
              确认改写
            </button>
          </div>
        </li>
      </ol>
    </template>
  </section>
</template>

<style scoped lang="less">
.lettering-panel {
  margin-bottom: 16px;
  padding: 12px;
  border: 1px solid var(--line);
  background: var(--surface);
}

.lettering-tools {
  display: flex;
  flex-wrap: wrap;
  align-items: end;
  gap: 8px;
}

.lettering-rows {
  display: grid;
  gap: 8px;
  max-height: 48vh;
  overflow: auto;
  padding: 0;
  list-style: none;
}

.lettering-rows li {
  display: grid;
  gap: 5px;
  padding: 8px;
  border: 1px solid var(--line);
}

.lettering-rows del,
.lettering-rows ins {
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}

.lettering-issue {
  color: var(--accent);
}
</style>
