import type { Chapter, Kind } from './read'

// Folds the copies different groups made of one chapter into one, as the app does when it reads a Mihon backup. The words are those of ChapterNames.kt in the app.

const number = String.raw`(\d+(?:[.,]\d+)?)`
const word = (words: string) => new RegExp(String.raw`(?<!\p{L})(?:${words})\.?\s*${number}`, 'iu')
const volume = word('volume|vol|tome|book|v')
const season = word('season|saison|temporada|staffel|s')
const piece = word('part|pt|parte|teil')
const slash = /\(\s*(\d+)\s*\/\s*\d+\s*\)/
const called = new RegExp(String.raw`(?<!\p{L})(?:chapter|chap|ch|c|episode|ep|e|cap[ií]tulo|cap|chapitre|kapitel|глава|эпизод|#)\.?\s*${number}([a-d](?!\p{L}))?`, 'iu')
const extra = /(?<!\p{L})(?:extra|special|side\s*story|omake|bonus|afterword|epilogue|gaiden)(?!\p{L})|番外|特別編|おまけ/iu
const asian = new RegExp(String.raw`第?\s*${number}\s*[话話章回]`)
const any = /\d+(?:\.\d+)?/

const found = (name: string, mark: RegExp) => name.match(mark)?.[1] ?? ''

// The number a chapter has in its name, or null when the name has none.
export function numberIn(name: string): number | null {
  const said = found(name, called) || found(name, asian) || name.match(any)?.[0]
  return said ? Number(said.replace(',', '.')) : null
}

export function foldCopies(chapters: Chapter[], kind: Kind): Chapter[] {
  // Novels come from one site each, and there a Volume 3 is not a copy of its Chapter 3.
  if (kind === 'novel') return chapters
  const byPlace = new Map<string, Chapter>()
  const rest: Chapter[] = []
  for (const chapter of chapters) {
    const { name } = chapter
    const said = chapter.number ?? numberIn(name)
    if (said === null) {
      rest.push(chapter)
      continue
    }
    // Copies share the volume, the piece and the extra their names give, so the parts of a split chapter and the same number in two volumes stay apart.
    const place = [said, found(name, volume), found(name, piece) || found(name, slash) || name.match(called)?.[2]?.toLowerCase() || '', extra.test(name), kind === 'anime' ? found(name, season) || chapter.season : ''].join('|')
    const made = { ...chapter, number: said }
    const held = byPlace.get(place)
    if (!held) byPlace.set(place, made)
    else {
      const further = !held.read && (made.read || (held.position ?? 0) < (made.position ?? 0))
      byPlace.set(place, { ...(further ? made : held), bookmarked: held.bookmarked || made.bookmarked })
    }
  }
  return [...byPlace.values(), ...rest]
}
