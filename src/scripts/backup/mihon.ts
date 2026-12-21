import { BackupError, inflate } from './container'
import type { Backup, Chapter, Kind, Shelf, Source, Title } from './read'

// Reads the backups of Mihon and of the apps built from it, such as Komikku, which adds changed names, and Aniyomi, which adds video. They are protobuf inside gzip.
// The manga part has the numbers of MihonBackupReader.kt in the app. The video part has the numbers of Aniyomi, old and new, and what a person changed about a title has the numbers of Komikku.

export const isGzip = (bytes: Uint8Array) => bytes[0] === 0x1f && bytes[1] === 0x8b

type Value = number | bigint | Uint8Array
const decoder = new TextDecoder()

// A message read without its description: every field by its number. Numbers of 64 bits stay whole, as the ids of sources need all of them.
class Message {
  private fields = new Map<number, Value[]>()

  constructor(bytes: Uint8Array) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
    let at = 0
    const whole = () => {
      let value = 0n
      for (let shift = 0n; shift < 70n; shift += 7n) {
        if (at >= bytes.length) break
        const byte = bytes[at++]
        value |= BigInt(byte & 127) << shift
        if (byte < 128) return BigInt.asIntN(64, value)
      }
      throw new BackupError('damaged')
    }
    while (at < bytes.length) {
      const tag = Number(whole())
      const field = tag >> 3
      let value: Value
      if (field < 1) throw new BackupError('damaged')
      switch (tag & 7) {
        case 0: value = whole(); break
        case 1: value = this.within(at + 8, bytes) && view.getFloat64(at, true); at += 8; break
        case 2: {
          const size = Number(whole())
          if (size < 0) throw new BackupError('damaged')
          this.within(at + size, bytes)
          value = bytes.subarray(at, (at += size))
          break
        }
        case 5: value = this.within(at + 4, bytes) && view.getFloat32(at, true); at += 4; break
        default: throw new BackupError('damaged')
      }
      const held = this.fields.get(field)
      if (held) held.push(value)
      else this.fields.set(field, [value])
    }
  }

  private within(end: number, bytes: Uint8Array): 1 {
    if (end > bytes.length) throw new BackupError('damaged')
    return 1
  }
  has(field: number) { return this.fields.has(field) }
  texts(field: number) { return (this.fields.get(field) ?? []).flatMap((value) => (value instanceof Uint8Array ? [decoder.decode(value).trim()] : [])) }
  text(field: number) { return this.texts(field)[0] ?? '' }
  whole(field: number) { return (this.fields.get(field) ?? []).find((value) => typeof value === 'bigint') as bigint | undefined }
  number(field: number) { return Number(this.whole(field) ?? 0) }
  float(field: number) { return (this.fields.get(field) ?? []).find((value) => typeof value === 'number') as number | undefined }
  messages(field: number) { return (this.fields.get(field) ?? []).flatMap((value) => (value instanceof Uint8Array ? [new Message(value)] : [])) }
  // Numbers that repeat are written one by one, or packed into one run.
  numbers(field: number) {
    return (this.fields.get(field) ?? []).flatMap((value) => {
      if (typeof value === 'bigint') return [Number(value)]
      if (typeof value === 'number') return []
      const found: number[] = []
      for (let at = 0, one = 0, scale = 1; at < value.length; at++) {
        one += (value[at] & 127) * scale
        scale *= 128
        if (value[at] < 128) {
          found.push(one)
          one = 0
          scale = 1
        }
      }
      return found
    })
  }
}

const web = (url: string) => (/^https?:\/\//i.test(url) ? url : '')
const time = (at: number) => (at > 0 ? at : null)
const statuses: Record<number, string> = { 1: 'ongoing', 2: 'completed', 3: 'ongoing', 4: 'completed', 5: 'cancelled', 6: 'hiatus' }
// The trackers by the number the app gives them.
const trackers: Record<number, string> = { 1: 'MyAnimeList', 2: 'AniList', 3: 'Kitsu', 4: 'Shikimori', 5: 'Bangumi', 6: 'Komga', 7: 'MangaUpdates', 8: 'Kavita', 9: 'Suwayomi', 60: 'MangaDex', 101: 'Simkl', 102: 'Jellyfin' }

// The number of a chapter is kept in 32 bits, which as it is reads 90.0999984 for 90.1. Its shortest form is the number the site gave.
function shortest(value: number): number {
  for (let digits = 1; digits < 9; digits++) {
    const short = Number(value.toPrecision(digits))
    if (Math.fround(short) === value) return short
  }
  return value
}

export async function readMihon(bytes: Uint8Array<ArrayBuffer>): Promise<Backup> {
  const plain = await inflate([bytes], 'gzip')
  let root: Message
  try {
    root = new Message(plain)
  } catch {
    // Other files are packed the same way, so one that is no protobuf is not a broken backup.
    throw new BackupError('not-backup')
  }
  const known = [1, 2, 3, 101, 104, 501].some((field) => root.has(field))
  if (!known) throw new BackupError('not-backup')

  const titles: Title[] = []
  const shelves = new Map<string, Shelf>()
  const sources: Source[] = []
  const saved = new Map(root.messages(105).map((row) => [row.text(1), row.texts(2).length]))

  // One kind of media: its titles, the shelves they are on and the sources they are from.
  function add(kind: Kind, rows: Message[], categories: Message[], origins: Message[]) {
    const names = new Map(origins.map((row) => [String(row.whole(2) ?? 0n), row.text(1)]))
    for (const [id, name] of names) if (name) sources.push({ name, site: '', lang: '', kind, enabled: true, values: saved.get(`source_${id}`) ?? 0 })
    const byOrder = new Map(categories.map((row) => [row.number(2), row.text(1)]))
    for (const name of [...byOrder].sort((a, b) => a[0] - b[0]).map(([, name]) => name)) {
      const same = shelves.get(name)
      // Manga and video have shelves of their own, and two of one name show as one.
      if (same) same.kind = null
      else if (name) shelves.set(name, { name, kind, rules: false, titles: [] })
    }
    for (const row of rows) {
      const title = readTitle(row, kind, titles.length, names, byOrder)
      titles.push(title)
      for (const shelf of title.shelves) shelves.get(shelf)?.titles.push(title.id)
    }
  }

  add('manga', root.messages(1), root.messages(2), root.messages(101))
  // Older backups of Aniyomi keep the video, its shelves, its sources and the repos under other numbers.
  const older = root.has(3) || root.has(4) || root.has(103)
  const [video, videoShelves, videoSources, ...stores] = older ? [3, 4, 103, 107, 108] : [501, 502, 503, 106, 505]
  add('anime', root.messages(video), root.messages(videoShelves), root.messages(videoSources))

  const repos = stores.flatMap((field) => root.messages(field)).map((row) => ({ name: row.text(2) || row.text(1), url: web(row.text(1)) })).filter((repo) => repo.name)
  const settings = root.messages(104).length
  return {
    from: older || [500, 501, 502, 503, 505].some((field) => root.has(field)) ? 'Aniyomi' : 'Mihon',
    app: '',
    made: null,
    locked: false,
    titles,
    shelves: [...shelves.values()],
    lists: [],
    sources,
    repos: repos.filter((repo, index) => repos.findIndex((other) => other.url === repo.url && other.name === repo.name) === index),
    settings: settings ? [{ name: 'Settings of the app', count: settings }] : [],
    themes: [],
    signIns: [],
    parts: { sources: sources.length > 0, values: saved.size > 0, settings: settings > 0, signIns: null },
  }
}

function readTitle(row: Message, kind: Kind, id: number, sources: Map<string, string>, shelves: Map<number, string>): Title {
  const opened = new Map<string, number>()
  for (const visit of row.messages(104)) opened.set(visit.text(1), Math.max(visit.number(2), opened.get(visit.text(1)) ?? 0))
  const chapters = row.messages(16).map((chapter): Chapter => {
    const read = chapter.number(4) !== 0
    const number = chapter.float(9) ?? 0
    const reached = chapter.number(6)
    // Video keeps the second reached and the length. Manga keeps only the page, and not how many there are.
    const length = kind === 'anime' ? chapter.number(16) : 0
    return {
      number: number < 0 ? null : shortest(number),
      name: chapter.text(2),
      uploadedAt: time(chapter.number(8)),
      read,
      readAt: time(opened.get(chapter.text(1)) ?? 0),
      position: !read && reached > 0 && length > 0 ? Math.min(reached / length, 1) : null,
      page: !read && reached > 0 && kind === 'manga' ? reached + 1 : null,
      bookmarked: chapter.number(5) !== 0,
      season: '',
      by: chapter.text(3),
    }
  })
  return {
    id,
    // What the person changed about a title is shown in place of what the source says.
    name: row.text(800) || row.text(3) || 'No name',
    kind,
    cover: web(row.text(603)) || web(row.text(9)),
    // In these apps a favorite is a title in the library, so there is no heart to show. The mark is only written when it is not one.
    favorite: false,
    inLibrary: !row.has(100) || row.number(100) !== 0,
    source: sources.get(String(row.whole(1) ?? 0n)) ?? '',
    site: '',
    shelves: [...new Set(row.numbers(17).map((order) => shelves.get(order) ?? '').filter(Boolean))],
    addedAt: time(row.number(13)),
    status: statuses[row.number(602)] ?? statuses[row.number(8)] ?? '',
    summary: row.text(804) || row.text(6),
    author: row.text(802) || row.text(5) || row.text(801) || row.text(4),
    genres: (row.has(805) ? row.texts(805) : row.texts(7)).filter(Boolean),
    rating: null,
    url: '',
    // The apps number the status and scale the score in their own way for each tracker, so only the progress is read.
    trackers: row.messages(18).map((track) => ({
      name: trackers[track.number(1)] ?? 'Tracker',
      title: track.text(5),
      url: web(track.text(4)),
      status: '',
      progress: shortest(track.float(6) ?? 0),
      total: track.number(7) || null,
      score: 0,
    })),
    chapters,
    readCount: chapters.filter((chapter) => chapter.read).length,
    lastReadAt: chapters.reduce<number | null>((last, { readAt }) => (readAt && readAt > (last ?? 0) ? readAt : last), null),
  }
}
