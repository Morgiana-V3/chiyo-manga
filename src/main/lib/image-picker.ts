/** 桌面图片选择器。取消选择时返回 null，调用方保留当前画稿。 */

import { BrowserWindow, dialog } from 'electron'

/**
 * 让用户选择一张图片，取消时返回 null。
 * @example const path = await chooseImage(mainWindow, '选择底稿')
 */
const chooseImage = async (window: BrowserWindow, title: string) => {
  const picked = await dialog.showOpenDialog(window, {
    title,
    properties: ['openFile'],
    filters: [{ name: '图片', extensions: ['png', 'webp', 'jpg', 'jpeg'] }],
  })
  return picked.canceled ? null : picked.filePaths[0]
}

export { chooseImage }
