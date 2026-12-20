/** 只受理所属窗口主框架发出的请求。请求回执与单向通知随窗口关闭统一释放。 */
import { ipcMain, type BrowserWindow, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron'

import { outcome } from '@/shared/outcome'

import { failureService } from './failure'

type Handler = Parameters<typeof ipcMain.handle>[1]
type Listener = (event: IpcMainEvent, ...values: unknown[]) => void

/**
 * 建立一个桌面窗口的请求和事件注册入口。
 * @example const requests = createWindowRequests(mainWindow)
 */
const createWindowRequests = (window: BrowserWindow) => {
  const contents = window.webContents
  const channels = new Set<string>()
  const signals = new Map<string, Listener>()
  const isOwner = (event: IpcMainEvent | IpcMainInvokeEvent) =>
    !contents.isDestroyed() && event.sender === contents && event.senderFrame === contents.mainFrame

  /** 请求自动封装成业务结果，对无法处理的系统异常仅返回安全说明。 */
  const registerRequest = (channel: string, handler: Handler) => {
    ipcMain.handle(channel, async (event, ...args) => {
      if (!isOwner(event)) return outcome.failure('ACCESS_DENIED', '当前窗口无权执行此操作。')
      try {
        return outcome.success(await handler(event, ...args))
      } catch (error) {
        return failureService.report(channel, error)
      }
    })
    channels.add(channel)
  }

  /** 单向通知只处理本窗口内的编辑状态，不发送回执。 */
  const registerSignal = (channel: string, listener: Listener) => {
    const receive: Listener = (event, ...args) => {
      if (isOwner(event)) {
        listener(event, ...args)
      }
    }
    const previous = signals.get(channel)
    if (previous) {
      ipcMain.off(channel, previous)
    }
    ipcMain.on(channel, receive)
    signals.set(channel, receive)
  }

  window.once('closed', () => {
    for (const channel of channels) {
      ipcMain.removeHandler(channel)
    }
    for (const [channel, listener] of signals) {
      ipcMain.off(channel, listener)
    }
    channels.clear()
    signals.clear()
  })
  return { registerRequest, registerSignal }
}

export { createWindowRequests }
