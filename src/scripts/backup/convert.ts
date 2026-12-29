import { foldCopies } from './copies'
import { count } from './dom'
import type { Backup, Chapter, Kind, Repo, Title, Tracker } from './read'
import { trackerKnown } from './trackers'

// Works out what a file for another app would hold before it is made, so the page can say what goes along and what stays behind.

export type Target = 'sumizuri' | 'mihon' | 'aniyomi'
export interface Choices { outside: boolean; trackers: boolean; favorites: boolean }
export interface Line { name: string; amount: number | null; note: string }
export interface Plan {
  target: Target
  // The app the backup is from, as titles with no source are filed under it.
  from: Backup['from']
  titles: Title[]
  // The shelves for each kind, in the order of the backup.
  shelves: Partial<Record<Kind, string[]>>
  going: Line[]
  staying: Line[]
  // The places the app gets sources from, which only another app that uses the same ones can bring.
  repos: Repo[]
  // The sources the titles are from, which the other app may not have.
  sources: string[]
}

export const targetName: Record<Target, string> = { sumizuri: 'Sumizuri', mihon: 'Mihon', aniyomi: 'Aniyomi' }
export const targetKinds: Record<Target, Kind[]> = { sumizuri: ['manga', 'novel', 'anime'], mihon: ['manga'], aniyomi: ['manga', 'anime'] }
export const favoritesShelf = 'Favorites'

// The links the other app can hold: one for each tracker it knows, the one for the whole title before one for a season. Sumizuri holds one for each season too.
export function linksOf(title: Title, target: Target): Tracker[] {
  const usable = title.trackers.filter((track) => trackerKnown(track) && !(track.name === 'mangabaka' && (target === 'aniyomi' || title.kind === 'anime')))
  const taken = new Set<string>()
  return usable.sort((a, b) => Number(Boolean(a.season)) - Number(Boolean(b.season))).filter((track) => {
    const place = target === 'sumizuri' ? `${track.name} ${track.season}` : track.name
    return !taken.has(place) && taken.add(place)
  })
}

export function planFor(backup: Backup, target: Target, choices: Choices): Plan {
  const kinds = targetKinds[target]
  const ours = target === 'sumizuri'
  const fits = backup.titles.filter((title) => kinds.includes(title.kind))
  const kept = fits.filter((title) => title.inLibrary || choices.outside)
  const titles = kept.map((title): Title => ({
    ...title,
    shelves: [...new Set([...title.shelves.map((name) => name.trim()).filter(Boolean), ...(choices.favorites && title.favorite && !ours ? [favoritesShelf] : [])])],
    trackers: choices.trackers ? title.trackers : [],
    // Sumizuri keeps one of each chapter, and the other apps every copy a group made.
    chapters: ours ? foldCopies(title.chapters, title.kind) : title.chapters,
  }))

  const started = (chapter: Chapter) => !chapter.read && (chapter.position !== null || chapter.page !== null || chapter.seen !== undefined)
  const placed = (chapter: Chapter) => (ours ? chapter.position !== null : chapter.page !== null || chapter.seen !== undefined)
  const amount = (list: Title[], of: (title: Title) => number) => list.reduce((sum, title) => sum + of(title), 0)
  const chapters = (list: Title[], fit: (chapter: Title['chapters'][number]) => boolean) => amount(list, (title) => title.chapters.filter(fit).length)
  const words: Record<Kind, (held: number) => string> = { manga: (held) => `${held.toLocaleString('en')} manga`, novel: (held) => count(held, 'novel'), anime: (held) => count(held, 'video') }
  const kindNote = kinds.map((kind) => [titles.filter((title) => title.kind === kind).length, kind] as const).filter(([held]) => held).map(([held, kind]) => words[kind](held)).join(', ')
  const video = titles.some((title) => title.kind === 'anime')
  const shelves: Plan['shelves'] = {}
  for (const kind of kinds) {
    const used = new Set(titles.filter((title) => title.kind === kind).flatMap((title) => title.shelves))
    // An empty shelf goes along to the other apps, but not one that would fill itself, as it would stay empty over there. Sumizuri only makes shelves that hold something.
    const ordered = backup.shelves.filter((shelf) => used.has(shelf.name) || (!ours && !shelf.rules && !shelf.titles.length && (shelf.kind === kind || (!shelf.kind && kind === 'manga')))).map((shelf) => shelf.name)
    shelves[kind] = [...new Set([...ordered, ...used])]
  }
  const links = amount(titles, (title) => linksOf(title, target).length)
  const cut = isCut(backup, target)
  // The repos of Mihon hold sources only its own apps can run.
  const repos = ours && backup.from === 'Boundless Reader' ? backup.repos : []

  const going: Line[] = [
    { name: 'Titles', amount: titles.length, note: kindNote },
    { name: video ? 'Chapters and episodes' : 'Chapters', amount: chapters(titles, () => true), note: `${chapters(titles, (chapter) => chapter.read).toLocaleString('en')} read` },
    { name: 'Bookmarks', amount: chapters(titles, (chapter) => chapter.bookmarked), note: '' },
    { name: 'Places inside a chapter', amount: cut ? 0 : chapters(titles, (chapter) => started(chapter) && placed(chapter)), note: '' },
    { name: 'Dates in the history', amount: chapters(titles, (chapter) => chapter.readAt !== null && (chapter.read || !ours)), note: '' },
    { name: 'Shelves', amount: new Set(Object.values(shelves).flat()).size, note: ours ? '' : 'Called categories there' },
    { name: 'Tracker links', amount: cut ? amount(titles, (title) => title.trackers.length) : links, note: '' },
    { name: 'Repos', amount: repos.length, note: 'Where your sources come from' },
  ]

  const missing = (kind: Kind) => backup.titles.filter((title) => title.kind === kind && !kinds.includes(kind)).length
  const hearts = titles.filter((title) => title.favorite).length
  const staying: Line[] = [
    { name: 'Novels', amount: missing('novel'), note: `${targetName[target]} has no novels` },
    { name: 'Video', amount: missing('anime'), note: `${targetName[target]} plays no video` },
    { name: 'Titles outside the library', amount: fits.length - kept.length, note: 'Switched off above' },
    // Mihon keeps the page or second and Sumizuri how far through it was, and one does not give the other.
    { name: 'Places inside a chapter', amount: cut ? 0 : chapters(titles, (chapter) => started(chapter) && !placed(chapter)), note: 'These chapters open at the start' },
    { name: 'Favorites', amount: choices.favorites || ours ? 0 : hearts, note: 'Switched off above' },
    { name: 'Shelves that fill themselves', amount: backup.shelves.filter((shelf) => shelf.rules).length, note: 'Only titles you put on them by hand go along' },
    { name: 'Empty shelves', amount: ours ? backup.shelves.filter((shelf) => !shelf.titles.length).length : 0, note: '' },
    { name: 'Second copies of a chapter', amount: chapters(kept, () => true) - chapters(titles, () => true), note: 'The one you read stays' },
    { name: 'Lists', amount: backup.lists.length, note: '' },
    { name: 'Tracker links', amount: cut ? 0 : amount(kept, (title) => title.trackers.length) - links, note: choices.trackers ? 'For a tracker or a season it cannot link' : 'Switched off above' },
    { name: cut ? 'App settings and repos' : repos.length ? 'Settings of the app' : 'Sources, settings and site logins', amount: null, note: `Set up again in ${targetName[target]}` },
  ]
  return {
    target,
    from: backup.from,
    titles: ours ? inShelfOrder(titles, shelves) : titles,
    shelves,
    going: going.filter((line) => line.amount),
    staying: staying.filter((line) => line.amount === null || line.amount > 0),
    repos,
    sources: cut ? [] : [...new Set(titles.map((title) => title.source || (ours ? '' : backup.from)).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
  }
}

// An Aniyomi backup is cut for Mihon and not written anew, so what is about the manga stays as it was.
export const isCut = (backup: Backup, target: Target) => backup.from === 'Aniyomi' && target === 'mihon'

// Sumizuri makes the shelves in the order it meets them, so a title of each shelf comes first, in the order of the shelves.
function inShelfOrder(titles: Title[], shelves: Plan['shelves']): Title[] {
  const order = [...new Set(Object.values(shelves).flat())]
  const sorted = titles.map((title) => ({ ...title, shelves: [...title.shelves].sort((a, b) => order.indexOf(a) - order.indexOf(b)) }))
  const first = new Set<Title>()
  for (const shelf of order) {
    const on = sorted.filter((title) => title.shelves.includes(shelf))
    if (on.length) first.add(on.reduce((best, title) => (title.shelves.length < best.shelves.length ? title : best)))
  }
  return [...first, ...sorted.filter((title) => !first.has(title))]
}
