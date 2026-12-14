import { computed, reactive, ref, shallowRef } from 'vue'
import { letteringValues } from '../../shared/lettering'
import type { Page, Project, ScriptEdit, TextDrafts } from '../../shared/model'
import { reviewKey, sameFields, type ReviewEdit } from './lettering-review'

// The document owns both editors' drafts across tab and page changes.
export const letteringDrafts = reactive(new Map<string, ReviewEdit>())
export const scriptDrafts = reactive(new Map<string, ScriptEdit>())
export const draftCount = computed(() => letteringDrafts.size + scriptDrafts.size)
export const scriptDraftView = shallowRef<{ initialId: string; within?: ReadonlySet<string> }>()
export function openScriptDrafts(current?: string, within?: ReadonlySet<string>) {
  const ids = [...scriptDrafts.keys()].filter((id) => !within || within.has(id))
  if (!ids.length) return
  const initialId = current && ids.includes(current) ? current : ids[0]
  scriptDraftView.value = { initialId, within }
}
export const cacheFailure = ref(false)
export const applyingLettering = ref(false)
function defaults() {
  return {
    open: false,
    find: '',
    replacement: '',
    page: '',
    speaker: '',
    filter: 'all' as 'all' | 'issues' | 'drafts' | 'spacing',
    current: '',
    offset: 0,
    fullPage: false,
  }
}
export const review = reactive(defaults())

export function updateReview(edit: ReviewEdit) {
  const key = reviewKey(edit.pageId, edit.id)
  if (sameFields(edit.before, edit.after)) letteringDrafts.delete(key)
  else letteringDrafts.set(key, edit)
}

export function resetReview() {
  letteringDrafts.clear()
  scriptDrafts.clear()
  scriptDraftView.value = undefined
  cacheFailure.value = false
  Object.assign(review, defaults())
}

export function updateScript(page: Page, text: string) {
  if ((page.story ?? '') === text) {
    scriptDrafts.delete(page.id)
    return
  }
  const before = scriptDrafts.get(page.id)?.before ?? page.story ?? ''
  scriptDrafts.set(page.id, {
    type: 'story.edit',
    pageId: page.id,
    name: page.name,
    before,
    after: text,
  })
}

export function restoreDrafts(project: Project, snapshot: TextDrafts) {
  if (snapshot.projectId !== project.id) return
  const pages = new Map(project.pages.map((p) => [p.id, p]))
  for (const edit of snapshot.scripts) {
    const paper = pages.get(edit.pageId)
    if (!paper || (paper.story ?? '') !== edit.after) scriptDrafts.set(edit.pageId, edit)
  }
  for (const edit of snapshot.lettering) {
    const layer = pages.get(edit.pageId)?.layers.find((l) => l.id === edit.id)
    if (!layer || !sameFields(letteringValues(layer), edit.after)) updateReview(edit)
  }
}
