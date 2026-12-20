/** 验证切换画布和重新载入字体时，晚到的操作不会改变当前编辑会话。 */

import assert from 'node:assert/strict'
import test from 'node:test'
import { isReadonly, ref } from 'vue'

import type { ProjectFont } from '@/shared/model'
import { composition, compositionService } from '@/renderer/src/store/composition-context'
import { createCancelHandler } from '@/renderer/src/lib/backdrop-close'
import { fontRevision, fontLoader } from '@/renderer/src/service/font-loader'
import { submitShortcut } from '@/renderer/src/hook/dialog-draft'

test('构图字段只能通过动作修改，换页完整重置并复用同一默认值', () => {
  assert.equal(isReadonly(composition), true)
  const defaults = { ...composition }
  compositionService.openComposition('a', 'frame', 'page')
  compositionService.selectTool('knife')
  compositionService.setSplitGap(41.6)
  assert.equal(composition.splitGap, 42)
  compositionService.setSplitGap(Number.NaN)
  assert.equal(composition.splitGap, 42)
  compositionService.setSplitGap(-2)
  assert.equal(composition.splitGap, 0)
  compositionService.setSplitGap(300)
  assert.equal(composition.splitGap, 100)
  compositionService.toggleSettings('page')
  compositionService.beginTransform()
  compositionService.changeGuides({ isVisible: true })
  compositionService.enterFocusMode()
  compositionService.frameLayer('layer')
  compositionService.focusInspector({ id: 'id', kind: 'text' })
  compositionService.openComposition()
  assert.deepEqual({ ...composition }, defaults)
})

test('保存中禁止用户关窗，完成后允许取消。输入法确认和长按均不应提交', () => {
  const isBusy = ref(true)
  let dismissed = 0
  const close = createCancelHandler(isBusy, () => {
    dismissed++
  })
  close()
  assert.equal(dismissed, 0)
  isBusy.value = false
  close()
  assert.equal(dismissed, 1)
  let submitted = 0
  for (const keys of [{ isComposing: true }, { keyCode: 229 }, { repeat: true }, {}]) {
    submitShortcut({ repeat: false, isComposing: false, keyCode: 13, ...keys }, () => {
      submitted++
    })
  }
  assert.equal(submitted, 1)
})

test('同一字体被替换后，旧请求失败不能清掉新请求的缓存', async (t) => {
  const faces = new Set<FontFace>()
  const requests = new Map<
    string,
    { resolve: (value: FontFace) => void; reject: (reason: Error) => void }
  >()
  const font: ProjectFont = {
    id: 'book-font',
    sha256: 'a'.repeat(64),
    name: '测试',
    format: 'ttf',
    path: 'fonts/book-font.ttf',
  }
  let sequence = 0
  class TestFace {
    load() {
      sequence++
      return new Promise<FontFace>((resolve, reject) => {
        requests.set('request-' + sequence, { resolve, reject })
      })
    }
  }
  const oldFace = Object.getOwnPropertyDescriptor(globalThis, 'FontFace')
  const oldDocument = Object.getOwnPropertyDescriptor(globalThis, 'document')
  Object.defineProperty(globalThis, 'FontFace', { configurable: true, value: TestFace })
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { fonts: faces } })
  t.after(() => {
    if (oldFace) {
      Object.defineProperty(globalThis, 'FontFace', oldFace)
    } else {
      Reflect.deleteProperty(globalThis, 'FontFace')
    }
    if (oldDocument) {
      Object.defineProperty(globalThis, 'document', oldDocument)
    } else {
      Reflect.deleteProperty(globalThis, 'document')
    }
  })
  const start = fontRevision.value
  const abandoned = fontLoader.ensureFont(font)
  const replacement = { ...font, sha256: 'b'.repeat(64) }
  const current = fontLoader.ensureFont(replacement)
  requests.get('request-1')!.reject(new Error('旧字体不可用'))
  await assert.rejects(abandoned, /旧字体不可用/)
  assert.equal(fontLoader.ensureFont(replacement), current)
  assert.equal(faces.size, 1)
  requests.get('request-2')!.resolve([...faces][0])
  await current
  assert.equal(fontRevision.value, start + 1)
  fontLoader.releaseUnusedFonts([replacement])
  assert.equal(faces.size, 1)
  fontLoader.releaseUnusedFonts([])
  assert.equal(faces.size, 0)
})
