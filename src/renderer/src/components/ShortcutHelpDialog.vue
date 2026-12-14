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
      ['空白页沿安全框建格', 'F 后按 Enter'],
      ['调整画格读序', 'R'],
      ['调整格内取景', '双击画稿 / C'],
      ['取景时对比原稿', '按住空格'],
      ['画稿选区 / 矩形选区', 'L / Shift+拖动'],
      ['选区挖空 / 删除选区', 'Alt+拖动 / Delete'],
      ['画格时暂停吸附 / 只移动格框', 'Alt+拖动'],
      ['直线切格 / 沿单轴移动', 'Shift+拖动'],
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
  gap: 22px 30px;
  padding: 20px 22px;
}

.shortcut-groups h3 {
  margin: 0 0 8px;
  color: var(--accent);
  font-weight: 600;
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
  padding: 2px 5px;
  background: var(--surface-raised);
  border: 1px solid var(--line);
  border-radius: 3px;
  white-space: nowrap;
  color: var(--text);
  font: inherit;
}
</style>
