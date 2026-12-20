/** 连接正在运行的千代实例，供命令行检查 MCP 工具、状态和画布操作。 */
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { join, resolve } from 'node:path'
import { existsSync, mkdirSync, writeFileSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'

// 诊断时只连接现有桌面实例，避免额外启动一个工作台。
const isCheck = process.argv[2] === '--check'
const request = isCheck ? undefined : JSON.parse(process.argv[2])
const reportDirectory = process.env.CHIYO_REPORT_DIR || join(tmpdir(), 'chiyo-v01-acceptance')
const profile = join(process.env.APPDATA, 'chiyo-manga-dev')
const candidates = (existsSync(profile) ? readdirSync(profile) : [])
  .filter((name) => /^bridge-\d+\.json$/.test(name))
  .map((name) => join(profile, name))
  .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)
const alias = join(profile, 'bridge.json')
const descriptor = (isCheck ? [alias, ...candidates] : [...candidates, alias]).find((path) => {
  try {
    const entry = JSON.parse(readFileSync(path, 'utf8'))
    process.kill(entry.pid, 0)
    return resolve(entry.root).toLowerCase() === resolve('.').toLowerCase()
  } catch {
    return false
  }
})
if (!descriptor) {
  throw new Error('本项目没有运行中的千代桌面实例。请先打开软件，再从相同项目目录运行诊断。')
}
const child = spawn(process.execPath, ['scripts/mcp-bridge.mjs', descriptor], {
  stdio: ['pipe', 'pipe', 'inherit'],
  windowsHide: true,
})
const pending = new Map()
const failPending = (error) => {
  for (const { reject } of pending.values()) {
    reject(error)
  }
  pending.clear()
}
child.on('error', failPending)
child.stdin.on('error', failPending)
child.on('exit', () => failPending(new Error('千代桥接进程已退出，请检查本机 Node.js 和桌面窗口')))
const lines = createInterface({ input: child.stdout })
let sequence = 0
lines.on('line', (line) => {
  const message = JSON.parse(line)
  const callback = pending.get(message.id)
  if (callback) {
    pending.delete(message.id)
    callback.resolve(message)
  }
})
const rpc = (method, params) => {
  return new Promise((resolve, reject) => {
    const id = ++sequence
    pending.set(id, { resolve, reject })
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`)
  })
}
try {
  const initialized = await rpc('initialize', {
    protocolVersion: '2025-11-25',
    capabilities: {},
    clientInfo: { name: 'Codex live acceptance', version: '1' },
  })
  if (initialized.error) {
    throw new Error(`MCP 初始化失败：${initialized.error.message}`)
  }
  child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`)
  if (isCheck) {
    const ping = await rpc('ping')
    const list = await rpc('tools/list')
    const context = await rpc('tools/call', {
      name: 'chiyo_get_canvas',
      arguments: { item_ids: [] },
    })
    for (const message of [ping, list, context]) {
      if (message.error) {
        throw new Error(message.error.message)
      }
      if (message.result?.isError) {
        throw new Error(message.result.content[0].text)
      }
    }
    const names = list.result.tools.map((t) => t.name)
    for (const name of ['chiyo_get_canvas', 'chiyo_describe_action', 'chiyo_plan_canvas']) {
      if (!names.includes(name)) {
        throw new Error('缺少工具 ' + name + '，请重启更新后的桌面端')
      }
    }
    const report = JSON.parse(context.result.content[0].text)
    // 例行检查只输出状态，避免意外另存工程。
    process.stdout.write(
      JSON.stringify({
        ok: true,
        server: initialized.result.serverInfo,
        protocol: initialized.result.protocolVersion,
        config: descriptor === alias ? 'reusable' : 'instance',
        tools: names.length,
        view: report.view,
        canvasAvailable: !!report.canvas,
      }) + '\n',
    )
  } else {
    mkdirSync(reportDirectory, { recursive: true })
    const response = await rpc(
      request.method || 'tools/call',
      request.params || { name: request.name, arguments: request.arguments || {} },
    )
    const label = String(request.name || 'protocol').replace(/[^a-zA-Z0-9_-]/g, '_')
    const stamp = `${Date.now()}-${label}`
    for (const [index, content] of (response.result?.content || []).entries()) {
      if (content.type === 'image') {
        const path = join(
          reportDirectory,
          `${stamp}-${index}.${content.mimeType === 'image/jpeg' ? 'jpg' : 'png'}`,
        )
        writeFileSync(path, Buffer.from(content.data, 'base64'))
        content.data = `[saved image: ${path}]`
      }
    }
    writeFileSync(
      join(reportDirectory, `${stamp}.json`),
      JSON.stringify({ request, response }, null, 2),
    )
    process.stdout.write(`${JSON.stringify(response)}\n`)
  }
} finally {
  child.stdin.end()
  lines.close()
}
