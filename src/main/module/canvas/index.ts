/** 为内置助手和外部 Agent 提供同一套画布查询、镜头检查和动作解释。 */
export { boardItems, canvasSummary, canvasVocabulary, inspectCanvasItem } from './canvas-context'
export { renderPreview, shotImage, type ImagePart } from './canvas-preview'
export { guideIllustrations } from './guide-illustrations'
export { reviewInfo, reviewImages, type RenderReviewPage } from './review-inspection'
export {
  cameraPng,
  inspectShot,
  previewQuery,
  shotQuery,
  cameraInspection,
} from './scene-inspection'
export { sceneInputs, sceneService } from './scene-operations'
export { canvasActions, operation, reviewCreate, reviewUpdate } from './workspace-operations'
