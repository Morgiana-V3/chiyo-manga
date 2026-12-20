/** 确定桌面 MCP 连接描述文件的位置，关闭时只移除本实例持有的记录。 */
import { mkdirSync, readFileSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'

import { atomicFile } from '@/main/lib/atomic-file'

/**
 * 生成外部客户端启动本地 MCP 连接所需的配置。
 * @example connectionConfig(directory, root, resources)
 */
export const connectionConfig = (directory: string, root: string, resources?: string) => {
  const bridge = resources
    ? join(resources, 'mcp-bridge.mjs')
    : join(root, 'scripts', 'mcp-bridge.mjs')
  const config = (script: string, file: string) =>
    JSON.stringify(
      { mcpServers: { chiyo: { command: 'node', args: [script, join(directory, file)] } } },
      null,
      2,
    )
  const instance = config(bridge, `bridge-${process.pid}.json`)
  let persistent = bridge
  if (resources) {
    // 便携版每次启动时的解压目录可能不同。
    try {
      mkdirSync(directory, { recursive: true })
      persistent = join(directory, 'mcp-bridge.mjs')
      atomicFile.replace(persistent, readFileSync(bridge))
    } catch {
      return { mcpConfig: instance }
    }
  }
  return { mcpConfig: config(persistent, 'bridge.json'), mcpInstanceConfig: instance }
}

/**
 * 只清理内容仍属于本实例的连接文件，保留后来启动的实例。
 * @example removeOwnedDescriptor(path, descriptor)
 */
export const removeOwnedDescriptor = (path: string, descriptor: string) => {
  try {
    if (readFileSync(path, 'utf8') === descriptor) {
      unlinkSync(path)
    }
  } catch {
    /* 新实例或系统可能已替换连接文件，无需再次清理。 */
  }
}
