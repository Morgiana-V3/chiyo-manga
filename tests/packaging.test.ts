import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { matchesGlob } from 'node:path'
import test from 'node:test'

test('便携包收录三端构建结果，跳过 out 中的旧验收工程、截图和浏览器缓存', () => {
  const { build } = JSON.parse(readFileSync('package.json', 'utf8'))
  const patterns: string[] = build.files
  const includes = (path: string) =>
    patterns.some((pattern) => !pattern.startsWith('!') && matchesGlob(path, pattern))
  for (const path of [
    'out/main/index.js',
    'out/preload/index.js',
    'out/renderer/index.html',
    'out/renderer/assets/index-123.js',
    'out/renderer/reference/sample.webp',
  ]) {
    assert.ok(includes(path), path)
  }
  for (const path of [
    'out/test.chiyo',
    'out/preview.png',
    'out/chiyo-audit-tmp/preview/test.chiyo',
    'out/chiyo-audit-tmp/appdata/chiyo-manga-dev/recovery-text.json',
    'out/inline-verify/Cache/data_0',
    'out/renderer-backup/index.html',
  ]) {
    assert.equal(includes(path), false, path)
  }
})

test('不随生产依赖解压其构建机生成的 V8 缓存', () => {
  const { build } = JSON.parse(readFileSync('package.json', 'utf8'))
  const exclusions = (build.files as string[]).filter((pattern) => pattern.startsWith('!'))
  const excluded = (file: string) =>
    exclusions.some((pattern) => matchesGlob(file, pattern.slice(1)))
  assert.ok(excluded('node_modules/ag-psd/.v8-cache'))
  assert.ok(excluded('node_modules/ag-psd/.v8-cache/v24-x64/code'))
  assert.ok(!excluded('node_modules/ag-psd/dist/index.js'))
})
