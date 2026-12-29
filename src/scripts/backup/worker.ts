import { isBoundlessSealed, isBoundlessText, isJson, openBoundless, readBoundless } from './boundless'
import { BackupError, inflate, isGzip, openFile, pack, packFile, type Problem } from './container'
import { readMangayomi } from './mangayomi'
import { readMihon } from './mihon'
import type { Plan } from './convert'
import { makeMihonFile, mangaOnly } from './mihonfile'
import { readBackup, type Backup } from './read'
import { sumizuriText } from './sumizurifile'
import { isZip } from './zip'

// Opens a backup away from the page, so a big one does not freeze it. It also makes the files for other apps, for the same reason.
export type Answer = { ok: true; backup: Backup } | { ok: false; problem: Problem; kind: string }
export type Made = { ok: true; file: ArrayBuffer } | { ok: false }
type Asked = { bytes: ArrayBuffer; password: string } | { plan: Plan } | { cut: ArrayBuffer }

// Tells the apps apart by the first bytes of the file.
export async function read(bytes: Uint8Array<ArrayBuffer>, password: string): Promise<Backup> {
  if (isGzip(bytes)) {
    const plain = await inflate([bytes], 'gzip')
    return isJson(plain) ? readBoundless(plain, false) : readMihon(plain)
  }
  if (isZip(bytes)) return readMangayomi(bytes)
  if (isBoundlessSealed(bytes)) return readBoundless(await openBoundless(bytes, password), true)
  if (isBoundlessText(bytes)) return readBoundless(bytes, false)
  return readBackup(await openFile(bytes, password))
}

async function make(asked: { plan: Plan } | { cut: ArrayBuffer }) {
  if ('plan' in asked && asked.plan.target === 'sumizuri') return packFile(sumizuriText(asked.plan))
  const plain = 'plan' in asked ? makeMihonFile(asked.plan) : mangaOnly(await inflate([new Uint8Array(asked.cut)], 'gzip'))
  return pack(plain, 'gzip')
}

self.onmessage = async ({ data }: MessageEvent<Asked>) => {
  if (!('bytes' in data)) {
    try {
      const file = await make(data)
      self.postMessage({ ok: true, file } satisfies Made, { transfer: [file] })
    } catch {
      self.postMessage({ ok: false } satisfies Made)
    }
    return
  }
  let answer: Answer
  try {
    const bytes = new Uint8Array(data.bytes)
    answer = { ok: true, backup: await read(bytes, data.password) }
  } catch (error) {
    answer = error instanceof BackupError ? { ok: false, problem: error.problem, kind: error.kind } : { ok: false, problem: 'damaged', kind: '' }
  }
  self.postMessage(answer)
}
