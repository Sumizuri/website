import { isBoundlessSealed, isBoundlessText, isJson, openBoundless, readBoundless } from './boundless'
import { BackupError, inflate, isGzip, openFile, type Problem } from './container'
import { readMihon } from './mihon'
import { readBackup, type Backup } from './read'

// Opens a backup away from the page, so a big one does not freeze it.
export type Answer = { ok: true; backup: Backup } | { ok: false; problem: Problem; kind: string }

// Tells the apps apart by the first bytes of the file.
export async function read(bytes: Uint8Array<ArrayBuffer>, password: string): Promise<Backup> {
  if (isGzip(bytes)) {
    const plain = await inflate([bytes], 'gzip')
    return isJson(plain) ? readBoundless(plain, false) : readMihon(plain)
  }
  if (isBoundlessSealed(bytes)) return readBoundless(await openBoundless(bytes, password), true)
  if (isBoundlessText(bytes)) return readBoundless(bytes, false)
  return readBackup(await openFile(bytes, password))
}

self.onmessage = async ({ data }: MessageEvent<{ bytes: ArrayBuffer; password: string }>) => {
  let answer: Answer
  try {
    const bytes = new Uint8Array(data.bytes)
    answer = { ok: true, backup: await read(bytes, data.password) }
  } catch (error) {
    answer = error instanceof BackupError ? { ok: false, problem: error.problem, kind: error.kind } : { ok: false, problem: 'damaged', kind: '' }
  }
  self.postMessage(answer)
}
