import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { projectSchema, validateProject, type Project } from '../shared/model'
import { withProjectZip, writeProjectZip } from './project-zip'

export interface ArchiveSource {
  writeTo(destination: string): string
}

function assets(project: Project) {
  return [
    ...project.assets.map(({ id, name, sha256 }) => ({
      path: 'assets/' + id + '.png',
      name,
      sha256,
    })),
    ...(project.fonts ?? []),
  ]
}

function digest(data: Uint8Array) {
  return createHash('sha256').update(data).digest('hex')
}

// The destination is always a new temporary file. Supply one asset at a time
// and hash exactly the bytes written, not a second in-memory copy of the book.
export function projectArchiveSource(project: Project, directory: string): ArchiveSource {
  function* entries(): Generator<[string, Uint8Array]> {
    yield ['project.json', Buffer.from(JSON.stringify(project))]
    for (const item of assets(project)) {
      const bytes = readFileSync(join(directory, item.path))
      if (digest(bytes) !== item.sha256)
        throw new Error('本机素材与工程记录不符，已取消保存。' + item.path)
      yield [item.path, bytes]
    }
  }
  return { writeTo: (path) => writeProjectZip(path, entries()) }
}

export function readProjectArchive(path: string) {
  return withProjectZip(path, (read) => {
    const manifest = read('project.json')
    if (!manifest) throw new Error('不是有效的 Chiyo 工程')
    const project = projectSchema.parse(JSON.parse(manifest.toString('utf8')))
    validateProject(project)
    const entries = assets(project)
    function load(fetch: typeof read, item: (typeof entries)[number]) {
      const data = fetch(item.path)
      if (!data || digest(data) !== item.sha256) {
        throw new Error('素材或字体损坏或缺失：' + item.name)
      }
      return data
    }
    // Validate the complete input BEFORE it can replace any local assets.
    for (const item of entries) load(read, item)

    return {
      project,
      // Never hold a file descriptor across the interactive merge dialog. Check
      // the exact bytes again for any assets actually read after that dialog.
      copyAssets(
        needs: (path: string, hash: string) => boolean,
        write: (path: string, bytes: Buffer) => void,
      ) {
        const needed = entries.filter((item) => needs(item.path, item.sha256))
        if (needed.length)
          withProjectZip(path, (fetch) => {
            for (const item of needed) write(item.path, load(fetch, item))
          })
      },
      // Compatibility for existing one-off project exporters. The app uses copyAssets.
      get files(): Record<string, Uint8Array> {
        return withProjectZip(path, (fetch) => {
          const files: Record<string, Uint8Array> = { 'project.json': manifest }
          for (const item of entries) files[item.path] = load(fetch, item)
          return files
        })
      },
    }
  })
}
