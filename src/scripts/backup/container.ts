// Opens a file of the app: tells plain and packed files apart, unlocks a packed one with its password and unpacks it into text.
// The format is the one of BackupContainer.kt, BackupCrypto.kt and ShareFile.kt in the app, so a change there is made here too.

export type Problem = 'empty' | 'not-backup' | 'other-file' | 'needs-password' | 'wrong-password' | 'damaged' | 'newer' | 'locked-zip'

export class BackupError extends Error {
  // The kind of file it is instead, when it is a file of the app that holds something else.
  constructor(public problem: Problem, public kind = '') {
    super(problem)
  }
}

export interface Opened {
  data: Record<string, unknown>
  app: string
  made: number | null
  locked: boolean
  compressed: boolean
}

const magic = new TextEncoder().encode('SUMIZURI')
const containerVersion = 1
const shapeVersion = 1
// The most plain data one sealed piece holds, and the room its seal takes.
const pieceLimit = (1 << 20) + 64
// A file that asks for far more rounds than the app writes is not one of ours, and would only keep the browser busy.
const roundsLimit = 10_000_000

export function isPacked(bytes: Uint8Array): boolean {
  return bytes.length >= magic.length && magic.every((byte, at) => bytes[at] === byte)
}

export async function openFile(bytes: Uint8Array<ArrayBuffer>, password: string): Promise<Opened> {
  if (bytes.length === 0) throw new BackupError('empty')
  if (!isPacked(bytes)) return { ...readShape(text(bytes, 'not-backup')), locked: false, compressed: false }

  const input = new Input(bytes)
  input.take(magic.length)
  if (input.byte() > containerVersion) throw new BackupError('newer')
  const compression = input.byte()
  const encryption = input.byte()
  if (compression > 1 || encryption > 1) throw new BackupError('newer')

  let body: Uint8Array<ArrayBuffer>[]
  if (encryption === 1) {
    if (!password) throw new BackupError('needs-password')
    const rounds = input.int()
    if (rounds < 1 || rounds > roundsLimit) throw new BackupError('damaged')
    const salt = input.take(input.byte())
    const nonce = input.take(input.byte())
    if (nonce.length < 8) throw new BackupError('damaged')
    // Every piece is bound to all the bytes before the first one.
    body = await unseal(input, await keyOf(password, salt, rounds), nonce, bytes.slice(0, input.at))
  } else {
    body = [input.rest()]
  }
  const plain = compression === 1 ? await inflate(body) : join(body)
  return { ...readShape(text(plain, 'damaged')), locked: encryption === 1, compressed: compression === 1 }
}

// Reads the bytes of a file in order. Running past the end means the file was cut short.
class Input {
  at = 0
  constructor(private bytes: Uint8Array<ArrayBuffer>) {}
  get done() { return this.at >= this.bytes.length }
  take(size: number) {
    if (this.at + size > this.bytes.length) throw new BackupError('damaged')
    return this.bytes.slice(this.at, (this.at += size))
  }
  byte() { return this.take(1)[0] }
  int() { return new DataView(this.take(4).buffer).getUint32(0) }
  rest() { return this.take(this.bytes.length - this.at) }
}

export async function keyOf(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<CryptoKey> {
  const secret = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, secret, { name: 'AES-GCM', length: 256 }, false, ['decrypt'])
}

// Opens the sealed pieces in order. A wrong password fails at the first piece, and a changed file fails where it was changed.
async function unseal(input: Input, key: CryptoKey, nonce: Uint8Array<ArrayBuffer>, header: Uint8Array<ArrayBuffer>) {
  const pieces: Uint8Array<ArrayBuffer>[] = []
  for (let index = 0, last = false; !last; index++) {
    if (input.done) throw new BackupError('damaged')
    const size = input.int()
    last = input.byte() === 1
    if (size > pieceLimit) throw new BackupError('damaged')
    const sealed = input.take(size)
    const iv = nonce.slice()
    const place = new DataView(new ArrayBuffer(8))
    place.setBigUint64(0, BigInt(index))
    for (let i = 0; i < 8; i++) iv[iv.length - 8 + i] ^= place.getUint8(i)
    const additionalData = join([header, new Uint8Array(place.buffer), new Uint8Array([last ? 1 : 0])])
    try {
      pieces.push(new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData, tagLength: 128 }, key, sealed)))
    } catch {
      throw new BackupError(index === 0 ? 'wrong-password' : 'damaged')
    }
  }
  return pieces
}

export const isGzip = (bytes: Uint8Array) => bytes[0] === 0x1f && bytes[1] === 0x8b

export async function inflate(pieces: Uint8Array<ArrayBuffer>[], format: CompressionFormat = 'deflate'): Promise<Uint8Array<ArrayBuffer>> {
  try {
    return new Uint8Array(await new Response(new Blob(pieces).stream().pipeThrough(new DecompressionStream(format))).arrayBuffer())
  } catch {
    throw new BackupError('damaged')
  }
}

export const pack = (plain: Uint8Array<ArrayBuffer>, format: CompressionFormat) => new Response(new Blob([plain]).stream().pipeThrough(new CompressionStream(format))).arrayBuffer()

// Packs text into a file of the app, compressed and with no password.
export async function packFile(json: string): Promise<ArrayBuffer> {
  const body = new Uint8Array(await pack(new TextEncoder().encode(json), 'deflate'))
  return join([magic.slice(), new Uint8Array([containerVersion, 1, 0]), body]).buffer
}

function join(pieces: Uint8Array<ArrayBuffer>[]): Uint8Array<ArrayBuffer> {
  const whole = new Uint8Array(pieces.reduce((sum, piece) => sum + piece.length, 0))
  let at = 0
  for (const piece of pieces) {
    whole.set(piece, at)
    at += piece.length
  }
  return whole
}

function text(bytes: Uint8Array, problem: Problem): string {
  try {
    // The decoder also drops the mark some editors put at the start of a text file.
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    throw new BackupError(problem)
  }
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

// The outer shape every file of the app has: what it holds, which app made it, when, and the content.
function readShape(json: string): Pick<Opened, 'data' | 'app' | 'made'> {
  let root: unknown
  try {
    root = JSON.parse(json)
  } catch {
    // Text that starts like a file of the app but does not end like one was cut short.
    throw new BackupError(/^\s*\{\s*"sumizuri"/.test(json) ? 'damaged' : 'not-backup')
  }
  if (!isObject(root)) throw new BackupError('not-backup')
  // The older Flutter app wrote the content of a backup with no shape around it.
  if (typeof root.backupVersion === 'number') return { data: root, app: '', made: null }
  if (typeof root.sumizuri !== 'number') throw new BackupError('not-backup')
  if (root.sumizuri > shapeVersion) throw new BackupError('newer')
  if (root.type !== 'backup') throw new BackupError('other-file', String(root.type ?? ''))
  if (!isObject(root.data)) throw new BackupError('damaged')
  return { data: root.data, app: typeof root.app === 'string' ? root.app : '', made: typeof root.made === 'number' ? root.made : null }
}
