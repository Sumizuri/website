import { BackupError } from './container'
import { numberIn } from './copies'
import { number, rows, text, texts, time, web, type Backup, type Chapter, type Kind, type Row, type Shelf, type SignIn, type Title } from './read'
import { unzip } from './zip'

// Reads the backups of Mangayomi: a zip with one JSON file in it. The app is gone, so this page never makes such a file.

const versions = ['1', '2']
// The app writes these as numbers, in this order.
const kinds: Kind[] = ['manga', 'anime', 'novel']
const statuses = ['ongoing', 'completed', 'cancelled', '', 'hiatus', 'completed']
const trackStates = ['current', 'completed', 'paused', 'dropped', 'planning', 'repeating', 'current', 'planning', 'repeating']
const trackers: Record<number, string> = { 1: 'mal', 2: 'anilist', 3: 'kitsu', 4: 'Simkl', 5: 'Trakt' }
// AniList scores are kept out of 100, and those of the others out of 10.
const hundred = new Set(['anilist'])

export async function readMangayomi(bytes: Uint8Array<ArrayBuffer>): Promise<Backup> {
  const { name, data } = await unzip(bytes, (file) => file.endsWith('.db'))
  let root: Row
  try {
    root = JSON.parse(new TextDecoder().decode(data))
  } catch {
    throw new BackupError('not-backup')
  }
  if (!versions.includes(String(root?.version)) || !['manga', 'chapters', 'settings', 'extensions'].some((part) => Array.isArray(root[part]))) throw new BackupError('not-backup')

  const chapters = group(root.chapters, 'mangaId')
  const tracks = group(root.tracks, 'mangaId')
  const visits = new Map<number, number>()
  for (const row of rows(root.history)) {
    const chapter = number(row.chapterId) ?? -1
    visits.set(chapter, Math.max(moment(row.date) ?? 0, visits.get(chapter) ?? 0))
  }

  const saved = rows(root.categories).filter((row) => text(row.name).trim()).sort((a, b) => (number(a.pos) ?? 0) - (number(b.pos) ?? 0))
  const names = new Map(saved.map((row) => [number(row.id), text(row.name).trim()]))
  const shelves = new Map<string, Shelf>()
  for (const row of saved) {
    const shelf = text(row.name).trim()
    const same = shelves.get(shelf)
    // Each kind has shelves of its own, and two of one name show as one.
    if (same) same.kind = null
    else shelves.set(shelf, { name: shelf, kind: kindOf(row.forItemType), rules: false, titles: [] })
  }

  const titles = rows(root.manga).map((row, id): Title => {
    const kind = kindOf(row.itemType)
    const own = (chapters.get(number(row.id) ?? -1) ?? []).map((chapter) => readChapter(chapter, kind, visits))
    const on = Array.isArray(row.categories) ? row.categories.map((shelf) => names.get(number(shelf)) ?? '').filter(Boolean) : []
    return {
      id,
      address: text(row.link),
      name: text(row.name).trim() || 'No name',
      kind,
      cover: web(row.imageUrl),
      // Here a favorite is a title in the library, so there is no heart to show.
      favorite: false,
      inLibrary: row.favorite !== false,
      source: text(row.source),
      site: '',
      shelves: [...new Set(on)],
      addedAt: moment(row.dateAdded),
      status: statuses[number(row.status) ?? 3] ?? '',
      summary: text(row.description).trim(),
      author: text(row.author).trim() || text(row.artist).trim(),
      genres: [...new Set(texts(row.genre).flatMap((genre) => genre.split(',')).map((genre) => genre.trim()).filter(Boolean))],
      rating: null,
      url: web(row.link),
      trackers: (tracks.get(number(row.id) ?? -1) ?? []).filter((track) => trackers[number(track.syncId) ?? 0]).map((track) => {
        const tracker = trackers[number(track.syncId)!]
        const score = Math.max(0, number(track.score) ?? 0)
        return {
          name: tracker,
          entry: number(track.mediaId) ?? 0,
          season: '',
          title: text(track.title),
          url: web(track.trackingUrl),
          status: trackStates[number(track.status) ?? 4] ?? 'planning',
          progress: number(track.lastChapterRead) ?? 0,
          total: number(track.totalChapter) || null,
          score: Math.min(100, hundred.has(tracker) ? score : score * 10),
        }
      }),
      chapters: own,
      allChapters: true,
      readCount: own.filter((chapter) => chapter.read).length,
      lastReadAt: own.reduce<number | null>((last, { readAt }) => (readAt && readAt > (last ?? 0) ? readAt : last), null),
    }
  })
  for (const title of titles) for (const shelf of title.shelves) shelves.get(shelf)!.titles.push(title.id)

  const values = new Map<number, number>()
  for (const row of rows(root.extensions_preferences)) values.set(number(row.sourceId) ?? -1, (values.get(number(row.sourceId) ?? -1) ?? 0) + 1)
  const settings = rows(root.settings)[0] ?? {}
  const set = Object.values(settings).filter((value) => value !== null).length
  const repos = ['mangaExtensionsRepo', 'novelExtensionsRepo', 'animeExtensionsRepo'].flatMap((list) => rows(settings[list])).map((row) => ({ name: text(row.name) || web(row.jsonUrl), url: web(row.jsonUrl) })).filter((repo) => repo.name)
  return {
    from: 'Mangayomi',
    app: '',
    made: madeAt(name),
    locked: null,
    titles,
    shelves: [...shelves.values()],
    lists: [],
    // The file also names every source of the repos, and only those the person added are theirs.
    sources: rows(root.extensions).filter((row) => row.isAdded === true && text(row.name)).map((row) => ({
      name: text(row.name),
      site: web(row.baseUrl),
      lang: text(row.lang),
      kind: kindOf(row.itemType),
      enabled: row.isActive !== false,
      values: values.get(number(row.id) ?? -1) ?? 0,
    })),
    repos: repos.filter((repo, index) => repos.findIndex((other) => other.url === repo.url && other.name === repo.name) === index),
    settings: set ? [{ name: 'Settings of the app', count: set }] : [],
    themes: [],
    signIns: readSignIns(settings, root.trackPreferences),
    parts: { sources: 'extensions' in root, values: 'extensions_preferences' in root, settings: 'settings' in root, signIns: 'settings' in root || 'trackPreferences' in root },
  }
}

const kindOf = (value: unknown): Kind => kinds[number(value) ?? 0] ?? 'manga'
// Times are the milliseconds, some written as text. A lone zero stands for a chapter with no date.
const moment = (value: unknown) => time(typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value)

function group(value: unknown, by: string): Map<number, Row[]> {
  const groups = new Map<number, Row[]>()
  for (const row of rows(value)) {
    const key = number(row[by])
    if (key === null) continue
    const held = groups.get(key)
    if (held) held.push(row)
    else groups.set(key, [row])
  }
  return groups
}

function readChapter(row: Row, kind: Kind, visits: Map<number, number>): Chapter {
  const name = text(row.name).trim()
  const read = row.isRead === true
  // One field says how far the person got: the page of a manga, the milliseconds of a video, and the share of a novel.
  const reached = read ? 0 : Number(text(row.lastPageRead)) || 0
  return {
    address: text(row.url),
    number: numberIn(name),
    name,
    uploadedAt: moment(row.dateUpload),
    read,
    readAt: visits.get(number(row.id) ?? -1) || null,
    position: kind === 'novel' && reached > 0 && reached < 1 ? reached : null,
    // The first page is written for every chapter that was only opened.
    page: kind === 'manga' && reached > 1 ? Math.floor(reached) : null,
    seen: kind === 'anime' && reached > 0 ? Math.floor(reached) : undefined,
    bookmarked: row.isBookmarked === true,
    season: '',
    by: text(row.scanlator).trim(),
  }
}

// The name of the file inside holds the time by the clock of the device that made it.
function madeAt(name: string): number | null {
  const parts = name.match(/(\d{4})-(\d\d)-(\d\d)_(\d\d)_(\d\d)_(\d\d)/)?.slice(1).map(Number)
  return parts ? time(new Date(parts[0], parts[1] - 1, parts[2], parts[3], parts[4], parts[5]).getTime()) : null
}

// Only where a person is signed in, never what the file holds to sign them in.
function readSignIns(settings: Row, accounts: unknown): SignIn[] {
  const sites = rows(settings.cookiesList).map((row) => text(row.host)).filter(Boolean).map((site) => ({ site, count: 1 }))
  const signedIn = rows(accounts).filter((row) => row.oAuth).map((row) => ({ site: trackerSites[number(row.syncId) ?? 0] ?? 'Tracker', count: 1 }))
  return [...sites, ...signedIn].sort((a, b) => a.site.localeCompare(b.site))
}
const trackerSites: Record<number, string> = { 1: 'myanimelist.net', 2: 'anilist.co', 3: 'kitsu.app', 4: 'simkl.com', 5: 'trakt.tv' }
