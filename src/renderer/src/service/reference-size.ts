/** 查询内置漫画示例的固有尺寸，索引由 library:sync 从原图提取。 */
import dimensions from './reference-sizes.generated.json'

type Size = { width: number; height: number }
const sizes: Readonly<Record<string, Size>> = dimensions

/**
 * 按内置参考图路径查找像素尺寸，未收录时返回 undefined。
 * @example referenceSize(file)
 */
const referenceSize = (file?: string) => {
  if (!file) return
  return sizes[file.replace(/^\.\/reference\//, '')]
}
export { referenceSize }
