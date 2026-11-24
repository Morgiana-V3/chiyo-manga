<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import {
  parseStory,
  scriptLine,
  scriptPages,
  splitScriptShot,
  type ScriptShot,
} from '../../../shared/story-layout'
import { characterDesigns as characters, page, state, error, execute } from '../editor'
import PrintPage from './PrintPage.vue'
import { defaultBinding } from '../../../shared/book-spreads'
import { isBlankPage } from '../../../shared/model'
const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()
const anchor = page.value!
const useBlank = ref(isBlankPage(anchor))
const projectId = state.value!.project.id
const source = ref('')
const title = ref('新分镜')
const shots = ref<ScriptShot[]>([])
const active = ref(0)
const perPage = ref(3)
const layout = ref<'grid' | 'strip'>('strip')
const rtl = ref((state.value!.project.binding ?? defaultBinding).direction === 'rtl')
const busy = ref(false)
const message = ref('')
const current = computed(() => shots.value[active.value])
const result = computed(() => {
  try {
    if (!title.value.trim()) throw new Error('请输入页面名称')
    if (shots.value.some((s) => !s.direction.trim() && !s.lines.some((l) => l.text.trim())))
      throw new Error('请补充空镜头的画面描述或对白')
    const pages = scriptPages(
      shots.value,
      anchor,
      title.value.trim(),
      perPage.value,
      layout.value,
      rtl.value,
    )
    if (useBlank.value && pages[0]) pages[0].id = anchor.id
    if (pages.length + (state.value?.project.pages.length ?? 0) - Number(useBlank.value) > 100)
      throw new Error('插入后会超过工程 100 页上限')
    return { pages, error: '' }
  } catch (e) {
    return { pages: [], error: e instanceof Error ? e.message : String(e) }
  }
})
const pageNumber = computed(() =>
  result.value.pages.findIndex((p) => p.layers.some((l) => l.id === current.value?.id)),
)
const preview = computed(() => result.value.pages[pageNumber.value])
function parse() {
  shots.value = parseStory(source.value)
  active.value = 0
  message.value = ''
}
function addShot() {
  const i = active.value + 1
  shots.value.splice(i, 0, { id: crypto.randomUUID(), source: '', direction: '', lines: [] })
  active.value = i
}
function merge() {
  const s = current.value
  const previous = shots.value[active.value - 1]
  if (!s || !previous) return
  previous.source = [previous.source, s.source].filter(Boolean).join('\n\n')
  previous.direction = [previous.direction, s.direction].filter(Boolean).join('\n')
  previous.lines.push(...s.lines)
  shots.value.splice(active.value, 1)
  active.value--
}
function splitLine(i: number) {
  const s = current.value
  if (!s || (!i && !s.direction.trim())) return
  shots.value.splice(active.value + 1, 0, splitScriptShot(s, i))
  active.value++
}
function chooseDesign(i: number, event: Event) {
  const line = current.value?.lines[i]
  if (!line) return
  line.designId = (event.target as HTMLSelectElement).value || undefined
  const a = characters.value.find((a) => a.id === line.designId)
  if (a) line.speaker = a.name.replace(/\s*[-·]\s*设计稿$/, '')
}
function removeEmpty() {
  shots.value.splice(active.value, 1)
  active.value = Math.max(0, active.value - 1)
}
async function apply() {
  if (!result.value.pages.length || busy.value || state.value?.project.id !== projectId) return
  busy.value = true
  try {
    await execute({
      type: 'pages.insert',
      anchor: { id: anchor.id, side: useBlank.value ? 'use-blank' : 'after' },
      pages: result.value.pages,
    })
    if (error.value) message.value = error.value
    else emit('close')
  } finally {
    busy.value = false
  }
}
watch(
  () => state.value?.project.id,
  (id) => {
    if (id !== projectId) emit('close')
  },
)
onMounted(() => dialog.value?.showModal())
</script>
<template>
  <dialog
    ref="dialog"
    class="story-import"
    aria-label="从原文建立分镜页"
    @close="emit('close')"
    @keydown.stop
  >
    <header>
      <h2>从原文建立分镜页</h2>
      <button @click="dialog?.close()">关闭</button>
    </header>
    <template v-if="!shots.length">
      <label
        >故事原文<textarea
          v-model="source"
          rows="10"
          placeholder="粘贴故事。空行分隔镜头，引号内的对白会生成气泡。"
        />
      </label>
      <div class="actions">
        <button
          v-if="anchor.story"
          @click="source = anchor.story"
        >
          取用当前页原文</button
        ><button
          class="primary"
          :disabled="!source.trim()"
          @click="parse"
        >
          拆成镜头
        </button>
      </div>
    </template>
    <template v-else>
      <div class="settings">
        <label
          >页面名称<input
            v-model="title"
            maxlength="170"
        /></label>
        <label
          >每页最多格数<select v-model.number="perPage">
            <option
              v-for="i in 6"
              :key="i"
              :value="i"
            >
              {{ i }}
            </option>
          </select></label
        >
        <label
          >版式<select v-model="layout">
            <option value="strip">纵向连续格</option>
            <option value="grid">并排分格</option>
          </select></label
        >
        <label
          >阅读方向<select v-model="rtl">
            <option :value="false">从左向右</option>
            <option :value="true">从右向左</option>
          </select></label
        >
      </div>
      <div class="columns">
        <section
          v-if="current"
          class="shot-editor"
        >
          <label
            >编辑镜头<select v-model.number="active">
              <option
                v-for="(shot, i) in shots"
                :key="shot.id"
                :value="i"
              >
                第 {{ i + 1 }} 镜 ·
                {{ (shot.direction || shot.lines[0]?.text || '空镜头').slice(0, 28) }}
              </option>
            </select></label
          >
          <p
            v-if="current.source"
            class="source-excerpt"
          >
            {{ current.source }}
          </p>
          <label
            v-if="active > 0"
            class="page-break"
          >
            <input
              v-model="current.pageBreakBefore"
              type="checkbox"
            />
            在这个镜头前翻页
          </label>
          <label
            >镜头画面<textarea
              v-model="current.direction"
              maxlength="10000"
              rows="2"
              placeholder="景别、动作与视线"
            />
          </label>
          <div
            v-for="(line, i) in current.lines"
            :key="line.id"
            class="script-line"
          >
            <div class="speaker-fields">
              <label
                >说话人<input
                  v-model="line.speaker"
                  maxlength="100"
              /></label>
              <label
                >角色设计稿<select
                  :value="line.designId ?? ''"
                  @change="chooseDesign(i, $event)"
                >
                  <option value="">未绑定</option>
                  <option
                    v-for="a in characters"
                    :key="a.id"
                    :value="a.id"
                  >
                    {{ a.name }} · v{{ a.version }}
                  </option>
                </select></label
              >
            </div>
            <label
              >气泡对白<textarea
                v-model="line.text"
                maxlength="10000"
                rows="2"
              />
            </label>
            <div class="actions">
              <button
                v-if="i || current.direction.trim()"
                @click="splitLine(i)"
              >
                从这句另起一格</button
              ><button @click="current.lines.splice(i, 1)">移除这句</button>
            </div>
          </div>
          <div class="actions">
            <button @click="current.lines.push(scriptLine())">添加对白</button
            ><button @click="addShot">在后面加一格</button
            ><button
              :disabled="!active"
              @click="merge"
            >
              并入上一格</button
            ><button
              v-if="!current.source && !current.lines.length && !current.direction"
              @click="removeEmpty"
            >
              移除空格
            </button>
          </div>
        </section>
        <figure v-if="preview">
          <PrintPage
            :page="preview"
            view="final"
          />
          <figcaption>
            第 {{ pageNumber + 1 }} / {{ result.pages.length }} 页 · 共 {{ shots.length }} 镜
          </figcaption>
        </figure>
      </div>
      <p
        v-if="result.error || message"
        role="alert"
      >
        {{ result.error || message }}
      </p>
      <footer>
        <label
          v-if="isBlankPage(anchor)"
          class="page-break"
        >
          <input
            v-model="useBlank"
            type="checkbox"
          />从当前空白页开始
        </label>
        <span v-else>插入「{{ anchor.name }}」之后</span
        ><button
          class="primary"
          :disabled="!result.pages.length || busy || state?.busy"
          @click="apply"
        >
          插入 {{ result.pages.length }} 页分镜
        </button>
      </footer>
    </template>
  </dialog>
</template>
<style scoped lang="less">
.story-import {
  width: min(920px, 92vw);
  max-height: 90vh;
  overflow: auto;
  padding: 18px;
  color: var(--text);
  border: 1px solid var(--line);
  border-radius: 8px;
  background: #25262b;
}

.story-import::backdrop {
  background: rgb(0 0 0 / 65%);
}

header,
footer,
.actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

header,
footer {
  justify-content: space-between;
}

.actions {
  flex-wrap: wrap;
}

h2 {
  margin: 0;
  font-size: 17px;
}

.settings,
.speaker-fields,
.columns {
  display: grid;
  gap: 12px;
}

.settings {
  grid-template-columns: 2fr repeat(3, minmax(0, 1fr));
  margin-block: 10px;
}

.columns {
  grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr);
}

.speaker-fields {
  grid-template-columns: 1fr 1.3fr;
}

.source-excerpt {
  color: var(--text-muted);
  white-space: pre-wrap;
}

label.page-break {
  display: flex;
  align-items: center;
}

.shot-editor {
  max-height: 55vh;
  overflow: auto;
  padding: 4px;
}

.script-line {
  margin-block: 8px;
  padding: 8px;
  border: 1px solid var(--line);
  border-radius: 5px;
}

figure {
  margin: 0;
  text-align: center;
}

figure svg {
  display: block;
  width: 100%;
  height: 46vh;
}

figcaption {
  margin-top: 6px;
  color: var(--text-muted);
}

footer {
  margin-top: 14px;
}

label {
  display: grid;
  gap: 4px;
  margin-block: 6px;
}

textarea {
  width: 100%;
  resize: vertical;
}

@media (width < 650px) {
  .columns {
    grid-template-columns: 1fr;
  }

  .settings {
    grid-template-columns: 1fr 1fr;
  }

  figure svg {
    height: 24vh;
  }
}
</style>
