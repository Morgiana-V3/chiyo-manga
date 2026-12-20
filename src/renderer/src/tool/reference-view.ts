/** 计算参考图的等比适配尺寸和以指定位置为中心的缩放结果。 */
type Offset = { x: number; y: number }

/**
 * 将参考图位置限制到可查看的工作区范围。
 * @example containReference({ pos, width, height, area })
 */
export const containReference = ({
  pos,
  width,
  height,
  area,
}: {
  pos: Offset
  width: number
  height: number
  area: { width: number; height: number }
}): Offset => {
  return {
    x: Math.max(8, Math.min(area.width - width - 8, pos.x)),
    y: Math.max(42, Math.min(area.height - height - 8, pos.y)),
  }
}

/**
 * 围绕指针位置调整缩放，保持指向的图像位置稳定。
 * @example zoomAtPoint({ pos, oldZoom, newZoom, point })
 */
export const zoomAtPoint = ({
  pos,
  oldZoom,
  newZoom,
  point,
}: {
  pos: Offset
  oldZoom: number
  newZoom: number
  point: Offset
}): Offset => {
  const scale = newZoom / oldZoom
  return {
    x: point.x + (pos.x - point.x) * scale,
    y: point.y + (pos.y - point.y) * scale,
  }
}
