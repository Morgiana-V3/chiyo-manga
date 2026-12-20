/** 换算画稿的取景、选区、图层边界和形状手柄。 */
export {
  addLassoSample,
  canDrawRegion,
  drawRegion,
  isRegionTool,
  rectangle,
  regionBoundary,
  regionShape,
  simplifyContour,
  type RegionTool,
} from './art-region'
export { moveShapeHandle, shapeHandles, type ShapeHandle } from './canvas-geometry'
export { centered, imageFraming, placedArtwork, sameFraming, type Framing } from './image-framing'
export { layerEdge } from './layer-edge'
