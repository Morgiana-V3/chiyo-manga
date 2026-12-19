import { stageMesh } from './camera-mesh'
import { rasterCamera } from './camera-raster'
import { cameraView, type CameraScene } from './camera-stage'
import { resolvedModel, stageSurface } from './stage-model'

/** Render the panel's own projection. Keeping this independent of the editor
 * preview omits the studio floor grid and the actor/obstacle labels. */
export function renderStoryboardFrame(
  scene: CameraScene,
  aspect: number,
  edge: number,
  subjectsOnly: boolean,
) {
  const width = Math.max(1, Math.round(edge * Math.min(1, aspect)))
  const height = Math.max(1, Math.round(edge * Math.min(1, 1 / aspect)))
  const view = cameraView(scene, width / height)
  // Hide geometry before rasterization so a foreground wall cannot cut a
  // hole in a figure. Retain stage.span and use the original shot to frame it.
  const mesh = stageMesh(
    subjectsOnly ? { ...scene, [resolvedModel]: undefined, obstacles: [] } : scene,
    { faceGuides: true },
  )
  const pixels = new Uint8ClampedArray(width * height * 4)
  const { surfaces, inverseDepth } = rasterCamera(mesh, view, width, height, pixels)
  const front = (i: number, other: number) =>
    surfaces[other] !== surfaces[i] ||
    inverseDepth[i] - inverseDepth[other] > inverseDepth[i] * inverseDepth[other] * 0.065
  for (let i = 0; i < surfaces.length; i++) {
    const id = surfaces[i]
    const p = i * 4
    if (id === 0) {
      if (!subjectsOnly) {
        pixels[p] = pixels[p + 1] = pixels[p + 2] = 246
        pixels[p + 3] = 255
      }
      continue
    }
    // Reserve chroma for the cast. Keep orientation shading on props and
    // the imported stage, but not the camera editor's brown obstacle tint.
    if (id < 0) {
      const gray = id === stageSurface ? pixels[p + 1] : 60 + pixels[p + 1] * 0.85
      pixels[p] = pixels[p + 1] = pixels[p + 2] = gray
      continue
    }
    // Ink silhouettes and self-occluding limbs on the near side only.
    // Ignore the panel border, which belongs to the page layout.
    const x = i % width
    if (
      (x > 0 && front(i, i - 1)) ||
      (x + 1 < width && front(i, i + 1)) ||
      (i >= width && front(i, i - width)) ||
      (i + width < surfaces.length && front(i, i + width))
    ) {
      pixels[p] = 62
      pixels[p + 1] = 64
      pixels[p + 2] = 73
    }
  }
  return { width, height, pixels }
}
