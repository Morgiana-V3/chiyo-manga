/** 工作台编辑入口。会话和命令负责版本与顺序，页面、图层、素材与批注负责各自操作，反馈与审核负责临时界面。 */
export { editorSession, state, documentKey } from './session'
export {
  editorDialog,
  isRecentProjectsOpen,
  isAiSettingsOpen,
  aiSettingsTab,
  isMcpDialogOpen,
} from './dialog'
export { error, notice, confirmation, canUndoNotice, editorFeedback } from './feedback'
export { commandService } from './command'
export { isSavingProject, documentService } from './document'
export {
  page,
  selected,
  referenceLibrary,
  selectedAnnotationId,
  selectedAnnotation,
  activeRegionId,
  activeRegion,
  editorSelection,
} from './selection'
export {
  annotatingCard,
  reviewingAnnotation,
  pressProof,
  manuscriptExportFormat,
  candidateReview,
  editorReview,
} from './review'
export { cloneEditorSnapshot } from './snapshot'
export { layerService } from './layer'
export { pageService } from './page'
export { annotationService } from './annotation'
export { thumbnailSize, assetUrl, assetService } from './asset'
export { exportManuscript } from './export'
