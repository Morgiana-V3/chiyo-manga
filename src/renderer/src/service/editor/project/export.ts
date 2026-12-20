/** 导出整册漫画，印刷版在写入文件前先提交校样供作者核对。 */
import { state, documentKey } from '@/renderer/src/service/editor/session'
import { editorFeedback } from '@/renderer/src/service/editor/feedback/notice'
import { commandService } from '@/renderer/src/service/editor/command'
import { editorReview } from '@/renderer/src/service/editor/feedback/review'

/**
 * 按指定格式导出成稿并反馈本次操作结果。
 * @example await exportManuscript('pdf')
 */
const exportManuscript = async (format: 'cbz' | 'pdf') => {
  const project = state.value?.project
  const key = documentKey.value
  if (!project || state.value?.busy) return
  await commandService.run(async () => {
    let path: string | null
    if (format === 'cbz') {
      path = await window.chiyo.exportBook()
    } else {
      const book = await window.chiyo.choosePressBook(project.id, project.revision)
      if (
        book &&
        key === documentKey.value &&
        state.value?.project.id === project.id &&
        state.value.project.revision === project.revision
      ) {
        editorReview.openPressProof({ book, projectId: project.id, revision: project.revision })
      }
      return
    }
    if (path) {
      editorFeedback.notify('已导出：' + path)
    }
  })
}

export { exportManuscript }
