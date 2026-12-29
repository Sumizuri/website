import { linksOf, type Plan } from './convert'
import { addressesOf, addressOf } from './mihonfile'
import type { Title } from './read'

// Writes a backup of Sumizuri. The names of the fields are those of BackupWriter.kt and ShareFile.kt in the app, so a change there is made here too.

const backupVersion = 3
const shapeVersion = 1
// How the app names the app a title came from, the same as when it reads the other backup itself, so doing both brings no title twice.
const appNames = { Sumizuri: 'Sumizuri', Mihon: 'Mihon', Aniyomi: 'Mihon', Mangayomi: 'Mangayomi', 'Boundless Reader': 'Boundless' }

const date = (at: number | null) => (at ? new Date(at).toISOString() : undefined)

export function sumizuriText(plan: Plan): string {
  const now = Date.now()
  return JSON.stringify({
    sumizuri: shapeVersion,
    type: 'backup',
    app: `file, converted from ${plan.from}`,
    made: now,
    data: {
      backupVersion,
      createdAt: new Date(now).toISOString(),
      contents: plan.repos.length ? ['library', 'sources'] : ['library'],
      // Only a shelf with titles of more than one kind is written here. The app makes the others from the names on the titles, and then uses a shelf of that name it has already.
      categories: sharedShelves(plan).map((name, sortOrder) => ({ name, sortOrder, mediaType: null, sortAscending: true, status: 0, conditions: '', matchAll: true })),
      ...(plan.repos.length ? { sources: [], repos: plan.repos.filter((repo) => repo.url).map((repo) => ({ ...repo, addedAt: now })) } : {}),
      libraryEntries: plan.titles.map((title) => entryOf(title, plan)),
    },
  })
}

const sharedShelves = (plan: Plan) => {
  const lists = Object.values(plan.shelves)
  return [...new Set(lists.flat())].filter((name) => lists.filter((list) => list.includes(name)).length > 1)
}

function entryOf(title: Title, plan: Plan) {
  const app = title.kind === 'anime' && plan.from === 'Aniyomi' ? 'Aniyomi' : appNames[plan.from]
  const addresses = addressesOf(title.chapters)
  const links = linksOf(title, 'sumizuri')
  return {
    title: title.name,
    externalId: addressOf(title),
    coverUrl: title.cover || undefined,
    mediaType: title.kind,
    favorite: title.favorite,
    // A source named like this is one the app looks for, by its name and by the address and name of the title.
    sourceId: `imported:${app}:${title.source}`,
    // The app gives a title straight to a source of exactly this name, with the address the other app had, which its own source may not know. The space at the end keeps it from that, and the look for the source leaves it out.
    sourceName: title.source ? `${title.source} ` : '',
    categoryNames: title.shelves,
    inLibrary: title.inLibrary,
    addedAt: title.addedAt ?? undefined,
    status: title.status || 'unknown',
    summary: title.summary,
    author: title.author,
    genres: title.genres,
    webUrl: title.url || undefined,
    trackers: links.length ? links.map((track) => ({
      tracker: track.name,
      remoteId: track.entry,
      remoteName: track.title || title.name,
      remoteUrl: track.url || undefined,
      remoteTotal: track.total ?? undefined,
      status: (track.status || 'planning').toUpperCase(),
      progress: Math.floor(track.progress),
      score: track.score,
      season: track.season,
    })) : undefined,
    chapters: title.chapters.map((chapter, index) => ({
      url: addresses[index],
      number: chapter.number ?? 0,
      title: chapter.name || undefined,
      dateUploaded: date(chapter.uploadedAt),
      consumed: chapter.read,
      consumedAt: chapter.read ? date(chapter.readAt) : undefined,
      progressPosition: chapter.read ? undefined : chapter.position ?? undefined,
      bookmarked: chapter.bookmarked,
      season: chapter.season || undefined,
    })),
  }
}
