/** 将受限桌面接口暴露给隔离窗口，保留 IPC 和文件路径工具在预加载环境。 */
import { contextBridge, ipcRenderer, webUtils } from 'electron'

import { createDesktopApi } from './desktop-api'

contextBridge.exposeInMainWorld('chiyo', createDesktopApi({ ipcRenderer, webUtils }))
