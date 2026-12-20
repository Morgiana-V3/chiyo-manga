/** 计算画布节点的位置、对齐、联动和连线目标。 */
export {
  boxStyle,
  captionHeight,
  compositionSize,
  computeFloatingBarStyle,
  constrainMove,
  edgePanSeconds,
  edgePanVelocity,
  enclosingBox,
  fitAspect,
  fitBoardViewport,
  fitPageViewport,
  gridStyleForViewport,
  guideCoordinates,
  imageSize,
  intersects,
  limitCoordinate,
  marqueeBounds,
  pagePixelScale,
  pasteOffset,
  railSafeLeft,
  referenceWireRoute,
  snapMove,
  snapResize,
  wireCurve,
  type BoardBox,
  type SnapGuide,
} from './board-geometry'
export {
  draggedPortalTarget,
  filterPortalBoards,
  portalBoards,
  portalDraftSize,
  portalDragType,
  portalMenuBox,
} from './portal-options'
export { selectionLayout, type LayoutAxis, type LayoutMode } from './selection-layout'
export { hasWireOutput, magneticOffset, portRadius, wireTarget, type WirePort } from './wire-target'
