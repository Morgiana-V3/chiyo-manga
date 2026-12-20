/** 按本次提交的镜头参数渲染场景参考图，避开编辑器网格、控件和过期预览。 */
import sharp from 'sharp'

import { UserIssue } from '@/shared/outcome'
import type { BlockingLayout } from '@/shared/blocking/scene-blocking'
import { resolvedModel } from '@/shared/stage/stage-model'
import { renderStudio } from '@/shared/camera/camera-render'
import { renderStageInk, type StageInk } from '@/shared/stage/stage-ink'

// 排队时按最终镜头重新渲染，保留原始比例。只发送画面，避免将模型文件、操作标记或过期预览送出。
/**
 * 从灰模镜头生成取景参考 PNG，画幅与镜头不匹配时提示调整。
 * @example const png = await stageGuideImage(layout)
 */
export const stageGuideImage = async (
  layout?: BlockingLayout,
  size?: { width: number; height: number },
  treatment?: StageInk,
) => {
  if (!layout?.lens || !layout.stage || !layout[resolvedModel]) {
    throw new UserIssue('灰模参考需要连接带场景的 3D 镜头')
  }
  if (treatment && (!layout.lens.backgroundOnly || layout.obstacles?.length)) {
    throw new UserIssue('线稿和网点底图仅用于没有额外阻挡物的建筑空镜，请切回灰模或调整镜头')
  }
  const scene = { ...layout, lens: layout.lens }
  const edge = Math.max(1280, size?.width ?? 0, size?.height ?? 0)
  const { width, height, pixels } = treatment
    ? renderStageInk(scene, edge, treatment)
    : renderStudio(scene, edge)
  const png = sharp(Buffer.from(pixels.buffer), {
    raw: { width, height, channels: 4 },
  }).removeAlpha()
  if (size) {
    if (Math.abs(Math.log(width / height / (size.width / size.height))) > 0.08) {
      throw new UserIssue('V5 画幅和灰模镜头不符，请先匹配横竖比例')
    }
    png.resize({ ...size, fit: 'contain', background: '#eeeeee' })
  }
  return png.png().toBuffer()
}
