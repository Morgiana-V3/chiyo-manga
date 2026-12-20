/** 加载桌面主题与基础控件，挂载千代漫画工作台。 */
import { createApp } from 'vue'

import App from '@/renderer/src/page/App.vue'
import PrintPage from '@/renderer/src/view/export/PrintPage.vue'
import { printService } from '@/renderer/src/service/export'
import '@/renderer/src/style/theme.less'
import '@/renderer/src/style/global.less'
import '@/renderer/src/style/control.less'
import '@/renderer/src/style/workspace.less'

const app = createApp(App)
app.onUnmount(printService.registerPageRenderer(PrintPage))
app.mount('#app')
