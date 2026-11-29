import { state, error } from './editor'
import { ensureFont } from './font-loader'
import { createApp, watch } from 'vue'
import App from './App.vue'
import './styles.less'

watch(
  () => state.value?.project.fonts,
  (fonts) => {
    for (const f of fonts ?? [])
      void ensureFont(f).catch(() => {
        error.value = '字体加载失败：' + f.name
      })
  },
  { immediate: true },
)
createApp(App).mount('#app')

document.addEventListener('focusin', (event) => {
  if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) {
    window.chiyo.setEditing(true)
  }
})
document.addEventListener('focusout', () => {
  setTimeout(() => {
    const element = document.activeElement
    window.chiyo.setEditing(
      element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement,
    )
  }, 0)
})
