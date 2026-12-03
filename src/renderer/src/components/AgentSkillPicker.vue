<script setup lang="ts">
import { useAnimatedDialog } from '../backdrop-close'
import { inject, type Ref, computed, nextTick, ref, watch } from 'vue'
import { Check, ChevronRight, Plus, Search, Settings2, WandSparkles, X } from 'lucide-vue-next'
import { fuzzySearch } from '../board/agent-segments'
import type { WorkspaceSkill } from '../../../shared/workspace-skills'

const props = defineProps<{
  open: boolean
  inline: boolean
  query: string
  skills: WorkspaceSkill[]
  selectedIds: string[]
}>()
const emit = defineEmits<{
  choose: [id: string]
  catalog: [skills: WorkspaceSkill[]]
  imported: [id: string]
  close: []
  focusComposer: []
}>()

const search = ref('')
const field = ref<HTMLInputElement>()
const list = ref<HTMLElement>()
const menu = ref(false)
const index = ref(0)
const dialog = ref<HTMLDialogElement>()
const management = ref(false)
const editing = ref<WorkspaceSkill>()
const draft = ref({ name: '', description: '', prompt: '' })
const error = ref('')
const busy = ref(false)
const options = computed(() =>
  props.skills.filter((skill) => fuzzySearch(search.value, skill.name, skill.description)),
)
const groups = computed(() => [
  { label: '官方', entries: props.skills.filter((skill) => skill.builtin) },
  { label: '自定义', entries: props.skills.filter((skill) => !skill.builtin) },
])

const managementRequest = inject<Ref<number>>('workspace-manage-skills')
if (managementRequest) {
  watch(managementRequest, () => openDialog(true))
}
watch(options, () => {
  index.value = 0
})
watch([() => props.open, () => props.inline], async ([open, inline]) => {
  menu.value = false
  search.value = inline ? props.query : ''
  error.value = ''
  index.value = 0
  if (open && !inline) {
    await nextTick()
    field.value?.focus({ preventScroll: true })
  }
})
watch(
  () => props.query,
  (query) => {
    if (props.inline) {
      search.value = query
    }
  },
)

function canChoose(id: string): boolean {
  return props.selectedIds.includes(id) || props.selectedIds.length < 3
}

function handleKey(event: KeyboardEvent): boolean {
  if (!props.open || event.isComposing || event.keyCode === 229) {
    return false
  }
  if (event.key === 'Enter' && !event.shiftKey) {
    event.stopPropagation()
    event.preventDefault()
    const skill = options.value[index.value]
    if (skill && canChoose(skill.id)) {
      emit('choose', skill.id)
    }
    return true
  }
  if (!['ArrowDown', 'ArrowUp'].includes(event.key) || !options.value.length) {
    return false
  }
  event.stopPropagation()
  event.preventDefault()
  const length = options.value.length
  const step = event.key === 'ArrowUp' ? -1 : 1
  index.value = (index.value + step + length) % length
  list.value?.children[index.value]?.scrollIntoView({ block: 'nearest' })
  return true
}

function edit(skill?: WorkspaceSkill): void {
  editing.value = skill
  draft.value = {
    name: skill?.name ?? '',
    description: skill?.description ?? '',
    prompt: skill?.prompt ?? '',
  }
  error.value = ''
}

function openDialog(manage: boolean): void {
  menu.value = false
  management.value = manage
  edit(manage ? props.skills[0] : undefined)
  dialog.value?.showModal()
  emit('close')
}

const closeDialog = useAnimatedDialog(dialog, () => emit('focusComposer'))

function report(failure: unknown): void {
  error.value =
    failure instanceof Error
      ? failure.message.replace(/^Error invoking remote method '[^']+': Error: /, '')
      : '技能操作失败'
}

async function importSkill(): Promise<void> {
  if (busy.value) {
    return
  }
  busy.value = true
  error.value = ''
  try {
    const result = await window.chiyo.workspaceSkillsImport()
    emit('catalog', result.skills)
    if (result.importedId) {
      emit('imported', result.importedId)
    }
  } catch (failure) {
    report(failure)
  } finally {
    busy.value = false
  }
}

async function save(): Promise<void> {
  if (
    busy.value ||
    editing.value?.builtin ||
    !draft.value.name.trim() ||
    !draft.value.prompt.trim()
  ) {
    return
  }
  busy.value = true
  error.value = ''
  try {
    const skill = await window.chiyo.workspaceSkillsSave({ ...draft.value, id: editing.value?.id })
    emit('catalog', [...props.skills.filter(({ id }) => id !== skill.id), skill])
    if (management.value) {
      edit(skill)
    } else {
      emit('imported', skill.id)
      closeDialog()
    }
  } catch (failure) {
    report(failure)
  } finally {
    busy.value = false
  }
}

async function removeSkill(): Promise<void> {
  const skill = editing.value
  if (
    !skill ||
    skill.builtin ||
    busy.value ||
    !window.confirm('删除技能「' + skill.name + '」？')
  ) {
    return
  }
  busy.value = true
  try {
    const remaining = await window.chiyo.workspaceSkillsDelete(skill.id)
    emit('catalog', remaining)
    edit(remaining.find(({ builtin }) => !builtin) ?? remaining[0])
  } catch (failure) {
    report(failure)
  } finally {
    busy.value = false
  }
}

defineExpose({ handleKey })
</script>

<template>
  <div
    v-if="open"
    class="skill-picker"
    aria-label="选择技能"
  >
    <label class="skill-search">
      <Search :size="15" />
      <span v-if="inline">{{ query || '选择技能' }}</span>
      <input
        v-else
        ref="field"
        v-model="search"
        spellcheck="false"
        type="search"
        placeholder="搜索技能"
        aria-label="搜索技能"
        @keydown="handleKey"
      />
    </label>
    <div
      ref="list"
      class="skill-options"
    >
      <button
        v-for="(skill, optionIndex) in options"
        :key="skill.id"
        type="button"
        class="skill-option"
        :class="{ 'picker-current': optionIndex === index }"
        :aria-pressed="selectedIds.includes(skill.id)"
        :disabled="!canChoose(skill.id)"
        :title="skill.description"
        @pointerdown.prevent
        @click="emit('choose', skill.id)"
      >
        <span class="skill-icon"><WandSparkles :size="15" /></span>
        <span class="skill-option-copy">
          <span class="skill-option-title">
            <strong>{{ skill.name }}</strong
            ><small>{{ skill.builtin ? '官方' : '自定义' }}</small>
          </span>
          <span class="skill-description">{{ skill.description }}</span>
        </span>
        <Check
          v-if="selectedIds.includes(skill.id)"
          class="skill-check"
          :size="15"
        />
      </button>
      <p
        v-if="!options.length"
        class="skill-feedback"
      >
        没有匹配的技能
      </p>
    </div>
    <footer class="skill-actions">
      <div
        class="skill-create-group"
        @mouseenter="menu = true"
        @mouseleave="menu = false"
      >
        <button
          type="button"
          :aria-expanded="menu"
          @click="menu = true"
        >
          <Plus :size="15" />新建技能<ChevronRight
            :size="14"
            class="skill-chevron"
          />
        </button>
        <div
          v-if="menu"
          class="skill-create-menu"
        >
          <button
            type="button"
            @click="openDialog(false)"
          >
            手动创建技能
          </button>
          <button
            type="button"
            :disabled="busy"
            @click="importSkill"
          >
            上传技能文件
          </button>
        </div>
      </div>
      <button
        type="button"
        @click="openDialog(true)"
      >
        <Settings2 :size="15" />管理技能
      </button>
      <p
        v-if="error"
        class="skill-feedback"
        role="alert"
      >
        {{ error }}
      </p>
    </footer>
  </div>

  <Teleport to="body">
    <dialog
      ref="dialog"
      class="skill-dialog"
      :class="{ 'is-management': management }"
      :aria-label="management ? '管理技能' : '新建技能'"
      @keydown.stop
      @cancel.prevent="closeDialog()"
    >
      <header class="skill-dialog-header">
        <strong>{{ management ? '管理技能' : '新建技能' }}</strong>
        <button
          type="button"
          class="icon-button"
          aria-label="关闭技能弹窗"
          @click="closeDialog()"
        >
          <X :size="16" />
        </button>
      </header>
      <div class="skill-dialog-body">
        <nav
          v-if="management"
          class="skill-management"
          aria-label="技能列表"
        >
          <button
            type="button"
            :disabled="busy"
            @click="edit()"
          >
            <Plus :size="15" />新建技能
          </button>
          <section
            v-for="group in groups"
            :key="group.label"
          >
            <h3>{{ group.label }}</h3>
            <button
              v-for="skill in group.entries"
              :key="skill.id"
              type="button"
              :disabled="busy"
              :aria-current="editing?.id === skill.id ? 'true' : undefined"
              @click="edit(skill)"
            >
              {{ skill.name }}
            </button>
          </section>
        </nav>
        <form
          class="skill-fields"
          @submit.prevent="save"
        >
          <label
            >技能名称<input
              v-model="draft.name"
              spellcheck="false"
              maxlength="100"
              required
              :readonly="editing?.builtin"
          /></label>
          <label
            >一句话简介<input
              v-model="draft.description"
              spellcheck="false"
              maxlength="240"
              :readonly="editing?.builtin"
          /></label>
          <label
            >技能指令<textarea
              v-model="draft.prompt"
              spellcheck="false"
              rows="8"
              maxlength="262144"
              required
              :readonly="editing?.builtin"
            />
          </label>
          <p
            v-if="error"
            class="skill-feedback"
            role="alert"
          >
            {{ error }}
          </p>
          <div
            v-if="!editing?.builtin"
            class="skill-dialog-actions"
          >
            <button
              v-if="editing"
              type="button"
              :disabled="busy"
              @click="removeSkill"
            >
              删除技能
            </button>
            <button
              type="submit"
              class="primary"
              :disabled="busy"
            >
              保存技能
            </button>
          </div>
        </form>
      </div>
    </dialog>
  </Teleport>
</template>

<style scoped lang="less">
.skill-picker,
.skill-create-menu {
  background: var(--surface);
  border: 1px solid var(--workspace-line, var(--line));
  border-radius: 12px;
  box-shadow: 0 8px 24px #0006;
}

.skill-picker {
  position: absolute;
  z-index: 3;
  right: 0;
  bottom: calc(100% + 8px);
  left: 0;
  padding: 6px;
}

.skill-search {
  display: flex;
  min-height: 32px;
  flex-direction: row;
  align-items: center;
  gap: 8px;
  margin: 2px 2px 6px;
  padding: 0 8px;
  color: var(--text-muted);
  background: var(--surface-raised);
  border-radius: 7px;
}

.skill-search input {
  width: 100%;
  padding-inline: 0;
  background: transparent;
  border: 0;
}

.skill-options {
  display: grid;
  max-height: min(258px, 37vh);
  overflow: auto;
}

.skill-option,
.skill-actions button,
.skill-management button {
  min-width: 0;
  justify-content: flex-start;
  text-align: left;
  background: transparent;
  border: 0;
}

.skill-option {
  min-height: 44px;
  gap: 8px;
  padding: 5px 7px;
}

.skill-icon {
  display: grid;
  width: 28px;
  height: 28px;
  flex: none;
  place-items: center;
  color: var(--accent);
  background: color-mix(in srgb, var(--accent) 12%, var(--surface-raised));
  border-radius: 7px;
}

.skill-option-copy {
  display: grid;
  flex: 1;
  min-width: 0;
  gap: 1px;
}

.skill-option-title {
  display: flex;
  align-items: center;
  gap: 5px;
}

.skill-option-title strong,
.skill-description,
.skill-management button {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.skill-option-title small {
  flex: none;
  padding: 0 4px;
  color: var(--text-muted);
  background: #ffffff0b;
  border-radius: 4px;
  font-size: 10px;
}

.skill-description {
  color: var(--text-muted);
  font-size: 11px;
}

.skill-check {
  flex: none;
  color: var(--accent);
}

.skill-actions {
  padding-top: 4px;
  margin-top: 4px;
  border-top: 1px solid var(--line);
}

.skill-actions button {
  width: 100%;
}

.skill-create-group {
  position: relative;
}

.skill-chevron {
  margin-left: auto;
}

.skill-create-menu {
  position: absolute;
  right: calc(100% - 2px);
  bottom: 0;
  width: 144px;
  padding: 5px;
}

.skill-feedback {
  margin: 4px 8px;
  color: var(--text-muted);
}

.skill-dialog {
  width: min(430px, calc(100vw - 32px));
  max-height: calc(100vh - 32px);
  padding: 0;
  overflow: auto;
  color: var(--text);
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 12px;
  box-shadow: 0 12px 34px #0008;
}

.skill-dialog.is-management {
  width: min(680px, calc(100vw - 32px));
}

.skill-dialog::backdrop {
  background: #0008;
}

.skill-dialog-header,
.skill-dialog-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.skill-dialog-header {
  padding: 8px 12px;
  border-bottom: 1px solid var(--line);
}

.skill-dialog-body {
  display: flex;
  align-items: flex-start;
}

.skill-management {
  width: min(38%, 184px);
  max-height: 390px;
  flex: none;
  padding: 8px;
  overflow: auto;
}

.skill-management button {
  display: block;
  width: 100%;
}

.skill-management h3 {
  margin: 10px 7px 2px;
  color: var(--text-muted);
  font-size: 11px;
}

.skill-option.picker-current,
.skill-option:hover,
.skill-actions button:hover,
.skill-management button:hover,
.skill-management button[aria-current='true'] {
  background: var(--surface-raised);
}

.skill-fields {
  display: grid;
  min-width: 0;
  flex: 1;
  gap: 10px;
  padding: 12px;
}

.skill-fields label {
  display: grid;
  gap: 4px;
  margin: 0;
}

.skill-fields textarea {
  width: 100%;
}

.skill-dialog-actions {
  justify-content: flex-end;
}
</style>
