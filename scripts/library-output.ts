import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

// The offline knowledge library is separate from both manuscripts and app builds.
export const libraryOutput = resolve(
  process.env.CHIYO_LIBRARY_DIR || join(homedir(), 'Documents', '千代资料库'),
)
