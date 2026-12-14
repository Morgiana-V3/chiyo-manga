import { existsSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { textDraftSchema, type TextDrafts } from '../shared/model'

// Separate from the project, undo history, MCP snapshots and exported archives.
// Only the currently open document has a recovery slot.
export class TextDraftRecovery {
  private readonly path: string
  private readonly temporary: string
  constructor(directory: string) {
    this.path = join(directory, 'recovery-text.json')
    this.temporary = this.path + '.tmp'
  }
  read(projectId: string): TextDrafts | undefined {
    for (const file of [this.path, this.temporary]) {
      if (!existsSync(file)) continue
      try {
        const drafts = textDraftSchema.parse(JSON.parse(readFileSync(file, 'utf8')))
        if (drafts.projectId === projectId) return drafts
      } catch {
        // A damaged recovery record must never block opening the document.
      }
    }
  }
  write(projectId: string, input: unknown) {
    const drafts = textDraftSchema.parse(input)
    if (drafts.projectId !== projectId) return
    if (!drafts.scripts.length && !drafts.lettering.length) return this.clear()
    writeFileSync(this.temporary, JSON.stringify(drafts), { encoding: 'utf8', mode: 0o600 })
    renameSync(this.temporary, this.path)
  }
  clear() {
    for (const path of [this.path, this.temporary]) if (existsSync(path)) unlinkSync(path)
  }
}
