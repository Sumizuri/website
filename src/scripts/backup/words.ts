import type { Backup, Chapter, Kind, Title } from './read'
import type { Problem } from './container'
import { capital, count } from './dom'

// The words of the page, in the way the app says them.

export const kindName: Record<Kind, string> = { manga: 'Manga', novel: 'Novel', anime: 'Video' }
export const kindPlural: Record<Kind, string> = { manga: 'Manga', novel: 'Novels', anime: 'Video' }
export const kindIcon: Record<Kind, string> = { manga: 'auto_stories', novel: 'menu_book', anime: 'play_circle' }
export const partName = (kind: Kind) => (kind === 'anime' ? 'episode' : 'chapter')

const languages = new Intl.DisplayNames('en', { type: 'language' })
export function languageName(code: string): string {
  if (/^(all|multi|)$/i.test(code)) return code ? 'Many languages' : ''
  try {
    return languages.of(code) ?? code
  } catch {
    return code
  }
}

export const trackerName = (id: string) => ({ anilist: 'AniList', mal: 'MyAnimeList', myanimelist: 'MyAnimeList', kitsu: 'Kitsu', mangabaka: 'MangaBaka' })[id.toLowerCase()] ?? capital(id)
export const trackStatus = (status: string, kind: Kind) => (!status ? '' : status === 'current' ? (kind === 'anime' ? 'Watching' : 'Reading') : status === 'repeating' ? (kind === 'anime' ? 'Watching again' : 'Reading again') : capital(status))

export function chapterName(chapter: Chapter, kind: Kind): string {
  if (chapter.number === null) return chapter.name || capital(partName(kind))
  const plain = `${capital(partName(kind))} ${chapter.number}`
  if (!chapter.name) return plain
  // A name that already says its number is not said twice.
  return new RegExp(`(^|\\D)0*${String(chapter.number).replace('.', '\\.')}(\\D|$)`).test(chapter.name) ? chapter.name : `${plain}: ${chapter.name}`
}

// How much of a title was read, with the number of chapters only when the backup has all of them.
export function progress(title: Title): string {
  const total = title.chapters.length
  if (title.allChapters) return total ? `${title.readCount} of ${count(total, partName(title.kind))}` : 'No chapters'
  if (title.readCount) return `${count(title.readCount, partName(title.kind))} read`
  return total ? `${count(total, partName(title.kind))} started` : 'Not started'
}

export const about = (title: Title) => [kindName[title.kind], title.status && title.status !== 'unknown' ? capital(title.status) : '', title.source].filter(Boolean).join(' · ')

// Apps built from Mihon write the same backups, and only the name of the file says which one it was.
const familyNames: [string, string][] = [
  ['app.komikku', 'Komikku'], ['app.mihon', 'Mihon'], ['xyz.jmir.tachiyomi', 'Aniyomi'], ['eu.kanade.tachiyomi.sy', 'TachiyomiSY'], ['eu.kanade.tachiyomi', 'Tachiyomi'],
]
export const appName = (backup: Backup, file: string) =>
  (backup.from === 'Mihon' || backup.from === 'Aniyomi' ? familyNames.find(([start]) => file.toLowerCase().includes(start))?.[1] : '') || [backup.from, backup.app].filter(Boolean).join(' ')

const otherFiles: Record<string, string> = {
  settings: 'a settings file', theme: 'a theme', block: 'a profile block', repos: 'a list of repos', list: 'a list of titles', browse: 'a Browse layout',
}

export function problemText(problem: Problem, kind: string): string {
  switch (problem) {
    case 'empty': return 'This file is empty.'
    case 'other-file': return `This is ${otherFiles[kind] ?? 'another kind of Sumizuri file'}, not a backup.`
    case 'needs-password': return ''
    case 'wrong-password': return 'That password does not open this backup.'
    case 'damaged': return 'This backup is damaged or was cut short, so it cannot be opened.'
    case 'newer': return 'This backup was made by a newer version of the app than this page knows.'
    case 'locked-zip': return 'This Mangayomi backup has a password, which this page cannot open. Turn the password off in Mangayomi and make a new backup.'
    default: return 'This page cannot read this file. It opens backups of Sumizuri, Mihon, Komikku, Aniyomi, Mangayomi and Boundless Reader.'
  }
}
