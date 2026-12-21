import { BackupError, openFile, type Problem } from './container'
import { readBackup, type Backup } from './read'

// Opens a backup away from the page, so a big one does not freeze it.
export type Answer = { ok: true; backup: Backup } | { ok: false; problem: Problem; kind: string }

self.onmessage = async ({ data }: MessageEvent<{ bytes: ArrayBuffer; password: string }>) => {
  let answer: Answer
  try {
    answer = { ok: true, backup: readBackup(await openFile(new Uint8Array(data.bytes), data.password)) }
  } catch (error) {
    answer = error instanceof BackupError ? { ok: false, problem: error.problem, kind: error.kind } : { ok: false, problem: 'damaged', kind: '' }
  }
  self.postMessage(answer)
}
