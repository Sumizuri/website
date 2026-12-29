import { linksOf, targetKinds, type Plan } from './convert'
import type { Chapter, Kind, Title } from './read'
import { toNumbers } from './trackers'

// Writes the backups of Mihon and Aniyomi, which are protobuf. The numbers of the fields are those of the backup models in the code of both apps, and mihon.ts reads the same ones.

const encoder = new TextEncoder()

// A message as it is written, in a buffer that grows. A field with nothing in it is left out, unless the other app cannot read a message without it.
class Writer {
  private bytes = new Uint8Array(256)
  private at = 0

  private room(size: number) {
    if (this.at + size <= this.bytes.length) return
    const bigger = new Uint8Array(Math.max(this.bytes.length * 2, this.at + size))
    bigger.set(this.bytes.subarray(0, this.at))
    this.bytes = bigger
  }
  private varint(value: number | bigint) {
    this.room(10)
    if (typeof value === 'bigint') {
      let left = BigInt.asUintN(64, value)
      while (left > 127n) {
        this.bytes[this.at++] = Number(left & 127n) | 128
        left >>= 7n
      }
      this.bytes[this.at++] = Number(left)
      return
    }
    let left = value
    while (left > 127) {
      this.bytes[this.at++] = (left % 128) | 128
      left = Math.floor(left / 128)
    }
    this.bytes[this.at++] = left
  }
  private tag(field: number, type: number) { this.varint(field * 8 + type) }

  whole(field: number, value: number | bigint, always = false) {
    if (!always && !value) return
    this.tag(field, 0)
    // No field here is ever below zero, and half a number cannot be written as a whole one.
    this.varint(typeof value === 'bigint' ? value : Math.max(0, Math.round(value)))
  }
  flag(field: number, value: boolean, always = false) { this.whole(field, value ? 1 : 0, always) }
  float(field: number, value: number) {
    if (!value) return
    this.tag(field, 5)
    this.room(4)
    new DataView(this.bytes.buffer).setFloat32(this.at, value, true)
    this.at += 4
  }
  text(field: number, value: string, always = false) { if (value || always) this.raw(field, encoder.encode(value)) }
  message(field: number, fill: (inner: Writer) => void) {
    const inner = new Writer()
    fill(inner)
    this.raw(field, inner.done())
  }
  raw(field: number, value: Uint8Array) {
    this.tag(field, 2)
    this.varint(value.length)
    this.room(value.length)
    this.bytes.set(value, this.at)
    this.at += value.length
  }
  done(): Uint8Array<ArrayBuffer> { return this.bytes.slice(0, this.at) }
}

// Where each kind goes: its titles, its shelves and its sources.
const places: Partial<Record<Kind, [number, number, number]>> = { manga: [1, 2, 101], anime: [501, 502, 503] }
const states: Record<string, number> = { ongoing: 1, completed: 2, cancelled: 5, hiatus: 6 }

export function makeMihonFile(plan: Plan): Uint8Array<ArrayBuffer> {
  const out = new Writer()
  for (const kind of targetKinds[plan.target]) {
    const [titleField, shelfField, sourceField] = places[kind]!
    const titles = plan.titles.filter((title) => title.kind === kind)
    const shelves = plan.shelves[kind] ?? []
    const sources = new Map<string, bigint>()
    for (const title of titles) {
      const name = title.source || plan.from
      if (!sources.has(name)) sources.set(name, sourceNumber(name))
      out.message(titleField, (row) => writeTitle(row, title, sources.get(name)!, shelves, plan))
    }
    shelves.forEach((name, order) => out.message(shelfField, (row) => {
      row.text(1, name, true)
      row.whole(2, order)
    }))
    for (const [name, id] of sources) out.message(sourceField, (row) => {
      row.text(1, name)
      row.whole(2, id, true)
    })
  }
  // Aniyomi takes a file with no such mark for one of its older ones.
  if (plan.target === 'aniyomi') out.flag(500, false, true)
  return out.done()
}

function writeTitle(row: Writer, title: Title, source: bigint, shelves: string[], plan: Plan) {
  row.whole(1, source, true)
  row.text(2, addressOf(title), true)
  row.text(3, title.name)
  row.text(5, title.author)
  row.text(6, title.summary)
  for (const genre of title.genres) row.text(7, genre)
  row.whole(8, states[title.status] ?? 0)
  row.text(9, title.cover)
  row.whole(13, title.addedAt ?? 0)

  const addresses = addressesOf(title.chapters)
  const order = placesOf(title.chapters)
  title.chapters.forEach((chapter, index) => row.message(16, (item) => {
    item.text(1, addresses[index], true)
    item.text(2, nameOf(chapter, title.kind), true)
    item.text(3, chapter.by)
    item.flag(4, chapter.read)
    item.flag(5, chapter.bookmarked)
    // The apps count pages from zero.
    item.whole(6, chapter.read ? 0 : chapter.page ? chapter.page - 1 : chapter.seen ?? 0)
    item.whole(8, chapter.uploadedAt ?? 0)
    // A chapter with no number is written as minus one, as the apps do.
    item.float(9, chapter.number ?? -1)
    item.whole(10, order[index])
  }))
  for (const shelf of title.shelves) row.whole(17, shelves.indexOf(shelf), true)
  for (const track of linksOf(title, plan.target)) row.message(18, (item) => {
    const { id, state, score } = toNumbers(track, title.kind)
    item.whole(1, id, true)
    // The apps ask the tracker for this one when it is zero.
    item.whole(2, 0, true)
    item.text(4, track.url)
    item.text(5, track.title)
    item.float(6, track.progress)
    item.whole(7, track.total ?? 0)
    item.float(8, score)
    item.whole(9, state)
    item.whole(100, track.entry)
  })
  if (!title.inLibrary) row.flag(100, false, true)
  title.chapters.forEach((chapter, index) => {
    if (!chapter.readAt) return
    row.message(104, (item) => {
      item.text(1, addresses[index], true)
      item.whole(2, chapter.readAt!, true)
    })
  })
  // Without this the app would first ask a source it does not have for the details.
  if (plan.target === 'mihon') row.flag(111, true)
}

export const addressOf = (title: Title) => title.address || title.url || `title-${title.id}`

// The apps tell chapters apart by their address alone, so each one needs its own.
export function addressesOf(chapters: Chapter[]): string[] {
  const taken = new Set<string>()
  return chapters.map((chapter, index) => {
    let address = chapter.address || `chapter-${chapter.number ?? index}`
    if (taken.has(address)) address += `#${index}`
    taken.add(address)
    return address
  })
}

// The place of each chapter in the order of the source, where the newest is the first. Seasons stay together, in the order they come in the backup.
function placesOf(chapters: Chapter[]): number[] {
  const seasons = [...new Set(chapters.map((chapter) => chapter.season))]
  const sorted = chapters.map((chapter, index) => ({ index, season: seasons.indexOf(chapter.season), number: chapter.number ?? -1 }))
    .sort((a, b) => b.season - a.season || b.number - a.number || a.index - b.index)
  const places: number[] = []
  sorted.forEach(({ index }, place) => { places[index] = place })
  return places
}

function nameOf(chapter: Chapter, kind: Kind): string {
  const name = chapter.name || (chapter.number === null ? (kind === 'anime' ? 'Episode' : 'Chapter') : `${kind === 'anime' ? 'Episode' : 'Chapter'} ${chapter.number}`)
  // These apps have no seasons inside a title, so the name says which one it is.
  return kind === 'anime' && chapter.season && !name.toLowerCase().includes(chapter.season.toLowerCase()) ? `${chapter.season} ${name}` : name
}

// A number for a source the other app does not have. It is made from the name, so two files name the same source alike.
function sourceNumber(name: string): bigint {
  let hash = 0xcbf29ce484222325n
  for (const byte of encoder.encode(`sumizuri/${name}`)) hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 0x100000001b3n)
  return BigInt.asUintN(63, hash) || 1n
}

// The manga of an Aniyomi backup, copied byte for byte: the titles, the categories, the sources and the settings of the sources. The rest is for Aniyomi alone.
const shared = new Set([1, 2, 101, 105])
export function mangaOnly(plain: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Writer()
  let at = 0
  const varint = () => {
    let value = 0
    for (let scale = 1; at < plain.length; scale *= 128) {
      const byte = plain[at++]
      value += (byte & 127) * scale
      if (byte < 128) return value
    }
    throw new Error('cut short')
  }
  while (at < plain.length) {
    const tag = varint()
    const field = Math.floor(tag / 8)
    switch (tag % 8) {
      case 0: varint(); break
      case 1: at += 8; break
      case 5: at += 4; break
      case 2: {
        const size = varint()
        if (at + size > plain.length) throw new Error('cut short')
        if (shared.has(field)) out.raw(field, plain.subarray(at, at + size))
        at += size
        break
      }
      default: throw new Error('not a backup')
    }
  }
  return out.done()
}
