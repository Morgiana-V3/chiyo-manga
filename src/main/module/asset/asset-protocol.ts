/** 按工程中的素材和字体标识提供本地资源，路径由工程仓库解析。 */

import { protocol, net } from 'electron'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { readFileSync } from 'node:fs'
import { z } from 'zod'

import { ProjectStore } from '@/main/module/project'

/**
 * 为当前工程注册素材读取协议，按素材标识解析实际位置。
 * @example registerAssetProtocol(store)
 */
const registerAssetProtocol = (store: ProjectStore) => {
  protocol.handle('chiyo', (request) => {
    try {
      const url = new URL(request.url)
      if (url.host === 'font') {
        const font = store.project.fonts?.find((f) => f.id === url.pathname.slice(1))
        if (font)
          return new Response(readFileSync(join(store.directory, font.path)), {
            headers: { 'Content-Type': 'font/' + font.format, 'Access-Control-Allow-Origin': '*' },
          })
      }
      if (url.host !== 'asset') {
        return new Response('Not found', { status: 404 })
      }
      const id = z.string().uuid().parse(url.pathname.slice(1))
      return net.fetch(pathToFileURL(store.assetPath(id)).toString())
    } catch {
      return new Response('Not found', { status: 404 })
    }
  })
  return () => protocol.unhandle('chiyo')
}
export { registerAssetProtocol }
