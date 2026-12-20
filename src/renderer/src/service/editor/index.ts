/** 编辑器唯一入口。根目录管理会话、命令和快照，project 负责工程与文件，page 负责画页编辑，feedback 管理提示、弹窗和审阅状态。 */
export { editorSession, state, documentKey } from './session'
export {
  editorDialog,
  isRecentProjectsOpen,
  isAiSettingsOpen,
  aiSettingsTab,
  isMcpDialogOpen,
} from '@/renderer/src/service/editor/feedback/dialog'
export {
  error,
  notice,
  confirmation,
  canUndoNotice,
  editorFeedback,
} from '@/renderer/src/service/editor/feedback/notice'
export { commandService } from './command'
export { isSavingProject, documentService } from '@/renderer/src/service/editor/project/document'
export {
  page,
  selected,
  referenceLibrary,
  selectedAnnotationId,
  selectedAnnotation,
  activeRegionId,
  activeRegion,
  editorSelection,
} from '@/renderer/src/service/editor/page/selection'
export {
  annotatingCard,
  reviewingAnnotation,
  pressProof,
  manuscriptExportFormat,
  candidateReview,
  editorReview,
} from '@/renderer/src/service/editor/feedback/review'
export { cloneEditorSnapshot } from './snapshot'
export { layerService } from '@/renderer/src/service/editor/page/layer'
export { pageService } from '@/renderer/src/service/editor/page/variant'
export { annotationService } from '@/renderer/src/service/editor/page/annotation'
export { thumbnailSize, assetUrl, assetService } from '@/renderer/src/service/editor/project/asset'
export { exportManuscript } from '@/renderer/src/service/editor/project/export'
