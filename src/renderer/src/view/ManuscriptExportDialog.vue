<template>
  <dialog
    ref="dialog"
    class="view--manuscript-export-dialog manuscript-export dialog-panel"
    aria-label="导出书稿"
    @cancel.prevent="requestCancel"
    @keydown.stop
  >
    <header class="export-heading section-heading-row">
      <h2 class="section-title"><Download :size="17" />导出书稿</h2>
      <button
        class="icon-button control-btn"
        aria-label="关闭导出窗口"
        :disabled="isExporting"
        @click="closeDialog()"
      >
        <X :size="16" />
      </button>
    </header>
    <form
      class="field-form"
      @submit.prevent="exportPages"
    >
      <SocialProof
        v-if="isSocial"
        v-model="previewId"
        :sheets="sheets"
        :plan="checked.socialPlan"
        :gray="settings.gray"
        :disabled="isBusy"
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
        :disabled="isBusy"
      />
      <div class="export-options">
        <fieldset
          class="field-group"
          :disabled="isBusy"
        >
          <div class="file-settings">
            <label class="field-label"
              >文件名<input
                v-model="settings.name"
                class="field-input"
                :placeholder="project?.name || '书稿'"
                maxlength="150"
            /></label>
            <label class="field-label"
              >格式<select
                v-model="settings.format"
                class="choice-input"
              >
                <option
                  class="choice-item"
                  value="cbz"
                >
                  漫画 CBZ
                </option>
                <option
                  class="choice-item"
                  value="reader"
                >
                  阅读 PDF
                </option>
                <option
                  class="choice-item"
                  value="html"
                >
                  离线试读 HTML
                </option>
                <option
                  class="choice-item"
                  value="social"
                >
                  长图与图集 ZIP
                </option>
                <option
                  class="choice-item"
                  value="pdf"
                >
                  印刷 PDF
                </option>
              </select></label
            >
          </div>
          <div class="range-heading">
            <strong class="emphasis-text">书稿范围</strong>
            <button
              class="control-btn"
              type="button"
              :aria-pressed="settings.first === 1 && settings.last === total"
              @click="setRange()"
            >
              全部 {{ total }} 页
            </button>
            <button
              v-if="activeSheet"
              class="control-btn"
              type="button"
              @click="setRange({ isCurrent: true })"
            >
              当前页 · {{ folioLabel(activeSheet.start, activeSheet.end) }}
            </button>
          </div>
          <div class="range-options">
            <label class="field-label"
              >起始页<input
                v-model.number="settings.first"
                class="field-input"
                :aria-invalid="invalidPage(settings.first) || undefined"
                :aria-describedby="!range ? 'export-range-error' : undefined"
                type="number"
                min="1"
                :max="total"
                required
            /></label>
            <label class="field-label"
              >结束页<input
                v-model.number="settings.last"
                class="field-input"
                :aria-invalid="
                  invalidPage(settings.last) || settings.last < settings.first || undefined
                "
                :aria-describedby="!range ? 'export-range-error' : undefined"
                type="number"
                min="1"
                :max="total"
                required
            /></label>
            <label class="field-label"
              ><input
                v-model="settings.gray"
                class="field-input"
                type="checkbox"
              />输出灰度</label
            >
            <label
              class="field-label"
              title="隐藏可编辑的气泡、旁白和拟声字，保留画稿本身的文字"
              ><input
                v-model="settings.artOnly"
                class="field-input"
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
            :disabled="isBusy"
          />
          <div
            v-if="settings.format === 'html'"
            class="offline-options"
          >
            <template v-if="!settings.artOnly">
              <label
                v-if="chapterMarks.length"
                class="field-label"
                title="公开所选页的章节名。标记为试读封面的首页不计入正文页码。"
              >
                <input
                  v-model="settings.includeChapters"
                  class="field-input"
                  type="checkbox"
                />附带章节目录</label
              >
              <label class="field-label"
                ><input
                  v-model="settings.includeArt"
                  class="field-input"
                  type="checkbox"
                />附带无字切换</label
              >
              <label
                class="field-label"
                title="将画格名称、画面说明和技法名称公开给读者"
                ><input
                  v-model="settings.includeNotes"
                  class="field-input"
                  type="checkbox"
                />附带分镜说明</label
              >
            </template>
            <p class="desc-text">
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
            class="spread-message desc-text"
            role="status"
          >
            已包含完整跨页，将导出 {{ range.label }}
          </p>
          <div
            v-if="settings.format === 'pdf'"
            class="export-settings"
          >
            <label class="field-label"
              >纸张<select
                v-model="settings.print.paper"
                class="choice-input"
              >
                <option
                  class="choice-item"
                  value="native"
                >
                  沿用原稿
                </option>
                <option
                  class="choice-item"
                  value="uniform"
                >
                  统一净裁尺寸
                </option>
              </select></label
            >
            <template v-if="settings.print.paper === 'uniform'">
              <label class="field-label"
                >单页净裁宽 · mm<input
                  v-model.number="settings.print.width"
                  class="field-input"
                  type="number"
                  min="10"
                  max="1500"
                  step="0.1"
                  required
              /></label>
              <label class="field-label"
                >净裁高 · mm<input
                  v-model.number="settings.print.height"
                  class="field-input"
                  type="number"
                  min="10"
                  max="1500"
                  step="0.1"
                  required
              /></label>
              <label class="field-label"
                >放置方式<select
                  v-model="settings.print.fit"
                  class="choice-input"
                >
                  <option
                    class="choice-item"
                    value="inside"
                  >
                    页内留白
                  </option>
                  <option
                    class="choice-item"
                    value="contain"
                  >
                    完整适配
                  </option>
                  <option
                    class="choice-item"
                    value="cover"
                  >
                    铺满出血区
                  </option>
                </select></label
              >
              <label
                v-if="settings.print.fit === 'inside'"
                class="field-label"
                >页内留白 · mm<input
                  v-model.number="settings.print.inset"
                  class="field-input"
                  type="number"
                  min="0"
                  max="100"
                  step="0.1"
                  required
              /></label>
              <label
                v-if="sheets.some(({ page }) => page.spread)"
                class="spread-option field-label"
              >
                <input
                  v-model="settings.print.doubleSpread"
                  class="field-input"
                  type="checkbox"
                />跨页用双倍净裁宽
              </label>
            </template>
            <label class="field-label"
              >四边出血 · mm<input
                v-model.number="settings.print.bleed"
                class="field-input"
                type="number"
                min="0"
                max="20"
                step="0.1"
                required
            /></label>
            <label class="field-label"
              ><input
                v-model="settings.print.marks"
                class="field-input"
                type="checkbox"
              />添加裁切标记</label
            >
            <button
              class="control-btn"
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
          <span class="item-text"
            >范围内有 {{ scriptCount }} 张原稿留有剧本草稿，导出只使用纸面上的文字。</span
          >
          <button
            class="control-btn"
            type="button"
            :disabled="isBusy"
            @click="letteringSession.openScriptDrafts(previewId, included)"
          >
            对照剧本草稿
          </button>
        </div>
        <div
          v-if="drafts.length && !settings.artOnly"
          class="draft-warning"
        >
          <span class="item-text"
            >所选范围有 {{ drafts.length }} 条校对草稿，导出使用已应用的台词。</span
          >
          <button
            class="control-btn"
            type="button"
            :disabled="isBusy"
            @click="documentService.applyLettering(drafts)"
          >
            应用并刷新
          </button>
        </div>
        <p
          v-if="checked.message || grayFailure || error"
          id="export-range-error"
          class="desc-text"
          role="alert"
        >
          {{ checked.message || grayFailure || error }}
        </p>
        <BookCheckList
          v-if="isInspected && range"
          :issues="[...issues, ...grayWarnings]"
          :disabled="isBusy"
          :preview-id="previewId"
          :busy="grayProgress"
          @locate="locate"
          @preview="previewId = $event"
        />
      </div>
      <footer
        class="export-footer section-footer"
        :aria-busy="isExporting"
      >
        <span
          v-if="isExporting"
          class="export-progress item-text"
          role="progressbar"
          aria-label="正在导出书稿"
        />
        <span
          v-if="range"
          class="range-summary item-text"
        >
          <strong class="emphasis-text">{{ range.label }}</strong> ·
          {{ range.end - range.start + 1 }} 页 ·
          <template v-if="checked.socialPlan">
            {{ checked.socialPlan.images.length }} 张 PNG
            <template v-if="checked.socialPlan.groups > 1">
              · {{ checked.socialPlan.groups }} 组</template
            >
          </template>
          <template v-else>{{ sheets.length }} 张原稿</template>
          <small
            v-if="proposedName"
            class="tip-text"
            :title="proposedName"
            >{{ proposedName }}</small
          >
        </span>
        <button
          class="control-btn"
          type="button"
          :disabled="isExporting"
          @click="closeDialog()"
        >
          取消
        </button>
        <button
          type="submit"
          class="primary control-btn"
          :disabled="!checked.options || isBusy || !!grayProgress || !!grayFailure"
        >
          {{ exportLabel }}
        </button>
      </footer>
    </form>
  </dialog>
</template>

<script lang="ts" setup>
/** 收集整册导出的格式、页码和印刷选项，显示预检与输出进度。 */
import { Download, X } from 'lucide-vue-next'
import { computed, onMounted, ref, watch } from 'vue'

import { outcome } from '@/shared/outcome'
import { publicationPages } from '@/shared/model'
import { bookChapters, folioLabel, manuscriptRange } from '@/shared/book-spreads'
import {
  defaultPrintSettings,
  editionFilename,
  printProject,
  needsColorCheck,
  manuscriptExportSettings,
  pressGeometry,
  printSettings,
  type ManuscriptExportSettings,
  type PressGeometry,
} from '@/shared/print-edition'
import { colorStats, residualCount } from '@/shared/gray-edition'
import { checkManuscript, type BookCheck } from '@/shared/book-checks'
import { printService } from '@/renderer/src/service/print-page'
import { fontLoader } from '@/renderer/src/service/font-loader'
import { layoutBalloonText } from '@/renderer/src/service/balloon-text'
import { createCancelHandler, useAnimatedDialog } from '@/renderer/src/lib/backdrop-close'
import {
  editorFeedback,
  error,
  state,
  documentService,
  commandService,
} from '@/renderer/src/service/editor'
import {
  isApplyingLettering,
  letteringDrafts,
  scriptDrafts,
  letteringSession,
} from '@/renderer/src/store/lettering-session'
import { workspaceService } from '@/renderer/src/store/workspace'
import { planSocial, socialPreset, type SocialPlan } from '@/shared/social-edition'

import BookCheckList from './BookCheckList.vue'
import ExportProof from './ExportProof.vue'
import SocialProof from './SocialProof.vue'
import SocialExportOptions from './SocialExportOptions.vue'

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
const savedPreset = () => {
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
  () =>
    project.value && printProject({ project: project.value, isArtOnly: settings.value.artOnly }),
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
const isInspected = ref(false)
const isExporting = ref(false)
const isBusy = computed(() => isExporting.value || isApplyingLettering.value || !!state.value?.busy)
const grayWarnings = ref<BookCheck[]>([])
const grayProgress = ref('')
const grayFailure = ref('')
const sheetKey = computed(() => [...included.value].join('/'))

watch(
  sheetKey,
  () => {
    if (!included.value.has(previewId.value)) {
      previewId.value = sheets.value[0]?.page.id ?? ''
    }
  },
  { immediate: true },
)
const setRange = ({ isCurrent = false }: { isCurrent?: boolean } = {}) => {
  const target = isCurrent ? activeSheet.value : undefined
  settings.value.first = target?.start ?? 1
  settings.value.last = target?.end ?? total.value
  if (target) {
    previewId.value = target.page.id
  }
}

watch(
  [
    () => settings.value.gray,
    () => settings.value.artOnly,
    sheetKey,
    () => project.value?.revision,
    () => project.value?.id,
  ],
  async ([isGray], _, onCleanup) => {
    let isCanceled = false
    onCleanup(() => {
      isCanceled = true
    })
    grayWarnings.value = []
    grayFailure.value = ''
    grayProgress.value = ''
    if (!isGray || !sheets.value.length) return
    const batch = sheets.value.filter(({ page }) => needsColorCheck(page))
    try {
      for (const [index, { page, start, end }] of batch.entries()) {
        const folio = folioLabel(start, end)
        grayProgress.value = `检查残色 · ${folio} · ${index + 1}/${batch.length}`
        const url = await printService.renderWorkspacePage({ pages: [page], pageId: page.id })
        if (isCanceled) return
        const image = new Image()
        image.src = url
        await image.decode()
        if (isCanceled) return
        const canvas = new OffscreenCanvas(page.width, page.height)
        const context = canvas.getContext('2d', { willReadFrequently: true })!
        context.drawImage(image, 0, 0)
        const count = residualCount(
          colorStats(context.getImageData(0, 0, page.width, page.height).data),
          0,
        )
        canvas.width = 0
        if (count) {
          grayWarnings.value.push({
            group: '出稿',
            pageId: page.id,
            folio,
            label: `原稿有 ${count.toLocaleString()} 个非纯灰像素，导出时转为灰度`,
          })
        }
      }
    } catch (cause) {
      if (!isCanceled) {
        grayFailure.value =
          '残色预检失败，' + outcome.fromIssue(cause, '无法生成出稿预览，请核对导出设置。').message
      }
    } finally {
      if (!isCanceled) {
        grayProgress.value = ''
      }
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
      return { message: outcome.fromIssue(cause, '无法生成出稿预览，请核对导出设置。').message }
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
            outcome.fromIssue(cause, '无法生成出稿预览，请核对导出设置。').message,
        }
      }
    }
  }
  return { options: options.data, geometries, socialPlan }
})
const proposedName = computed(
  () =>
    checked.value.options && editionFilename(checked.value.options, project.value?.name ?? '书稿'),
)
const invalidPage = (value: number) => {
  return !Number.isInteger(value) || value < 1 || value > total.value
}
const issues = computed(() => {
  if (!proofProject.value || !isInspected.value || !range.value) return []
  return checkManuscript({
    project: proofProject.value,
    layout: layoutBalloonText,
    included: included.value,
    press: checked.value.geometries,
  })
})
const inspect = async () => {
  await commandService.run(async () => {
    await Promise.all((project.value?.fonts ?? []).map(fontLoader.ensureFont))
    isInspected.value = true
  })
}
const savePreset = () => {
  if (!checked.value.options) return
  try {
    localStorage.setItem(presetKey, JSON.stringify(checked.value.options.print))
    editorFeedback.notify('已保存印刷预设')
  } catch {
    editorFeedback.reportError('本地预设保存失败，当前参数仍可用于导出')
  }
}
const exportPages = async () => {
  const options = checked.value.options
  const current = project.value
  if (!current || !options || isBusy.value || grayProgress.value || grayFailure.value) return
  if (
    document.activeElement instanceof HTMLElement &&
    dialog.value?.contains(document.activeElement)
  ) {
    document.activeElement.blur()
  }
  window.chiyo.setEditing({ isEditing: false })
  isExporting.value = true
  try {
    await commandService.run(async () => {
      const path = await window.chiyo.exportManuscript(current.id, current.revision, options)
      if (path) {
        editorFeedback.notify('已导出：' + path)
        closeDialog()
      }
    })
  } finally {
    isExporting.value = false
  }
}
const locate = (issue: BookCheck) => {
  closeDialog()
  void workspaceService.locateComposition({
    pageId: issue.pageId,
    annotationId: issue.annotationId,
    layerId: issue.layerId,
  })
}
onMounted(() => {
  dialog.value?.showModal()
  void inspect()
})

const exportLabel = computed(() => {
  if (isExporting.value) return '正在导出…'
  if (isSocial.value) return '导出 ZIP'
  const format = settings.value.format
  return '导出 ' + (format === 'reader' ? 'PDF' : format.toUpperCase())
})

const requestCancel = createCancelHandler(isExporting, closeDialog)
</script>

<style lang="less" scoped>
:where(.view--manuscript-export-dialog) {
  &.manuscript-export {
    width: min(1080px, 94vw);
    height: min(740px, 92vh);
    padding: 0;
    overflow: hidden;
    border: 1px solid var(--line-strong);
    border-radius: 13px;
    background: var(--surface);
    color: var(--text);
  }

  &.manuscript-export::backdrop {
    background: rgb(0 0 0 / 60%);
  }

  .export-heading,
  .export-heading .section-title,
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

  .export-heading .section-title {
    margin: 0;
    font-size: 16px;
  }

  .field-form {
    display: grid;
    grid-template-columns: minmax(310px, 43%) minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr) auto;
    height: calc(100% - 58px);
  }

  .export-options {
    min-height: 0;
    padding: 20px;
    overflow: auto;
  }

  .field-group {
    min-width: 0;
    padding: 0;
    margin: 0;
    border: 0;
  }

  .file-settings,
  .range-options,
  .export-settings {
    display: grid;
    align-items: end;
    gap: 14px;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    margin-bottom: 20px;
  }

  .range-options {
    gap: 10px;
    grid-template-columns: repeat(2, minmax(0, 1fr)) auto auto;
  }

  .file-settings {
    grid-template-columns: minmax(0, 1fr) minmax(120px, 34%);
  }

  .range-heading {
    margin: 0 0 10px;

    > .emphasis-text {
      margin-right: auto;
    }

    .control-btn {
      min-height: 26px;
      padding: 3px 8px;
      font-size: 12px;
    }

    .control-btn[aria-pressed='true'] {
      border-color: var(--line-strong);
      background: var(--control-hover);
    }
  }

  .export-settings {
    padding-top: 16px;
    border-top: 1px solid var(--line);
  }

  .field-label {
    min-width: 0;
    margin: 0;
  }

  .field-label:has(.field-input[type='checkbox']) {
    display: flex;
    flex-direction: row;
    align-items: center;
    min-height: 32px;
  }

  .field-label.spread-option {
    grid-column: span 2;
  }

  .export-settings .choice-input {
    width: 100%;
  }

  .export-options [role='alert'] {
    color: var(--danger-text);
    overflow-wrap: anywhere;
  }

  .spread-message,
  .draft-warning {
    margin: 0 0 16px;
    color: #ebc896;
    line-height: 1.65;
  }

  .draft-warning .control-btn {
    flex-shrink: 0;
    margin-left: auto;
  }

  .export-progress {
    position: absolute;
    top: 0;
    left: 0;
    width: 100%;
    height: 2px;
    overflow: hidden;
    background: var(--accent-soft);
  }

  .export-progress::after {
    content: '';
    display: block;
    width: 42%;
    height: 100%;
    background: var(--accent);
    animation: manuscript-export-dialog-progress 1.1s ease-in-out alternate infinite;
  }

  .export-footer {
    position: relative;
    justify-content: flex-end;
    grid-column: 1 / -1;
    padding: 14px 20px;
    border-top: 1px solid var(--line);

    .primary {
      min-width: 100px;
    }
  }

  .export-footer .control-btn {
    flex: none;
  }

  .range-summary {
    min-width: 0;
    margin-right: auto;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;

    .emphasis-text {
      color: var(--text);
    }

    .tip-text {
      display: block;
      max-width: 100%;
      margin-top: 3px;
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
      user-select: text;
    }
  }

  @media (width <= 870px) {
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
    &.manuscript-export {
      overflow: auto;
    }

    .field-form {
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

    .desc-text {
      flex-basis: 100%;
      margin: 0;
      font-size: 12px;
      color: var(--text-muted);
      line-height: 1.65;
    }
  }
}

@keyframes manuscript-export-dialog-progress {
  to {
    transform: translateX(140%);
  }
}
</style>
