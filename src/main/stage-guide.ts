import sharp from 'sharp'
import type { BlockingLayout } from '../shared/scene-blocking'
import { resolvedModel } from '../shared/stage-model'
import { renderStudio } from '../shared/camera-render'
import { renderStageInk, type StageInk } from '../shared/stage-ink'

// Render the resolved shot at queue time. Never send the GLB, labels, grid
// controls or a stale preview, and never squeeze a wide shot into a tall panel.
export async function stageGuideImage(
  layout?: BlockingLayout,
  size?: { width: number; height: number },
  treatment?: StageInk,
) {
  if (!layout?.lens || !layout.stage || !layout[resolvedModel])
    throw new Error('灰模参考需要连接带场景的 3D 镜头')
  if (treatment && (!layout.lens.backgroundOnly || layout.obstacles?.length))
    throw new Error('线稿和网点底图仅用于没有额外阻挡物的建筑空镜，请切回灰模或调整镜头')
  const scene = { ...layout, lens: layout.lens }
  const edge = Math.max(1280, size?.width ?? 0, size?.height ?? 0)
  const { width, height, pixels } = treatment
    ? renderStageInk(scene, edge, treatment)
    : renderStudio(scene, edge)
  const png = sharp(Buffer.from(pixels.buffer), {
    raw: { width, height, channels: 4 },
  }).removeAlpha()
  if (size) {
    if (Math.abs(Math.log(width / height / (size.width / size.height))) > 0.08)
      throw new Error('V5 画幅和灰模镜头不符，请先匹配横竖比例')
    png.resize({ ...size, fit: 'contain', background: '#eeeeee' })
  }
  return png.png().toBuffer()
}
