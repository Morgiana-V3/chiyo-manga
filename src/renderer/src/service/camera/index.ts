/** 渲染镜头预览，整理连续站位与镜头对照。 */
export { blockingSequences, type BlockingSequence, type BlockingStep } from './blocking-sequence'
export { drawStudio } from './camera-render'
export {
  continuityNote,
  shotFraming,
  shotInFrame,
  shotLines,
  shotNeighbors,
  stagePair,
} from './shot-review'
