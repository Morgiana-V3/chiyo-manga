<template>
  <AgentPicker
    v-if="open"
    :key="query === undefined ? 'toolbar' : 'inline'"
    ref="picker"
    label="搜索技能"
    :groups="skillGroups"
    :inline-query="query"
    :anchor="anchor"
    :button-anchor="buttonAnchor"
    @choose="choose"
    @close="dismiss"
  >
    <p
      v-if="error"
      class="view--agent-skill-picker skill-feedback desc-text"
      role="alert"
    >
      {{ error }}
    </p>
  </AgentPicker>
  <Teleport to="body">
    <dialog
      ref="dialog"
      class="view--agent-skill-picker skill-dialog dialog-panel"
      :class="{ 'is-management': isManagement }"
      :aria-label="isManagement ? '管理技能' : '新建技能'"
      @keydown.stop="saveShortcut($event, save)"
      @cancel.prevent="requestCancel"
    >
      <header class="skill-dialog-header section-heading-row">
        <strong class="emphasis-text">{{ isManagement ? '管理技能' : '新建技能' }}</strong>
        <button
          type="button"
          class="icon-button control-btn"
          aria-label="关闭技能弹窗"
          :disabled="isBusy"
          @click="edits.dismiss()"
        >
          <X :size="16" />
        </button>
      </header>
      <div class="skill-dialog-body">
        <nav
          v-if="isManagement"
          class="skill-management"
          aria-label="技能列表"
        >
          <button
            class="control-btn"
            type="button"
            :disabled="isBusy"
            :aria-current="!editing ? 'true' : undefined"
            @click="select()"
          >
            <Plus :size="15" />新建技能
          </button>
          <section
            v-for="group in groups"
            :key="group.label"
            class="content-section"
          >
            <h3 class="subsection-title">{{ group.label }}</h3>
            <button
              v-for="skill in group.entries"
              :key="skill.id"
              class="control-btn"
              type="button"
              :disabled="isBusy"
              :aria-current="editing?.id === skill.id ? 'true' : undefined"
              :title="skill.name"
              @click="select(skill)"
            >
              {{ skill.name }}
            </button>
          </section>
        </nav>
        <form
          class="skill-fields"
          :aria-busy="isBusy"
          @submit.prevent="save"
        >
          <p
            v-if="editing?.builtin"
            class="read-only-hint desc-text"
          >
            官方技能只读，可复制指令后新建技能。
          </p>
          <label class="field-label"
            >技能名称<input
              ref="nameField"
              v-model="draft.name"
              class="field-input"
              spellcheck="false"
              maxlength="100"
              required
              :readonly="editing?.builtin || isBusy"
          /></label>
          <label class="field-label"
            >一句话简介<input
              v-model="draft.description"
              class="field-input"
              spellcheck="false"
              maxlength="240"
              :readonly="editing?.builtin || isBusy"
          /></label>
          <label class="field-label"
            >技能指令<textarea
              ref="promptField"
              v-model="draft.prompt"
              class="memo-input"
              spellcheck="false"
              rows="8"
              maxlength="262144"
              required
              :readonly="editing?.builtin || isBusy"
            />
          </label>
          <p
            v-if="error"
            class="skill-feedback desc-text"
            role="alert"
          >
            {{ error }}
          </p>
          <div
            v-if="!editing?.builtin"
            class="skill-dialog-actions"
          >
            <span
              v-if="isSaved"
              class="saved item-text"
              role="status"
              >已保存</span
            >
            <button
              v-if="editing"
              type="button"
              :disabled="isBusy"
              class="remove-skill control-btn"
              @click="confirmRemoval"
            >
              删除技能
            </button>
            <button
              type="submit"
              class="primary control-btn"
              :data-tooltip="saveTitle"
              data-shortcut="Ctrl+S"
              aria-keyshortcuts="Control+S"
              :disabled="isBusy || isSaved || isInvalidName || isInvalidPrompt"
            >
              {{ isBusy ? '处理中…' : '保存技能' }}
            </button>
          </div>
        </form>
      </div>
    </dialog>
  </Teleport>
</template>

<script lang="ts" setup>
/** 展示内置和自定义技能，提供导入、修改与删除入口。 */
import { inject, type Ref, computed, ref, watch, nextTick } from 'vue'
import { FolderOpen, Plus, Settings2, WandSparkles, X } from 'lucide-vue-next'

import { outcome } from '@/shared/outcome'
import { createCancelHandler, useAnimatedDialog } from '@/renderer/src/lib/backdrop-close'
import { editorFeedback, confirmation } from '@/renderer/src/service/editor'
import { saveShortcut, useDialogDraft } from '@/renderer/src/hook/workspace'
import type { WorkspaceSkill } from '@/shared/agent/workspace-skills'
import {
  AgentPicker,
  type AgentPickerGroup,
  type AgentPickerItem,
} from '@/renderer/src/view/agent/AgentPicker'

const props = defineProps<{
  open: boolean
  query?: string
  buttonAnchor?: HTMLElement
  anchor?: Range
  replacement?: Range
  skills: WorkspaceSkill[]
  selectedIds: string[]
}>()
const emit = defineEmits<{
  choose: [id: string]
  catalog: [skills: WorkspaceSkill[]]
  imported: [id: string, replacement?: Range]
  close: []
  focusComposer: []
}>()

const picker = ref<InstanceType<typeof AgentPicker>>()
const dialog = ref<HTMLDialogElement>()
const isManagement = ref(false)
let creationRange: Range | undefined
const editing = ref<WorkspaceSkill>()
const draft = ref({ name: '', description: '', prompt: '' })
const error = ref('')
const isBusy = ref(false)
const nameField = ref<HTMLInputElement>()
const promptField = ref<HTMLTextAreaElement>()
const isSaved = ref(false)
const isInvalidName = computed(() => !draft.value.name.trim())
const isInvalidPrompt = computed(() => !draft.value.prompt.trim())
const saveTitle = computed(() => {
  if (isInvalidName.value) return '请填写技能名称'
  return isInvalidPrompt.value ? '请填写技能指令' : '保存技能'
})
watch(
  draft,
  () => {
    isSaved.value = false
  },
  { deep: true, flush: 'sync' },
)
const groups = computed(() => [
  { label: '官方', entries: props.skills.filter((skill) => skill.builtin) },
  { label: '自定义', entries: props.skills.filter((skill) => !skill.builtin) },
])

const managementRequest = inject<Ref<number>>('workspace-manage-skills')

const edit = (skill?: WorkspaceSkill): void => {
  editing.value = skill
  draft.value = {
    name: skill?.name ?? '',
    description: skill?.description ?? '',
    prompt: skill?.prompt ?? '',
  }
  error.value = ''
  edits.markSaved()
}

const openDialog = ({ isManagementMode }: { isManagementMode: boolean }): void => {
  isManagement.value = isManagementMode
  creationRange = isManagementMode ? undefined : props.replacement
  edit(isManagementMode ? props.skills[0] : undefined)
  dialog.value?.showModal()
  emit('close')
  if (!isManagementMode) {
    void nextTick(() => nameField.value?.focus())
  }
}

if (managementRequest) {
  watch(managementRequest, () => openDialog({ isManagementMode: true }))
}
watch(
  () => props.open,
  () => {
    error.value = ''
  },
)

const skillGroups = computed<AgentPickerGroup[]>(() => [
  ...groups.value.map((group) => ({
    label: group.label + '技能',
    icon: group.label === '官方' ? WandSparkles : FolderOpen,
    empty: '还没有自定义技能',
    items: group.entries.map((skill) => ({
      id: skill.id,
      name: skill.name,
      detail: skill.description,
      selected: props.selectedIds.includes(skill.id),
      disabled: props.selectedIds.length >= 3 && !props.selectedIds.includes(skill.id),
    })),
  })),
  {
    label: '技能工具',
    icon: Settings2,
    items: [
      { id: 'create', name: '手动创建技能' },
      {
        id: 'import',
        name: '上传技能文件',
        detail: '从 Markdown 或文本文件导入',
        disabled: isBusy.value,
      },
      { id: 'manage', name: '管理技能' },
    ],
  },
])

const choose = (item: AgentPickerItem, group: string) => {
  if (group !== '技能工具') {
    emit('choose', item.id)
  } else if (item.id === 'import') {
    void importSkill()
  } else {
    openDialog({ isManagementMode: item.id === 'manage' })
  }
}

const dismiss = () => {
  emit('close')
  emit('focusComposer')
}
const handleKey = (event: KeyboardEvent) => {
  return picker.value?.handleKey(event) ?? false
}

const select = (skill?: WorkspaceSkill) => {
  if (isBusy.value || editing.value?.id === skill?.id) return
  edits.guard(() => {
    edit(skill)
    if (!skill) {
      void nextTick(() => nameField.value?.focus())
    }
  })
}

const closeDialog = useAnimatedDialog(dialog, () => emit('focusComposer'))

const edits = useDialogDraft('技能', () => draft.value, closeDialog)

const report = (failure: unknown): void => {
  error.value = outcome.fromIssue(failure, '技能操作失败').message
}

const importSkill = async (): Promise<void> => {
  if (isBusy.value) {
    return
  }
  const replacement = props.replacement
  isBusy.value = true
  error.value = ''
  try {
    const result = await window.chiyo.workspaceSkillsImport()
    emit('catalog', result.skills)
    if (result.importedId) {
      emit('imported', result.importedId, replacement)
    }
  } catch (failure) {
    report(failure)
  } finally {
    isBusy.value = false
  }
}

const save = async (): Promise<void> => {
  if (isBusy.value || editing.value?.builtin || isSaved.value) return
  if (isInvalidName.value || isInvalidPrompt.value) {
    const field = isInvalidName.value ? nameField.value : promptField.value
    field?.focus()
    return
  }
  isBusy.value = true
  error.value = ''
  try {
    const skill = await window.chiyo.workspaceSkillsSave({ ...draft.value, id: editing.value?.id })
    const skills = editing.value
      ? props.skills.map((item) => (item.id === skill.id ? skill : item))
      : [...props.skills, skill]
    emit('catalog', skills)
    if (isManagement.value) {
      edit(skill)
      isSaved.value = true
      await nextTick()
      dialog.value?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' })
    } else {
      emit('imported', skill.id, creationRange)
      closeDialog()
    }
  } catch (failure) {
    report(failure)
  } finally {
    isBusy.value = false
  }
}

const confirmRemoval = () => {
  const skill = editing.value
  if (!skill || skill.builtin || isBusy.value || confirmation.value) return
  editorFeedback.requestConfirmation({
    title: '删除技能？',
    message: '「' + skill.name + '」和本次未保存的修改将一并删除。删除后无法恢复。',
    action: '删除技能',
    confirm: () => void removeSkill(skill),
  })
}

const removeSkill = async (skill: WorkspaceSkill): Promise<void> => {
  if (skill.id !== editing.value?.id || isBusy.value) return
  isBusy.value = true
  try {
    const remaining = await window.chiyo.workspaceSkillsDelete(skill.id)
    emit('catalog', remaining)
    edit(remaining.find(({ builtin }) => !builtin) ?? remaining[0])
  } catch (failure) {
    report(failure)
  } finally {
    isBusy.value = false
  }
}

defineExpose({
  handleKey,
  activeId: computed(() => picker.value?.activeId),
  listId: computed(() => picker.value?.listId),
})

const requestCancel = createCancelHandler(isBusy, edits.dismiss)
</script>

<style lang="less" scoped>
:where(.view--agent-skill-picker) {
  .skill-management .control-btn {
    display: block;
    justify-content: flex-start;
    width: 100%;
    min-width: 0;
    overflow: hidden;
    border: 0;
    background: transparent;
    text-align: left;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  &.skill-feedback,
  .skill-feedback {
    margin: 4px 8px;
    color: var(--text-muted);
  }

  &.skill-dialog {
    width: min(430px, calc(100vw - 32px));
    max-height: calc(100vh - 32px);
    padding: 0;
    overflow: auto;
    border: 1px solid var(--line);
    border-radius: 12px;
    background: var(--surface);
    box-shadow: var(--popover-shadow);
    color: var(--text);
  }

  &.skill-dialog.is-management {
    width: min(680px, calc(100vw - 32px));
  }

  &.skill-dialog::backdrop {
    background: rgb(16 16 20 / 42%);
  }

  .skill-dialog-header,
  .skill-dialog-actions {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .skill-dialog-header {
    position: sticky;
    z-index: 1;
    top: 0;
    padding: 8px 12px;
    border-bottom: 1px solid var(--line);
    background: var(--surface);
  }

  .skill-dialog-body {
    display: flex;
    align-items: flex-start;
  }

  .skill-management {
    flex: none;
    width: min(38%, 184px);
    max-height: min(390px, calc(100vh - 84px));
    padding: 8px;
    overflow: auto;
  }

  .skill-management .subsection-title {
    margin: 10px 7px 2px;
    font-size: 11px;
    color: var(--text-muted);
  }

  .skill-management .control-btn:hover:enabled {
    background: var(--surface-raised);
  }

  .skill-management .control-btn[aria-current='true'] {
    background: var(--accent-soft);
    color: var(--accent);
  }

  .read-only-hint {
    margin: 0;
    font-size: 12px;
    color: var(--text-muted);
  }

  .skill-fields {
    display: grid;
    gap: 10px;
    flex: 1;
    min-width: 0;
    padding: 12px;
  }

  .skill-fields .field-label {
    display: grid;
    gap: 4px;
    margin: 0;
  }

  .skill-fields .memo-input {
    width: 100%;
    min-height: 84px;
    max-height: 36vh;
    line-height: 1.55;
    resize: vertical;
  }

  .skill-dialog-actions {
    position: sticky;
    bottom: 0;
    justify-content: flex-end;
    padding: 5px 0;
    background: var(--surface);
  }

  .saved {
    margin-right: auto;
    color: var(--success-text);
  }

  .remove-skill {
    background: transparent;
    color: var(--danger-text);
  }

  .remove-skill:hover:enabled {
    background: var(--danger-surface);
  }
}
</style>
