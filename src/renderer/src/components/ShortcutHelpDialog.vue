<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { X } from 'lucide-vue-next'
import { useAnimatedDialog } from '../backdrop-close'

const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()
const close = useAnimatedDialog(dialog, () => emit('close'))
onMounted(() => dialog.value?.showModal())

const groups = [
  {
    title: '画布',
    rows: [
      ['全选', 'Ctrl+A'],
      ['扩选 / 框选', 'Shift+单击 / Shift+拖动'],
      ['移动选区 1 / 10 px', '方向键 / Shift+方向键'],
      ['复制 / 粘贴 / 创建副本', 'Ctrl+C / Ctrl+V / Ctrl+D'],
      ['编辑 / 重命名', 'Enter / F2'],
      ['删除选区', 'Delete'],
      ['平移画布', '空格+拖动'],
    ],
  },
  {
    title: '构图编辑',
    rows: [
      ['选择 / 画格 / 切分 / 节点', 'V / F / K / N'],
      ['气泡 / 文字 / 批注', 'B / T / A'],
      ['黑笔 / 白笔', 'P / E'],
      ['自由变换 / 确认', 'Ctrl+T / Enter'],
      ['退出当前操作', 'Esc'],
    ],
  },
  {
    title: '视图缩放',
    rows: [
      ['放大', 'Ctrl++ / Ctrl+='],
      ['缩小', 'Ctrl+-'],
      ['试读阅读器 / 退出', 'F5 / Esc'],
      ['适合窗口', 'Ctrl+0'],
      ['实际大小', 'Ctrl+1'],
    ],
  },
  {
    title: '文件与 AI',
    rows: [
      ['打开 / 保存工程', 'Ctrl+O / Ctrl+S'],
      ['撤销', 'Ctrl+Z'],
      ['重做', 'Ctrl+Y / Ctrl+Shift+Z'],
      ['发送 AI 消息 / 换行', 'Enter / Shift+Enter'],
      ['快速跳转', 'Ctrl+K'],
      ['快捷键速查', 'Ctrl+/ / ?'],
    ],
  },
]
</script>
<template>
  <dialog
    ref="dialog"
    class="command-dialog shortcut-help"
    aria-labelledby="shortcuts-heading"
    @cancel.prevent="close()"
    @keydown.stop
  >
    <header>
      <h2 id="shortcuts-heading">快捷键速查</h2>
      <button
        autofocus
        class="icon-button"
        aria-label="关闭快捷键速查"
        @click="close()"
      >
        <X :size="16" />
      </button>
    </header>
    <div class="shortcut-groups">
      <section
        v-for="group in groups"
        :key="group.title"
      >
        <h3>{{ group.title }}</h3>
        <dl>
          <div
            v-for="[label, keys] in group.rows"
            :key="label"
          >
            <dt>{{ label }}</dt>
            <dd>
              <kbd
                v-for="key in keys.split(' / ')"
                :key="key"
                >{{ key }}</kbd
              >
            </dd>
          </div>
        </dl>
      </section>
    </div>
  </dialog>
</template>
<style scoped lang="less">
.shortcut-groups {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr));
  gap: 14px 20px;
  padding: 12px 16px;
}

.shortcut-groups h3 {
  margin: 0 0 6px;
  font-size: 13px;
}

.shortcut-groups dl,
.shortcut-groups dd {
  margin: 0;
}

.shortcut-groups dl > div {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  padding: 4px 0;
  font-size: 12px;
}

.shortcut-groups dd {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 3px;
}

.shortcut-groups kbd {
  padding: 1px 4px;
  border: 1px solid var(--line);
  border-radius: 3px;
  white-space: nowrap;
  color: var(--text-muted);
  font: inherit;
}
</style>
