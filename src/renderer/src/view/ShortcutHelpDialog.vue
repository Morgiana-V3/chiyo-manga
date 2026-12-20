<template>
  <dialog
    ref="dialog"
    class="view--shortcut-help-dialog command-dialog shortcut-help dialog-panel"
    aria-labelledby="shortcuts-heading"
    @cancel.prevent="close()"
    @keydown.stop="handleKey"
  >
    <header class="section-heading-row">
      <h2
        id="shortcuts-heading"
        class="section-title"
      >
        快捷键速查
      </h2>
      <div
        class="shortcut-search content-wrap"
        role="search"
      >
        <Search :size="15" />
        <input
          ref="field"
          v-model="query"
          class="field-input"
          autofocus
          type="search"
          autocomplete="off"
          placeholder="搜索操作或按键"
          aria-label="搜索快捷键"
        />
        <small
          class="tip-text"
          role="status"
          >{{ count }} 项</small
        >
        <button
          v-if="query"
          class="icon-button control-btn"
          type="button"
          aria-label="清空搜索"
          @click="clearSearch"
        >
          <X :size="13" />
        </button>
      </div>
      <button
        class="icon-button control-btn"
        aria-label="关闭快捷键速查"
        @click="close()"
      >
        <X :size="16" />
      </button>
    </header>
    <div
      ref="list"
      class="shortcut-groups content-wrap"
      tabindex="0"
      role="region"
      aria-label="快捷键列表"
    >
      <p
        v-if="!count"
        class="no-keys desc-text"
      >
        没有匹配的快捷键，可以试试“分镜”或“Ctrl+S”。
      </p>
      <section
        v-for="group in filtered"
        :key="group.title"
        class="content-section"
      >
        <h3 class="subsection-title">{{ group.title }}</h3>
        <dl class="term-list">
          <div
            v-for="[label, keys] in group.rows"
            :key="label"
            class="content-wrap"
          >
            <dt>{{ label }}</dt>
            <dd class="term-value">
              <kbd
                v-for="key in keys.split(' / ')"
                :key="key"
                class="shortcut-key"
                >{{ key }}</kbd
              >
            </dd>
          </div>
        </dl>
      </section>
    </div>
  </dialog>
</template>

<script lang="ts" setup>
/** 按功能分组列出快捷键，支持搜索操作名称和按键组合并保留键盘导航。 */
import { computed, onMounted, ref, watch } from 'vue'
import { Search, X } from 'lucide-vue-next'

import { useAnimatedDialog } from '@/renderer/src/lib/backdrop-close'

const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()
const close = useAnimatedDialog(dialog, () => emit('close'))
onMounted(() => dialog.value?.showModal())

const query = ref('')
const field = ref<HTMLInputElement>()
const list = ref<HTMLElement>()
const groups = [
  {
    title: '画布',
    rows: [
      ['全选', 'Ctrl+A'],
      ['抓手 / 框选切换', 'V'],
      ['扩选', 'Shift+单击'],
      ['追加框选', 'Shift 或 Ctrl+拖动'],
      ['框选成组 / 画空分组', 'Alt+拖动'],
      ['创建分组 / 取消编组', 'Ctrl+G / Ctrl+Shift+G'],
      ['移动选区 1 / 10 px', '方向键 / Shift+方向键'],
      ['复制 / 粘贴 / 创建副本', 'Ctrl+C / Ctrl+V / Ctrl+D'],
      ['编辑 / 重命名', 'Enter / F2'],
      ['编辑漫画页', '双击 / Enter'],
      ['编辑时切换上 / 下一张原稿', 'PageUp / PageDown'],
      ['删除选区', 'Delete'],
      ['平移画布', '空格+拖动'],
    ],
  },
  {
    title: '构图编辑',
    rows: [
      ['选择 / 画格 / 切分 / 节点', 'V / F / K / N'],
      ['分镜稿调整版式', 'G'],
      ['点选格线后平移 1 / 10 px', '方向键 / Shift+方向键'],
      ['上一条 / 下一条格线', '[ / ]'],
      ['调整格线斜度 / 单独调一格', '拖端点 / Alt+拖动'],
      ['空白页沿安全框建格', 'F 后按 Enter'],
      ['调整画格读序', 'R'],
      ['调整格内取景', '双击画稿 / C'],
      ['取景时对比原稿', '按住空格'],
      ['画稿选区 / 矩形选区', 'L / Shift+拖动'],
      ['选区挖空 / 删除选区', 'Alt+拖动 / Delete'],
      ['画格时暂停吸附 / 只移动格框', 'Alt+拖动'],
      ['直线切格 / 沿单轴移动', 'Shift+拖动'],
      ['切分分镜时让另一格保留镜头', 'Alt+拖动'],
      ['微调图层 1 / 10 px', '方向键 / Shift+方向键'],
      ['气泡 / 文字 / 批注', 'B / T / A'],
      ['编辑所选文字 / 确认排字', 'Enter / Ctrl+Enter'],
      ['下一处 / 上一处文字', 'Tab / Shift+Tab'],
      ['圈选后打开 AI 修稿', 'Enter'],
      ['自由变换 / 确认', 'Ctrl+T / Enter'],
      ['退出当前操作', 'Esc'],
    ],
  },
  {
    title: '剧本与校对',
    rows: [
      ['保存本页剧本', 'Ctrl+Enter'],
      ['批量上页时选句', '↑ / ↓'],
      ['指定画格 / 暂不放入', '1–9 / Delete'],
      ['应用本次上页', 'Ctrl+Enter'],
      ['查找台词', 'Ctrl+F'],
      ['校对时切换上 / 下一句', 'Alt+↑ / Alt+↓'],
      ['应用校对草稿', 'Ctrl+Enter'],
    ],
  },
  {
    title: '视图与试读',
    rows: [
      ['调整画布缩放值 1 / 10%', '↑↓ / Shift+↑↓'],
      ['属性栏微调高度', 'Shift+↑↓'],
      ['放大', 'Ctrl++ / Ctrl+='],
      ['缩小', 'Ctrl+-'],
      ['试读书稿 / 退出', 'F5 / Esc'],
      ['逐格试读 / 读序图', 'G / M'],
      ['逐格对照前后画面', 'C'],
      ['无字试读 / 逐格分镜说明', 'T / N'],
      ['试读时前进 / 后退一屏', '空格 / Shift+空格'],
      ['适合窗口（编辑时适配整页）', 'Ctrl+0'],
      ['实际大小（编辑时按原稿像素）', 'Ctrl+1'],
    ],
  },
  {
    title: '文件与 AI',
    rows: [
      ['聚焦顶部菜单', 'F10'],
      ['打开 / 保存工程', 'Ctrl+O / Ctrl+S'],
      ['最近工程', 'Ctrl+Shift+O'],
      ['工程另存为', 'Ctrl+Shift+S'],
      ['生图配置中仅保存，不生成', 'Ctrl+S'],
      ['应用镜头 / 保存站位', 'Ctrl+S'],
      ['仅保存图片批注，不提交修图', 'Ctrl+S'],
      ['应用画内嵌字 / 保存技能', 'Ctrl+S'],
      ['确认打回原因', 'Ctrl+Enter'],
      ['取景器内撤销 / 重做', 'Ctrl+Z / Ctrl+Y'],
      ['撤销', 'Ctrl+Z'],
      ['重做', 'Ctrl+Y / Ctrl+Shift+Z'],
      ['发送 AI 消息 / 换行', 'Enter / Shift+Enter'],
      ['快速跳转', 'Ctrl+K'],
      ['快捷键速查', 'Ctrl+/ / ?'],
    ],
  },
]
const normalize = (value: string) => {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\s*\+\s*/g, '+')
    .trim()
}
const filtered = computed(() => {
  const search = normalize(query.value)
  if (!search) return groups
  const terms = search.split(/\s+/)
  return groups
    .map((group) => ({
      title: group.title,
      rows: group.rows.filter(([label, keys]) => {
        const text = normalize([group.title, label, keys].join(' '))
        const shortcuts = keys.split(' / ').map(normalize)
        return terms.every((q) =>
          q.includes('+')
            ? shortcuts.some((s) => s === q || s.startsWith(q + '+'))
            : text.includes(q),
        )
      }),
    }))
    .filter((group) => group.rows.length)
})
const count = computed(() => filtered.value.reduce((n, g) => n + g.rows.length, 0))
watch(
  query,
  () => {
    if (list.value) {
      list.value.scrollTop = 0
    }
  },
  { flush: 'post' },
)
const clearSearch = () => {
  query.value = ''
  field.value?.focus()
}
const handleKey = (event: KeyboardEvent) => {
  if (event.isComposing || event.keyCode === 229) return
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
    event.preventDefault()
    field.value?.focus()
    field.value?.select()
  } else if (event.key === 'Escape' && query.value) {
    event.preventDefault()
    clearSearch()
  } else if (event.key === 'PageUp' || event.key === 'PageDown') {
    event.preventDefault()
    if (list.value) {
      list.value.scrollTop += (event.key === 'PageDown' ? 1 : -1) * (list.value.clientHeight - 28)
    }
  }
}
</script>

<style lang="less" scoped>
:where(.view--shortcut-help-dialog) {
  &.shortcut-help[open] {
    display: flex;
    flex-direction: column;
    height: min(760px, 84vh);
    overflow: hidden;
  }

  .section-heading-row {
    gap: 14px;
    flex: none;
  }

  .section-heading-row .section-title {
    white-space: nowrap;
  }

  .shortcut-search {
    display: flex;
    flex-direction: row;
    align-items: center;
    gap: 6px;
    min-width: 0;
    min-height: 31px;
    padding: 0 8px;
    margin: 0 0 0 auto;
    border: 1px solid var(--line);
    border-radius: 7px;
    background: var(--surface-sunken);
    color: var(--text-muted);

    &:focus-within {
      border-color: var(--focus-ring);
    }

    .tip-text,
    :where(.vector-img, .lucide) {
      flex: none;
    }

    .field-input {
      width: min(210px, 30vw);
      min-width: 0;
      padding-inline: 0;
      border: 0;
      background: transparent;
      box-shadow: none;
      outline: none;
    }

    .field-input[type='search']:focus {
      box-shadow: none;
    }

    .field-input::-webkit-search-cancel-button {
      display: none;
    }

    .control-btn {
      width: 21px;
      height: 21px;
      min-height: 0;
    }
  }

  .no-keys {
    grid-column: 1 / -1;
    margin-top: 30px;
    color: var(--text-muted);
    text-align: center;
  }

  .shortcut-groups {
    display: grid;
    align-items: start;
    gap: 22px 30px;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr));
    align-content: start;
    min-height: 0;
    padding: 20px 22px;
    overflow: auto;
    overscroll-behavior: contain;
  }

  .shortcut-groups .subsection-title {
    margin: 0 0 8px;
    font-size: 13px;
    font-weight: 600;
    color: var(--accent);
  }

  .shortcut-groups .term-list,
  .shortcut-groups .term-value {
    margin: 0;
  }

  .shortcut-groups .term-list > .content-wrap {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 4px 0;
    font-size: 12px;
  }

  .shortcut-groups .term-value {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 3px;
  }

  .shortcut-groups .shortcut-key {
    padding: 2px 5px;
    border: 1px solid var(--line);
    border-radius: 3px;
    background: var(--surface-raised);
    font: inherit;
    color: var(--text);
    white-space: nowrap;
  }
}
</style>
