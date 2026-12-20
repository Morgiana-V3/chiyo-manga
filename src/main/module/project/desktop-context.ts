/** 为各个桌面功能绑定同一个工程和窗口，复用与渲染进程之间的页面输出协议。 */

import type { BrowserWindow } from 'electron'

import { UserIssue } from '@/shared/outcome'
import type { ArtworkView } from '@/shared/layer/layers'
import { createWindowRequests } from '@/main/lib/ipc'

import type { ProjectStore } from './project-store'

type RenderRequest = {
  pageId?: string
  panelId?: string
  view?: ArtworkView | 'edit-ink' | 'storyboard-no-text'
}

type DesktopContext = ReturnType<typeof createDesktopContext>

/**
 * 组装各桌面模块共用的窗口、工程和请求注册方法。
 * @example createDesktopContext(mainWindow, store, referenceDirectory)
 */
const createDesktopContext = (
  window: BrowserWindow,
  store: ProjectStore,
  referenceDirectory: string,
) => {
  const renderPage = async ({ pageId, panelId, view }: RenderRequest): Promise<string> => {
    const args = [pageId, panelId, view].map((part) => JSON.stringify(part) ?? 'undefined')
    const result: unknown = await window.webContents.executeJavaScript(
      'window.chiyoRenderPage(' + args.join(',') + ')',
    )
    if (typeof result !== 'string') {
      throw new UserIssue('页面渲染没有返回图像')
    }
    return result
  }
  const renderPng = async (request: RenderRequest) => {
    const url = await renderPage(request)
    const prefix = 'data:image/png;base64,'
    if (!url.startsWith(prefix)) {
      throw new UserIssue('页面渲染未返回 PNG 图像')
    }
    return Buffer.from(url.slice(prefix.length), 'base64')
  }
  return {
    window,
    store,
    referenceDirectory,
    renderPage,
    renderPng,
    ...createWindowRequests(window),
  }
}

export { createDesktopContext, type DesktopContext }
