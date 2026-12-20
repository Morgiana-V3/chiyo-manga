/** 提供无需图层或工程对象的多边形面积计算与画格轮廓校验。 */

export type Point = [number, number]

/**
 * 计算多边形面积，面积单位为输入坐标单位的平方。
 * @example area([[0, 0], [2, 0], [0, 1]])
 */
export const area = (points: Point[]): number => {
  return (
    Math.abs(
      points.reduce((sum, [x, y], i) => {
        const next = points[(i + 1) % points.length]
        return sum + x * next[1] - y * next[0]
      }, 0),
    ) / 2
  )
}

/**
 * 检查画格顶点数、面积和边界是否满足可用条件。
 * @example validPanel(points)
 */
export const validPanel = (points: Point[]): boolean => {
  if (points.length < 3 || area(points) < 0.0001) return false
  let sign = 0
  for (let i = 0; i < points.length; i++) {
    const a = points[i]
    const b = points[(i + 1) % points.length]
    const c = points[(i + 2) % points.length]
    if (a.some((n) => !Number.isFinite(n) || n < 0 || n > 1)) return false
    const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])
    if (Math.abs(cross) < 1e-10) {
      continue
    }
    if (sign && Math.sign(cross) !== sign) return false
    sign = Math.sign(cross)
  }
  // 拒绝自交多边形，包括每个转角同向的星形。
  for (let i = 0; i < points.length; i++) {
    const a = points[i]
    const b = points[(i + 1) % points.length]
    for (let j = i + 2; j < points.length; j++) {
      if (i === 0 && j === points.length - 1) {
        continue
      }
      const c = points[j]
      const d = points[(j + 1) % points.length]
      const side = (p: Point, q: Point, r: Point) =>
        (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])
      if (side(a, b, c) * side(a, b, d) <= 0 && side(c, d, a) * side(c, d, b) <= 0) return false
    }
  }
  return !!sign
}
