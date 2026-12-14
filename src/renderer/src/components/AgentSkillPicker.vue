<script setup lang="ts">
import { useAnimatedDialog } from '../backdrop-close'
import { inject, type Ref, computed, ref, watch } from 'vue'
import { FolderOpen, Plus, Settings2, WandSparkles, X } from 'lucide-vue-next'
import AgentPicker, { type PickerGroup, type PickerItem } from './AgentPicker.vue'
import type { WorkspaceSkill } from '../../../shared/workspace-skills'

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
const management = ref(false)
let creationRange: Range | undefined
const editing = ref<WorkspaceSkill>()
const draft = ref({ name: '', description: '', prompt: '' })
const error = ref('')
const busy = ref(false)
const groups = computed(() => [
  { label: '官方', entries: props.skills.filter((skill) => skill.builtin) },
  { label: '自定义', entries: props.skills.filter((skill) => !skill.builtin) },
])

const managementRequest = inject<Ref<number>>('workspace-manage-skills')
if (managementRequest) {
  watch(managementRequest, () => openDialog(true))
}
watch(
  () => props.open,
  () => {
    error.value = ''
  },
)

const skillGroups = computed<PickerGroup[]>(() => [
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
        disabled: busy.value,
      },
      { id: 'manage', name: '管理技能' },
    ],
  },
])

function choose(item: PickerItem, group: string) {
  if (group !== '技能工具') emit('choose', item.id)
  else if (item.id === 'import') void importSkill()
  else openDialog(item.id === 'manage')
}

function dismiss() {
  emit('close')
  emit('focusComposer')
}
function handleKey(event: KeyboardEvent) {
  return picker.value?.handleKey(event) ?? false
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
  management.value = manage
  creationRange = manage ? undefined : props.replacement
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
  const replacement = props.replacement
  busy.value = true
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
      emit('imported', skill.id, creationRange)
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

defineExpose({
  handleKey,
  activeId: computed(() => picker.value?.activeId),
  listId: computed(() => picker.value?.listId),
})
</script>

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
      class="skill-feedback"
      role="alert"
    >
      {{ error }}
    </p>
  </AgentPicker>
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
.skill-management button {
  display: block;
  width: 100%;
  min-width: 0;
  justify-content: flex-start;
  text-align: left;
  background: transparent;
  border: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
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
  box-shadow: var(--popover-shadow);
}

.skill-dialog.is-management {
  width: min(680px, calc(100vw - 32px));
}

.skill-dialog::backdrop {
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

.skill-management h3 {
  margin: 10px 7px 2px;
  color: var(--text-muted);
  font-size: 11px;
}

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
