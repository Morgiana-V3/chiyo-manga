<script setup lang="ts">
import { Download, X } from 'lucide-vue-next'
import { computed, onMounted, ref, watch } from 'vue'
import { publicationPages } from '../../../shared/model'
import { bookChapters, folioLabel, manuscriptRange } from '../../../shared/book-spreads'
import {
  defaultPrintSettings,
  printProject,
  needsColorCheck,
  manuscriptExportSettings,
  pressGeometry,
  printSettings,
  type ManuscriptExportSettings,
  type PressGeometry,
} from '../../../shared/print-edition'
import { colorStats, residualCount } from '../../../shared/gray-edition'
import { checkManuscript, type BookCheck } from '../../../shared/book-checks'
import { renderWorkspacePage } from '../print-page'
import { ensureFont } from '../font-loader'
import { layoutBalloonText } from '../balloon-text'
import { useAnimatedDialog } from '../backdrop-close'
import { applyLettering, error, notice, run, state } from '../editor'
import {
  applyingLettering,
  letteringDrafts,
  openScriptDrafts,
  scriptDrafts,
} from '../lettering-session'
import { locateComposition } from '../session'
import BookCheckList from './BookCheckList.vue'
import ExportProof from './ExportProof.vue'
import SocialProof from './SocialProof.vue'
import SocialExportOptions from './SocialExportOptions.vue'
import { planSocial, socialPreset, type SocialPlan } from '../../../shared/social-edition'

const props = defineProps<{ format: 'cbz' | 'pdf' | 'html' | 'social' }>()
const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()
const closeDialog = useAnimatedDialog(dialog, () => emit('close'))
const project = computed(() => state.value?.project)
const pages = computed(() => (project.value ? publicationPages(project.value) : []))
const total = computed(() => pages.value.at(-1)?.end ?? 0)
const activeSheet = computed(() =>
  pages.value.find(({ page }) => page.id === project.value?.activePageId),
)
const presetKey = 'chiyo.manuscript-export-preset'
function savedPreset() {
  try {
    return printSettings.parse(JSON.parse(localStorage.getItem(presetKey) ?? 'null'))
  } catch {
    return { ...defaultPrintSettings }
  }
}
const settings = ref<ManuscriptExportSettings>({
  format: props.format,
  first: 1,
  last: total.value,
  gray: true,
  artOnly: false,
  name: project.value?.name ?? '',
  print: { doubleSpread: true, ...savedPreset() },
})
const proofProject = computed(
  () => project.value && printProject(project.value, settings.value.artOnly),
)
const range = computed(() =>
  manuscriptRange(
    proofProject.value ? publicationPages(proofProject.value) : [],
    settings.value.first,
    settings.value.last,
  ),
)
const sheets = computed(() => range.value?.sheets ?? [])
const chapterMarks = computed(() => bookChapters(sheets.value, project.value?.binding))
const hasCover = computed(
  () => bookChapters(pages.value, project.value?.binding)[0]?.kind === 'cover',
)
const social = ref(socialPreset())
const isSocial = computed(() => settings.value.format === 'social')
const included = computed(() => new Set(sheets.value.map(({ page }) => page.id)))
const drafts = computed(() =>
  [...letteringDrafts.values()].filter((edit) => included.value.has(edit.pageId)),
)
const scriptCount = computed(
  () => sheets.value.filter(({ page }) => scriptDrafts.has(page.id)).length,
)
const previewId = ref(activeSheet.value?.page.id ?? '')
const inspected = ref(false)
const exporting = ref(false)
const busy = computed(() => exporting.value || applyingLettering.value || !!state.value?.busy)
const grayWarnings = ref<BookCheck[]>([])
const grayProgress = ref('')
const grayFailure = ref('')
const sheetKey = computed(() => [...included.value].join('/'))

watch(
  sheetKey,
  () => {
    if (!included.value.has(previewId.value)) previewId.value = sheets.value[0]?.page.id ?? ''
  },
  { immediate: true },
)
function setRange(current = false) {
  const target = current ? activeSheet.value : undefined
  settings.value.first = target?.start ?? 1
  settings.value.last = target?.end ?? total.value
  if (target) previewId.value = target.page.id
}

watch(
  [
    () => settings.value.gray,
    () => settings.value.artOnly,
    sheetKey,
    () => project.value?.revision,
    () => project.value?.id,
  ],
  async ([gray], _, onCleanup) => {
    let canceled = false
    onCleanup(() => {
      canceled = true
    })
    grayWarnings.value = []
    grayFailure.value = ''
    grayProgress.value = ''
    if (!gray || !sheets.value.length) return
    const batch = sheets.value.filter(({ page }) => needsColorCheck(page))
    try {
      for (const [index, { page, start, end }] of batch.entries()) {
        const folio = folioLabel(start, end)
        grayProgress.value = `检查残色 · ${folio} · ${index + 1}/${batch.length}`
        const url = await renderWorkspacePage([page], page.id)
        if (canceled) return
        const image = new Image()
        image.src = url
        await image.decode()
        if (canceled) return
        const canvas = new OffscreenCanvas(page.width, page.height)
        const context = canvas.getContext('2d', { willReadFrequently: true })!
        context.drawImage(image, 0, 0)
        const count = residualCount(
          colorStats(context.getImageData(0, 0, page.width, page.height).data),
          0,
        )
        canvas.width = 0
        if (count)
          grayWarnings.value.push({
            group: '出稿',
            pageId: page.id,
            folio,
            label: `原稿有 ${count.toLocaleString()} 个非纯灰像素，导出时转为灰度`,
          })
      }
    } catch (cause) {
      if (!canceled) grayFailure.value = '残色预检失败，' + String(cause)
    } finally {
      if (!canceled) grayProgress.value = ''
    }
  },
  { immediate: true },
)
const checked = computed(() => {
  const selection = range.value
  if (!selection) return { message: `请填写 1 至 ${total.value} 的页码，结束页不能小于起始页` }
  const options = manuscriptExportSettings.safeParse({
    ...settings.value,
    social: isSocial.value ? social.value : undefined,
    includeChapters: !!chapterMarks.value.length && settings.value.includeChapters,
    first: selection.first,
    last: selection.last,
    print: settings.value.format === 'pdf' ? settings.value.print : defaultPrintSettings,
  })
  if (!options.success)
    return {
      message: isSocial.value ? '请检查文件名、图片尺寸和分组参数' : '请检查文件名和出稿参数',
    }
  let socialPlan: SocialPlan | undefined
  if (options.data.format === 'social' && options.data.social) {
    try {
      socialPlan = planSocial(selection.sheets, options.data.social)
    } catch (cause) {
      return { message: cause instanceof Error ? cause.message : String(cause) }
    }
  }
  const geometries = new Map<string, PressGeometry>()
  if (options.data.format === 'pdf' || options.data.format === 'reader') {
    for (const { page, start, end } of selection.sheets) {
      try {
        geometries.set(page.id, pressGeometry({ ...page, ink: null }, options.data.print))
      } catch (cause) {
        return {
          message:
            folioLabel(start, end) +
            ' · ' +
            (cause instanceof Error ? cause.message : String(cause)),
        }
      }
    }
  }
  return { options: options.data, geometries, socialPlan }
})
const issues = computed(() => {
  if (!proofProject.value || !inspected.value || !range.value) return []
  return checkManuscript(
    proofProject.value,
    layoutBalloonText,
    included.value,
    checked.value.geometries,
  )
})
async function inspect() {
  await run(async () => {
    await Promise.all((project.value?.fonts ?? []).map(ensureFont))
    inspected.value = true
  })
}
function savePreset() {
  if (!checked.value.options) return
  try {
    localStorage.setItem(presetKey, JSON.stringify(checked.value.options.print))
    notice.value = '已保存印刷预设'
  } catch {
    error.value = '本地预设保存失败，当前参数仍可用于导出'
  }
}
async function exportPages() {
  const options = checked.value.options
  const current = project.value
  if (!current || !options || busy.value || grayProgress.value || grayFailure.value) return
  if (
    document.activeElement instanceof HTMLElement &&
    dialog.value?.contains(document.activeElement)
  )
    document.activeElement.blur()
  window.chiyo.setEditing(false)
  exporting.value = true
  try {
    await run(async () => {
      const path = await window.chiyo.exportManuscript(current.id, current.revision, options)
      if (path) {
        notice.value = '已导出：' + path
        closeDialog()
      }
    })
  } finally {
    exporting.value = false
  }
}
function locate(issue: BookCheck) {
  closeDialog()
  void locateComposition(issue.pageId, issue.annotationId, issue.layerId)
}
onMounted(() => {
  dialog.value?.showModal()
  void inspect()
})
</script>

<template>
  <dialog
    ref="dialog"
    class="manuscript-export"
    aria-label="导出书稿"
    @cancel.prevent="!exporting && closeDialog()"
    @keydown.stop
  >
    <header class="export-heading">
      <h2><Download :size="17" />导出书稿</h2>
      <button
        class="icon-button"
        aria-label="关闭导出窗口"
        :disabled="exporting"
        @click="closeDialog()"
      >
        <X :size="16" />
      </button>
    </header>
    <form @submit.prevent="exportPages">
      <SocialProof
        v-if="isSocial"
        v-model="previewId"
        :sheets="sheets"
        :plan="checked.socialPlan"
        :gray="settings.gray"
        :disabled="busy"
        :has-cover="hasCover"
      />
      <ExportProof
        v-else
        :key="Number(settings.artOnly)"
        v-model="previewId"
        :sheets="sheets"
        :press="checked.geometries?.get(previewId)"
        :gray="settings.gray"
        :marks="settings.format === 'pdf' && settings.print.marks"
        :disabled="busy"
      />
      <div class="export-options">
        <fieldset :disabled="busy">
          <div class="file-settings">
            <label
              >文件名<input
                v-model="settings.name"
                maxlength="150"
            /></label>
            <label
              >格式<select v-model="settings.format">
                <option value="cbz">漫画 CBZ</option>
                <option value="reader">阅读 PDF</option>
                <option value="html">离线试读 HTML</option>
                <option value="social">长图与图集 ZIP</option>
                <option value="pdf">印刷 PDF</option>
              </select></label
            >
          </div>
          <div class="range-heading">
            <strong>书稿范围</strong>
            <button
              type="button"
              :aria-pressed="settings.first === 1 && settings.last === total"
              @click="setRange()"
            >
              全部 {{ total }} 页
            </button>
            <button
              v-if="activeSheet"
              type="button"
              @click="setRange(true)"
            >
              当前页 · {{ folioLabel(activeSheet.start, activeSheet.end) }}
            </button>
          </div>
          <div class="range-options">
            <label
              >起始页<input
                v-model.number="settings.first"
                type="number"
                min="1"
                :max="total"
                required
            /></label>
            <label
              >结束页<input
                v-model.number="settings.last"
                type="number"
                min="1"
                :max="total"
                required
            /></label>
            <label
              ><input
                v-model="settings.gray"
                type="checkbox"
              />输出灰度</label
            >
            <label title="隐藏可编辑的气泡、旁白和拟声字，保留画稿本身的文字"
              ><input
                v-model="settings.artOnly"
                type="checkbox"
              />无字稿</label
            >
          </div>
          <SocialExportOptions
            v-if="isSocial"
            v-model="social"
            :sheets="sheets"
            :plan="checked.socialPlan"
            :has-cover="hasCover"
            :disabled="busy"
          />
          <div
            v-if="settings.format === 'html'"
            class="offline-options"
          >
            <template v-if="!settings.artOnly">
              <label
                v-if="chapterMarks.length"
                title="公开所选页的章节名。标记为试读封面的首页不计入正文页码。"
              >
                <input
                  v-model="settings.includeChapters"
                  type="checkbox"
                />附带章节目录</label
              >
              <label
                ><input
                  v-model="settings.includeArt"
                  type="checkbox"
                />附带无字切换</label
              >
              <label title="将画格名称、画面说明和技法名称公开给读者"
                ><input
                  v-model="settings.includeNotes"
                  type="checkbox"
                />附带分镜说明</label
              >
            </template>
            <p>
              单个文件，浏览器即可离线阅读。{{ settings.artOnly ? '仅含无字稿。' : ''
              }}{{
                !settings.artOnly && settings.includeNotes
                  ? '读者可以查看画格名称、画面说明和技法名称。'
                  : '不包含剧本和分镜说明。'
              }}{{ !settings.artOnly && settings.includeArt ? '附带无字稿会增大文件。' : '' }}
            </p>
          </div>
          <p
            v-if="range?.expanded"
            class="spread-message"
            role="status"
          >
            已包含完整跨页，将导出 {{ range.label }}
          </p>
          <div
            v-if="settings.format === 'pdf'"
            class="export-settings"
          >
            <label
              >纸张<select v-model="settings.print.paper">
                <option value="native">沿用原稿</option>
                <option value="uniform">统一净裁尺寸</option>
              </select></label
            >
            <template v-if="settings.print.paper === 'uniform'">
              <label
                >单页净裁宽 · mm<input
                  v-model.number="settings.print.width"
                  type="number"
                  min="10"
                  max="1500"
                  step="0.1"
                  required
              /></label>
              <label
                >净裁高 · mm<input
                  v-model.number="settings.print.height"
                  type="number"
                  min="10"
                  max="1500"
                  step="0.1"
                  required
              /></label>
              <label
                >放置方式<select v-model="settings.print.fit">
                  <option value="inside">页内留白</option>
                  <option value="contain">完整适配</option>
                  <option value="cover">铺满出血区</option>
                </select></label
              >
              <label v-if="settings.print.fit === 'inside'"
                >页内留白 · mm<input
                  v-model.number="settings.print.inset"
                  type="number"
                  min="0"
                  max="100"
                  step="0.1"
                  required
              /></label>
              <label
                v-if="sheets.some(({ page }) => page.spread)"
                class="spread-option"
              >
                <input
                  v-model="settings.print.doubleSpread"
                  type="checkbox"
                />跨页用双倍净裁宽
              </label>
            </template>
            <label
              >四边出血 · mm<input
                v-model.number="settings.print.bleed"
                type="number"
                min="0"
                max="20"
                step="0.1"
                required
            /></label>
            <label
              ><input
                v-model="settings.print.marks"
                type="checkbox"
              />添加裁切标记</label
            >
            <button
              type="button"
              :disabled="!checked.options"
              @click="savePreset"
            >
              保存印刷预设
            </button>
          </div>
        </fieldset>
        <div
          v-if="scriptCount && !settings.artOnly"
          class="draft-warning"
        >
          <span>范围内有 {{ scriptCount }} 张原稿留有剧本草稿，导出只使用纸面上的文字。</span>
          <button
            type="button"
            :disabled="busy"
            @click="openScriptDrafts(previewId, included)"
          >
            对照剧本草稿
          </button>
        </div>
        <div
          v-if="drafts.length && !settings.artOnly"
          class="draft-warning"
        >
          <span>所选范围有 {{ drafts.length }} 条校对草稿，导出使用已应用的台词。</span>
          <button
            type="button"
            :disabled="busy"
            @click="applyLettering(drafts)"
          >
            应用并刷新
          </button>
        </div>
        <p
          v-if="checked.message || grayFailure || error"
          role="alert"
        >
          {{ checked.message || grayFailure || error }}
        </p>
        <BookCheckList
          v-if="inspected && range"
          :issues="[...issues, ...grayWarnings]"
          :disabled="busy"
          :preview-id="previewId"
          :busy="grayProgress"
          @locate="locate"
          @preview="previewId = $event"
        />
      </div>
      <footer class="export-footer">
        <span
          v-if="range"
          class="range-summary"
        >
          <strong>{{ range.label }}</strong> · {{ range.end - range.start + 1 }} 页 ·
          <template v-if="checked.socialPlan">
            {{ checked.socialPlan.images.length }} 张 PNG
            <template v-if="checked.socialPlan.groups > 1">
              · {{ checked.socialPlan.groups }} 组</template
            >
          </template>
          <template v-else>{{ sheets.length }} 张原稿</template>
        </span>
        <button
          type="button"
          :disabled="exporting"
          @click="closeDialog()"
        >
          取消
        </button>
        <button
          type="submit"
          class="primary"
          :disabled="!checked.options || busy || !!grayProgress || !!grayFailure"
        >
          {{
            exporting
              ? '正在导出…'
              : isSocial
                ? '导出 ZIP'
                : '导出 ' + (settings.format === 'reader' ? 'PDF' : settings.format.toUpperCase())
          }}
        </button>
      </footer>
    </form>
  </dialog>
</template>

<style scoped lang="less">
.manuscript-export {
  width: min(1080px, 94vw);
  height: min(740px, 92vh);
  overflow: hidden;
  padding: 0;
  color: var(--text);
  background: var(--surface);
  border: 1px solid var(--line-strong);
  border-radius: 13px;
}

.manuscript-export::backdrop {
  background: rgb(0 0 0 / 60%);
}

.export-heading,
.export-heading h2,
.export-footer,
.range-heading,
.draft-warning {
  display: flex;
  align-items: center;
  gap: 8px;
}

.export-heading {
  justify-content: space-between;
  height: 58px;
  padding: 0 20px;
  border-bottom: 1px solid var(--line);
}

.export-heading h2 {
  margin: 0;
  font-size: 16px;
}

form {
  display: grid;
  grid-template-columns: minmax(310px, 43%) minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr) auto;
  height: calc(100% - 58px);
}

.export-options {
  padding: 20px;
  overflow: auto;
  min-height: 0;
}

fieldset {
  padding: 0;
  border: 0;
  margin: 0;
  min-width: 0;
}

.file-settings,
.range-options,
.export-settings {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  align-items: end;
  gap: 14px;
  margin-bottom: 20px;
}

.range-options {
  grid-template-columns: repeat(2, minmax(0, 1fr)) auto auto;
  gap: 10px;
}

.file-settings {
  grid-template-columns: minmax(0, 1fr) minmax(120px, 34%);
}

.range-heading {
  margin: 0 0 10px;

  > strong {
    margin-right: auto;
  }

  button {
    font-size: 12px;
    padding: 3px 8px;
    min-height: 26px;
  }

  button[aria-pressed='true'] {
    background: var(--control-hover);
    border-color: var(--line-strong);
  }
}

.export-settings {
  border-top: 1px solid var(--line);
  padding-top: 16px;
}

label {
  margin: 0;
  min-width: 0;
}

label:has(input[type='checkbox']) {
  display: flex;
  flex-direction: row;
  align-items: center;
  min-height: 32px;
}

label.spread-option {
  grid-column: span 2;
}

.export-settings select {
  width: 100%;
}

.export-options [role='alert'] {
  color: var(--danger-text);
  overflow-wrap: anywhere;
}

.spread-message,
.draft-warning {
  color: #ebc896;
  margin: 0 0 16px;
  line-height: 1.65;
}

.draft-warning button {
  margin-left: auto;
  flex-shrink: 0;
}

.export-footer {
  grid-column: 1 / -1;
  justify-content: flex-end;
  padding: 14px 20px;
  border-top: 1px solid var(--line);

  .primary {
    min-width: 100px;
  }
}

.range-summary {
  margin-right: auto;
  color: var(--text-muted);
  font-variant-numeric: tabular-nums;

  strong {
    color: var(--text);
  }
}

@media (width < 850px) {
  .range-options,
  .export-settings {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .range-heading,
  .draft-warning {
    flex-wrap: wrap;
  }
}

@media (width < 680px) {
  .manuscript-export {
    overflow: auto;
  }

  form {
    grid-template-columns: 100%;
    grid-template-rows: 340px auto auto;
    height: auto;
  }

  .export-footer {
    position: sticky;
    bottom: 0;
    background: var(--surface);
  }
}

.offline-options {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 16px;
  margin-top: 10px;

  p {
    flex-basis: 100%;
    margin: 0;
    color: var(--text-muted);
    font-size: 12px;
    line-height: 1.65;
  }
}
</style>
