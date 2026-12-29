import { BackupError, type Opened } from './container'

// The content of a backup, read without trusting it: a missing or odd part becomes empty instead of stopping the page.
// The names of the fields are those of BackupWriter.kt in the app.

export type Kind = 'manga' | 'novel' | 'anime'

export interface Chapter {
  // What the source calls it, which is only used to make a file for another app.
  address: string
  // Null when the backup has no number for it.
  number: number | null
  name: string
  uploadedAt: number | null
  read: boolean
  readAt: number | null
  // How far the reader got, from 0 to 1.
  position: number | null
  // The page the reader was on, for apps that do not keep how many pages there are.
  page: number | null
  // The milliseconds that were played, for a video whose length the backup does not say.
  seen?: number
  bookmarked: boolean
  season: string
  // The group that made this copy of it.
  by: string
}
// The entry is the number the tracker gives the title.
export interface Tracker { name: string; entry: number; season: string; title: string; url: string; status: string; progress: number; total: number | null; score: number }
export interface Title {
  id: number
  address: string
  name: string
  kind: Kind
  cover: string
  favorite: boolean
  source: string
  site: string
  shelves: string[]
  inLibrary: boolean
  addedAt: number | null
  status: string
  summary: string
  author: string
  genres: string[]
  rating: number | null
  url: string
  trackers: Tracker[]
  chapters: Chapter[]
  // False when the backup only names the chapters the person opened, so how many there are is not known.
  allChapters: boolean
  readCount: number
  lastReadAt: number | null
}
// A shelf with rules fills itself in the app, so the backup only names the titles put on it by hand.
export interface Shelf { name: string; kind: Kind | null; rules: boolean; titles: number[] }
export interface ListItem { name: string; kind: Kind; note: string; title: number | null }
export interface TitleList { name: string; about: string; items: ListItem[] }
export interface Source { name: string; site: string; lang: string; kind: Kind; enabled: boolean; values: number }
export interface Repo { name: string; url: string }
// A part of the settings by the name the app gives it, and how many choices are in it. What was chosen never leaves the worker, as it could be a password.
export interface SettingGroup { name: string; count: number }
export interface SignIn { site: string; count: number }

export interface Backup {
  // The app the backup is from, and its version when the file says it.
  from: 'Sumizuri' | 'Mihon' | 'Aniyomi' | 'Mangayomi' | 'Boundless Reader'
  app: string
  made: number | null
  // Whether it has a password. Null for an app that has none for its backups.
  locked: boolean | null
  titles: Title[]
  shelves: Shelf[]
  lists: TitleList[]
  sources: Source[]
  repos: Repo[]
  settings: SettingGroup[]
  // The themes the person made, by name.
  themes: string[]
  signIns: SignIn[]
  // Which of the parts a person can leave out are in the backup. Null for a part the app never puts in.
  parts: { sources: boolean; values: boolean | null; settings: boolean | null; signIns: boolean | null }
}

export type Row = Record<string, unknown>
const backupVersion = 3
const kinds: Kind[] = ['manga', 'novel', 'anime']

export const text = (value: unknown) => (typeof value === 'string' ? value : '')
export const number = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null)
export const rows = (value: unknown): Row[] => (Array.isArray(value) ? value.filter((row) => typeof row === 'object' && row !== null && !Array.isArray(row)) : [])
export const texts = (value: unknown) => (Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && item !== '') : [])
const kindOf = (value: unknown): Kind | null => kinds.find((kind) => kind === text(value).toLowerCase()) ?? null
// Only addresses of the web are kept, as a backup could hold a link that runs code.
export const web = (value: unknown) => (/^https?:\/\//i.test(text(value).trim()) ? text(value).trim() : '')
// A time that names no zone is read by the clock of this device, as the app does.
export const time = (value: unknown) => {
  const at = typeof value === 'number' ? value : text(value) ? Date.parse(text(value)) : NaN
  return Number.isFinite(at) && at > 0 ? at : null
}

export function readBackup(file: Opened): Backup {
  const root = file.data
  const version = number(root.backupVersion)
  if (version === null) throw new BackupError('not-backup')
  if (version > backupVersion) throw new BackupError('newer')

  const titles = rows(root.libraryEntries).map(readTitle)
  const byName = new Map<string, number>()
  for (const title of titles) if (!byName.has(nameKey(title.name, title.kind))) byName.set(nameKey(title.name, title.kind), title.id)
  const values = new Map<string, number>()
  for (const row of rows(root.sourceValues)) values.set(text(row.scope), (values.get(text(row.scope)) ?? 0) + 1)

  return {
    from: 'Sumizuri',
    app: file.app,
    made: file.made ?? time(root.createdAt),
    locked: file.locked,
    titles,
    shelves: readShelves(root, titles),
    lists: rows(root.lists).filter((row) => text(row.name)).sort((a, b) => (number(a.order) ?? 0) - (number(b.order) ?? 0)).map((row) => ({
      name: text(row.name),
      about: text(row.about),
      items: rows(row.titles).filter((item) => text(item.name)).map((item) => {
        const kind = kinds[number(item.kind) ?? 0] ?? 'manga'
        return { name: text(item.name), kind, note: text(item.note), title: byName.get(nameKey(text(item.name), kind)) ?? null }
      }),
    })),
    sources: rows(root.sources).filter((row) => text(row.name)).map((row) => ({
      name: text(row.name),
      site: web(row.baseUrl),
      lang: text(row.lang),
      kind: kindOf(row.mediaType) ?? 'manga',
      enabled: row.enabled !== false,
      values: values.get(text(row.id)) ?? 0,
    })),
    repos: rows(root.repos).filter((row) => text(row.url)).map((row) => ({ name: text(row.name) || text(row.url), url: web(row.url) })),
    settings: readSettings(root.settings),
    themes: readThemes(root.settings),
    signIns: readSignIns(root.cookies),
    parts: { sources: 'sources' in root, values: 'sourceValues' in root, settings: 'settings' in root, signIns: 'cookies' in root },
  }
}

const nameKey = (name: string, kind: Kind) => `${kind}:${name.trim().toLowerCase()}`

function readTitle(row: Row, id: number): Title {
  // The older app kept the times of reading apart from the chapters.
  const sittings = new Map<string, number>()
  for (const sitting of rows(row.sessions)) {
    const at = time(sitting.readAt)
    if (at) sittings.set(text(sitting.url), Math.max(at, sittings.get(text(sitting.url)) ?? 0))
  }
  let readCount = 0
  let lastReadAt: number | null = null
  const chapters = rows(row.chapters).map((chapter): Chapter => {
    const read = chapter.consumed === true
    const readAt = read ? time(chapter.consumedAt) ?? sittings.get(text(chapter.url)) ?? null : null
    const position = number(chapter.progressPosition)
    if (read) readCount++
    if (readAt && readAt > (lastReadAt ?? 0)) lastReadAt = readAt
    return {
      address: text(chapter.url),
      number: number(chapter.number) ?? 0,
      name: text(chapter.title),
      uploadedAt: time(chapter.dateUploaded),
      read,
      readAt,
      position: !read && position && position > 0 ? Math.min(position, 1) : null,
      page: null,
      bookmarked: chapter.bookmarked === true,
      season: text(chapter.seasonName) || (text(chapter.season) ? `Season ${text(chapter.season)}` : ''),
      by: '',
    }
  })
  return {
    id,
    address: text(row.externalId),
    name: text(row.title) || 'No name',
    kind: kindOf(row.mediaType) ?? 'manga',
    cover: web(row.coverUrl),
    favorite: row.favorite === true,
    source: text(row.sourceName),
    site: web(row.sourceBaseUrl),
    shelves: texts(row.categoryNames),
    inLibrary: row.inLibrary !== false,
    addedAt: time(row.addedAt),
    status: text(row.status).toLowerCase(),
    summary: text(row.summary).trim(),
    author: text(row.author),
    genres: texts(row.genres),
    rating: number(row.rating),
    url: web(row.webUrl),
    trackers: rows(row.trackers).filter((track) => text(track.tracker)).map((track) => ({
      name: text(track.tracker),
      entry: number(track.remoteId) ?? 0,
      season: text(track.season),
      title: text(track.remoteName),
      url: web(track.remoteUrl),
      status: text(track.status).toLowerCase() || 'planning',
      progress: number(track.progress) ?? 0,
      total: number(track.remoteTotal),
      score: number(track.score) ?? 0,
    })),
    chapters,
    allChapters: true,
    readCount,
    lastReadAt,
  }
}

export function readShelves(root: Row, titles: Title[]): Shelf[] {
  const shelves = new Map<string, Shelf>()
  const saved = rows(root.categories).filter((row) => text(row.name).trim()).sort((a, b) => (number(a.sortOrder) ?? 0) - (number(b.sortOrder) ?? 0))
  for (const row of saved) shelves.set(text(row.name).trim(), { name: text(row.name).trim(), kind: kindOf(row.mediaType), rules: text(row.conditions).trim() !== '', titles: [] })
  for (const title of titles) {
    for (const name of new Set(title.shelves.map((shelf) => shelf.trim()).filter(Boolean))) {
      if (!shelves.has(name)) shelves.set(name, { name, kind: null, rules: false, titles: [] })
      shelves.get(name)!.titles.push(title.id)
    }
  }
  return [...shelves.values()]
}

// Where the settings belong, by how their names start. The first match counts.
const settingGroups: [RegExp, string][] = [
  [/^theme|^app\.oled/, 'Theme'],
  [/^(layout|app)\./, 'Layout and language'],
  [/^library\.update\./, 'Library updates'],
  [/^library\./, 'Library'],
  [/^reader\./, 'Reader'],
  [/^player\./, 'Player'],
  [/^controls\./, 'Keys and gestures'],
  [/^(browse|search)\./, 'Browse'],
  [/^(history|updates)\./, 'History and updates'],
  [/^(profile|stats)/, 'Profile'],
  [/^downloads\./, 'Downloads'],
  [/^(security|content)\./, 'Security and privacy'],
  [/^tracker\./, 'Trackers'],
  [/^backup\./, 'Backup and restore'],
  [/^cache\./, 'Storage'],
  [/^(network|web)\./, 'Network'],
  [/^(title|cover)\./, 'Changes to titles'],
  [/^(debug|experimental)\./, 'Advanced'],
]
// Notes the app keeps for itself, such as where a list was left or what it already looked up.
const ownNotes = 'Things the app remembers'

const settingRows = (value: unknown) => (typeof value === 'object' && value !== null && !Array.isArray(value) ? Object.entries(value).filter(([, held]) => held !== null) : [])

function readSettings(value: unknown): SettingGroup[] {
  const groups = new Map<string, number>()
  for (const [key] of settingRows(value)) {
    const name = settingGroups.find(([start]) => start.test(key))?.[1] ?? ownNotes
    groups.set(name, (groups.get(name) ?? 0) + 1)
  }
  return [...settingGroups.map(([, name]) => name), ownNotes].filter((name) => groups.has(name)).map((name) => ({ name, count: groups.get(name)! }))
}

function readThemes(value: unknown): string[] {
  return settingRows(value).filter(([key]) => key.startsWith('theme.custom.')).map(([, held]) => {
    try {
      return text(JSON.parse(text(held)).name)
    } catch {
      return ''
    }
  }).filter(Boolean).sort((a, b) => a.localeCompare(b))
}

function readSignIns(value: unknown): SignIn[] {
  const sites = new Map<string, number>()
  for (const cookie of rows(value)) {
    const site = text(cookie.domain).replace(/^\./, '')
    if (site) sites.set(site, (sites.get(site) ?? 0) + 1)
  }
  return [...sites].map(([site, count]) => ({ site, count })).sort((a, b) => a.site.localeCompare(b.site))
}
