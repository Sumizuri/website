import { BackupError } from './container'

// Reads one file out of a zip. The list at the end of a zip says where each file is and how it is packed.

export const isZip = (bytes: Uint8Array) => bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 3 && bytes[3] === 4

const endMark = 0x06054b50
const entryMark = 0x02014b50
const endSize = 22
const entrySize = 46
const startSize = 30
const longestNote = 0xffff
const plainPacking = 0
const deflatePacking = 8

export async function unzip(bytes: Uint8Array<ArrayBuffer>, fits: (name: string) => boolean): Promise<{ name: string; data: Uint8Array<ArrayBuffer> }> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  try {
    let end = bytes.length - endSize
    while (view.getUint32(end, true) !== endMark) if (--end < 0 || end < bytes.length - endSize - longestNote) throw new BackupError('damaged')
    let at = view.getUint32(end + 16, true)
    for (let left = view.getUint16(end + 10, true); left > 0; left--) {
      if (view.getUint32(at, true) !== entryMark) throw new BackupError('damaged')
      const nameSize = view.getUint16(at + 28, true)
      const name = new TextDecoder().decode(bytes.subarray(at + entrySize, at + entrySize + nameSize))
      if (fits(name)) return { name, data: await read(at) }
      at += entrySize + nameSize + view.getUint16(at + 30, true) + view.getUint16(at + 32, true)
    }
  } catch (error) {
    // Reading past the end means the file was cut short.
    throw error instanceof BackupError ? error : new BackupError('damaged')
  }
  throw new BackupError('not-backup')

  async function read(entry: number): Promise<Uint8Array<ArrayBuffer>> {
    if (view.getUint16(entry + 8, true) & 1) throw new BackupError('locked-zip')
    const packing = view.getUint16(entry + 10, true)
    const start = view.getUint32(entry + 42, true)
    const from = start + startSize + view.getUint16(start + 26, true) + view.getUint16(start + 28, true)
    const body = bytes.slice(from, from + view.getUint32(entry + 20, true))
    if (packing === plainPacking) return body
    if (packing !== deflatePacking) throw new BackupError('damaged')
    // More browsers open gzip than the bare packing of a zip. The two only differ in the start and the end, and the end lets the browser check that nothing is broken.
    const head = new Uint8Array([0x1f, 0x8b, 8, 0, 0, 0, 0, 0, 0, 255])
    const tail = new Uint8Array(8)
    tail.set(bytes.subarray(entry + 16, entry + 20))
    tail.set(bytes.subarray(entry + 24, entry + 28), 4)
    try {
      return new Uint8Array(await new Response(new Blob([head, body, tail]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())
    } catch {
      throw new BackupError('damaged')
    }
  }
}
