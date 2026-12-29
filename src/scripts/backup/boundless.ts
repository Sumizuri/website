import { BackupError, inflate, isGzip, keyOf } from './container'
import { number, readShelves, rows, text, texts, time, web, type Backup, type Chapter, type Row, type Title } from './read'

// Reads the backups of Boundless Reader: JSON, usually inside gzip, and sealed when the person chose a password.
// The names are those of BoundlessBackupReader.kt in the app, so a change there is made here too.

const sealedMark = 0xe1
const saltSize = 16
const nonceSize = 12
const sealSize = 16
const rounds = 100_000
const newestVersion = 1

export const isBoundlessSealed = (bytes: Uint8Array) => bytes[0] === sealedMark && bytes.length > 1 + saltSize + nonceSize + sealSize
// Mihon packs its backups the same way, but what is inside never starts with a brace there.
export const isJson = (bytes: Uint8Array) => bytes[0] === 0x7b
// Plain text that names when it was made, and has none of the names of a Sumizuri backup.
export function isBoundlessText(bytes: Uint8Array): boolean {
  const head = new TextDecoder().decode(bytes.subarray(0, 512))
  return head.includes('"exportedAt"') && !head.includes('"backupVersion"') && !head.includes('"sumizuri"')
}

export async function openBoundless(bytes: Uint8Array<ArrayBuffer>, password: string): Promise<Uint8Array<ArrayBuffer>> {
  if (!password) throw new BackupError('needs-password')
  const nonceAt = 1 + saltSize
  const bodyAt = nonceAt + nonceSize
  const key = await keyOf(password, bytes.slice(1, nonceAt), rounds)
  let packed: Uint8Array<ArrayBuffer>
  try {
    packed = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(nonceAt, bodyAt), tagLength: 128 }, key, bytes.slice(bodyAt)))
  } catch {
    // The whole file is one seal, so a changed file and a wrong password look the same.
    throw new BackupError('wrong-password')
  }
  return isGzip(packed) ? inflate([packed], 'gzip') : packed
}

export function readBoundless(bytes: Uint8Array, locked: boolean): Backup {
  let root: Row
  try {
    root = JSON.parse(new TextDecoder().decode(bytes))
  } catch {
    throw new BackupError('damaged')
  }
  const version = number(root.version)
  if (version === null || version < 1 || !Array.isArray(root.library)) throw new BackupError('not-backup')
  if (version > newestVersion) throw new BackupError('newer')

  const categories = kept(root.categories)
  const names = new Map(categories.map((row) => [text(row.id), text(row.name).trim()]))
  const visits = new Map<string, Row[]>()
  for (const row of rows(root.history)) {
    const held = visits.get(keyOfTitle(row))
    if (held) held.push(row)
    else visits.set(keyOfTitle(row), [row])
  }
  const titles = kept(root.library).filter((row) => text(row.mangaId) && text(row.title).trim()).map((row, id): Title => {
    const key = keyOfTitle(row)
    const opened = visits.get(key) ?? []
    const chapters = readChapters(opened, held(root.readChapters, key), held(root.readNumbers, key))
    return {
      id,
      address: text(row.mangaId),
      name: text(row.title).trim(),
      // A title says nothing of its kind, but its history does when it was read as a novel.
      kind: opened.some((visit) => visit.isNovel === true) ? 'novel' : 'manga',
      cover: web(row.coverUrl),
      favorite: false,
      source: text(row.sourceLabel),
      site: '',
      shelves: [...new Set(texts(row.categoryIds).map((shelf) => names.get(shelf) ?? '').filter(Boolean))],
      inLibrary: true,
      addedAt: time(row.addedAt),
      status: text(row.status).toLowerCase().replace('canceled', 'cancelled'),
      summary: '',
      author: '',
      genres: texts(row.genres),
      rating: null,
      url: web(row.mangaId),
      trackers: [],
      chapters,
      allChapters: false,
      readCount: chapters.filter((chapter) => chapter.read).length,
      lastReadAt: chapters.reduce<number | null>((last, { readAt }) => (readAt && readAt > (last ?? 0) ? readAt : last), null),
    }
  })
  const repos = kept(root.repos).filter((row) => web(row.url)).map((row) => ({ name: text(row.name) || web(row.url), url: web(row.url) }))
  return {
    from: 'Boundless Reader',
    app: '',
    made: time(root.exportedAt),
    locked,
    titles,
    shelves: readShelves({ categories }, titles),
    lists: [],
    sources: [],
    repos,
    settings: [],
    themes: [],
    signIns: [],
    parts: { sources: repos.length > 0, values: null, settings: null, signIns: null },
  }
}

// What was removed stays in the file with a mark, so other devices hear of it.
const kept = (value: unknown) => rows(value).filter((row) => row.deleted !== true)
const keyOfTitle = (row: Row) => `${text(row.extensionId)}|${text(row.mangaId)}`
const held = (value: unknown, key: string): unknown[] => {
  const list = typeof value === 'object' && value !== null ? (value as Row)[key] : null
  return Array.isArray(list) ? list : []
}

// Only the chapters a person finished or started are in the file, some with the time and how far they got.
function readChapters(visits: Row[], finished: unknown[], numbers: unknown[]): Chapter[] {
  const chapters = new Map<string, Chapter>()
  const put = (id: string, known: number | null, read: boolean, readAt: number | null, position: number | null) =>
    chapters.set(id, { address: id, number: known ?? numberIn(id), name: '', uploadedAt: null, read, readAt, position, page: null, bookmarked: false, season: '', by: '' })
  finished.forEach((id, index) => {
    // The numbers stand in the same order as the chapters, in thousandths.
    const known = numbers.length === finished.length ? number(numbers[index]) : null
    if (text(id)) put(text(id), known === null ? null : known / 1000, true, null, null)
  })
  for (const row of visits) {
    const id = text(row.chapterId)
    if (!id) continue
    const before = chapters.get(id)
    const reached = number(row.progressFraction) ?? 0
    const read = reached >= 1 || before?.read === true
    const at = Math.max(time(row.timestamp) ?? 0, before?.readAt ?? 0) || null
    put(id, before?.number ?? number(row.chapterNumber), read, at, !read && reached > 0 ? reached : null)
  }
  return [...chapters.values()].sort((a, b) => (a.number ?? Infinity) - (b.number ?? Infinity) || 0)
}

// The number in the address of a chapter, only when the address says it is one. Other digits there are often just an id.
function numberIn(id: string): number | null {
  const found = id.match(/(?:chapter|chap|ch|episode|ep)[-_. ]*(\d+(?:[.-]\d{1,2}(?!\d))?)/i)
  return found ? Number(found[1].replace('-', '.')) : null
}
