/** 将本地资源及字体转换为可内嵌的数据地址，供导出和复制共用。 */
import { UserIssue } from '@/shared/outcome'

/**
 * 读取资源并转换为数据地址，读取或解码失败时报告可显示的业务异常。
 * @example const dataUrl=await inlineAsset(assetUrl(asset.id))
 */
const inlineAsset = async (href: string): Promise<string> => {
  const response = await fetch(href)
  if (!response.ok) {
    throw new UserIssue('导出时无法读取画稿素材')
  }
  const blob = await response.blob()
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new UserIssue('导出时无法解码画稿素材'))
    reader.readAsDataURL(blob)
  })
}

export { inlineAsset }
