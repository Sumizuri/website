import type { Backup, Kind, Title } from './read'
import { count, fill, h, icon, shortDay } from './dom'
import { about, kindIcon, kindPlural, partName, progress } from './words'

// What a view needs from the page around it.
export interface Stage {
  backup: Backup
  covers: () => boolean
  open: (title: Title) => void
  // Goes to another tab by its name.
  go: (tab: string) => void
}

// Whether titles show as a list or as a grid. Only this choice is kept between visits, never anything of a backup.
const viewKey = 'sz-backup-view'
let grid = false
try { grid = localStorage.getItem(viewKey) === 'grid' } catch {}

export function viewSwitch(changed: () => void): HTMLElement {
  const box = h('div', { class: 'views', role: 'group', 'aria-label': 'View' })
  for (const [name, symbol, on] of [['List', 'view_list', false], ['Grid', 'grid_view', true]] as const) {
    box.append(h('button', { type: 'button', 'aria-label': name, title: name, 'aria-pressed': String(grid === on), click: (event: MouseEvent) => {
      if (grid === on) return
      grid = on
      try { localStorage.setItem(viewKey, on ? 'grid' : 'list') } catch {}
      for (const button of box.children) button.setAttribute('aria-pressed', String(button === event.currentTarget))
      changed()
    } }, icon(symbol)))
  }
  return box
}

// Titles in the view the person picked.
export const titleList = (titles: Title[], stage: Stage) =>
  (grid ? fill(h('ul', { class: 'grid' }), titles, (title) => titleTile(title, stage), 120) : fill(h('ul', { class: 'titles' }), titles, (title) => titleRow(title, stage)))

export function cover(title: Title, stage: Stage): HTMLElement | null {
  return stage.covers() ? art(title, true) : null
}

function art(title: Title, load: boolean): HTMLElement {
  const box = h('span', { class: 'cover', 'aria-hidden': 'true' }, icon(kindIcon[title.kind]))
  if (load && title.cover) {
    const picture = h('img', { alt: '', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer', load: () => box.classList.add('there'), error: () => picture.remove() })
    picture.src = title.cover
    box.append(picture)
  }
  return box
}

function titleTile(title: Title, stage: Stage): HTMLLIElement {
  const total = title.chapters.length
  const picture = art(title, stage.covers())
  if (title.favorite) picture.append(h('span', { class: 'fav' }, icon('favorite')))
  return h('li', {}, h('button', { type: 'button', class: 'tile', click: () => stage.open(title) },
    picture,
    h('strong', {}, title.name, title.favorite && h('span', { class: 'sr-only' }, ' (favorite)')),
    h('span', { class: 'side' }, title.allChapters && total ? `${title.readCount} of ${total}` : progress(title), title.allChapters && total > 0 && h('span', { class: 'sr-only' }, ` ${partName(title.kind)}s`)),
  ))
}

export function titleRow(title: Title, stage: Stage): HTMLLIElement {
  const total = title.chapters.length
  const bar = h('span', { class: 'bar', 'aria-hidden': 'true' }, h('span'))
  ;(bar.firstChild as HTMLElement).style.width = `${total ? (title.readCount / total) * 100 : 0}%`
  return h('li', {}, h('button', { type: 'button', class: stage.covers() ? 'title covered' : 'title', click: () => stage.open(title) },
    cover(title, stage),
    h('span', { class: 'name' }, h('strong', {}, title.name, title.favorite && h('span', { class: 'fav' }, icon('favorite'), h('span', { class: 'sr-only' }, ' (favorite)'))), h('span', {}, about(title))),
    h('span', { class: 'on' }, title.shelves.join(', ')),
    h('span', { class: 'progress' }, h('span', {}, progress(title)), title.allChapters && total > 0 && bar),
    h('span', { class: 'when' }, title.lastReadAt ? shortDay(title.lastReadAt) : 'Not read'),
  ))
}

type Sort = 'name' | 'read' | 'added' | 'progress'
// Where the backup does not have every chapter, the number of chapters read takes the place of the share.
const share = (title: Title) => (!title.allChapters ? title.readCount : title.chapters.length ? title.readCount / title.chapters.length : -1)
const byName = new Intl.Collator('en', { numeric: true, sensitivity: 'base' }).compare
const sorts: Record<Sort, (a: Title, b: Title) => number> = {
  name: (a, b) => byName(a.name, b.name),
  read: (a, b) => (b.lastReadAt ?? 0) - (a.lastReadAt ?? 0),
  added: (a, b) => (b.addedAt ?? 0) - (a.addedAt ?? 0),
  progress: (a, b) => share(b) - share(a),
}

// What the person searched and picked, kept while they look at other tabs.
export interface LibraryState { query: string; kind: Kind | ''; place: string; sort: Sort }
export const freshLibrary = (): LibraryState => ({ query: '', kind: '', place: 'in', sort: 'name' })

export function libraryView(stage: Stage, state: LibraryState): HTMLElement {
  const { titles, shelves } = stage.backup
  const result = h('div')
  const total = h('p', { class: 'found', role: 'status' })

  function draw() {
    // Every word has to be somewhere in the name or the author.
    const words = state.query.toLowerCase().split(/\s+/).filter(Boolean)
    const found = titles.filter((title) =>
      (!state.kind || title.kind === state.kind)
      && (state.place === 'out' ? !title.inLibrary : title.inLibrary)
      && (state.place !== 'none' || title.shelves.length === 0)
      && (!state.place.startsWith('shelf:') || title.shelves.includes(state.place.slice(6)))
      && (!words.length || words.every((word) => `${title.name} ${title.author}`.toLowerCase().includes(word))),
    ).sort((a, b) => sorts[state.sort](a, b) || sorts.name(a, b))
    total.textContent = found.length ? count(found.length, 'title') : 'No titles match.'
    result.replaceChildren(titleList(found, stage))
  }

  const search = h('input', { type: 'search', placeholder: 'Search titles and authors', 'aria-label': 'Search titles and authors', input: () => { state.query = search.value; draw() } })
  search.value = state.query

  const kinds = (['manga', 'novel', 'anime'] as Kind[]).filter((kind) => titles.some((title) => title.kind === kind))
  const chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Kind' })
  if (kinds.length > 1) {
    for (const kind of ['', ...kinds] as (Kind | '')[]) {
      chips.append(h('button', { type: 'button', class: 'chip', 'aria-pressed': String(state.kind === kind), click: (event: MouseEvent) => {
        state.kind = kind
        for (const chip of chips.children) chip.setAttribute('aria-pressed', String(chip === event.currentTarget))
        draw()
      } }, kind ? kindPlural[kind] : 'All'))
    }
  }

  const places: [string, string][] = [['in', 'Whole library'], ...shelves.map((shelf): [string, string] => [`shelf:${shelf.name}`, shelf.name])]
  if (titles.some((title) => title.inLibrary && !title.shelves.length)) places.push(['none', 'On no shelf'])
  if (titles.some((title) => !title.inLibrary)) places.push(['out', 'Not in the library'])

  draw()
  return h('div', {},
    h('div', { class: 'tools' },
      h('label', { class: 'search' }, icon('search'), search),
      chips,
      pick('Shelf', places, state.place, (value) => { state.place = value; draw() }),
      pick('Sort', [['name', 'Name'], ['read', 'Last read'], ['added', 'Added'], ['progress', titles.every((title) => title.allChapters) ? 'Progress' : 'Chapters read']], state.sort, (value) => { state.sort = value as Sort; draw() }),
    ),
    h('div', { class: 'above' }, total, viewSwitch(draw)),
    result,
  )
}

function pick(label: string, options: [string, string][], now: string, change: (value: string) => void) {
  const select = h('select', { change: () => change(select.value) }, ...options.map(([value, name]) => h('option', { value }, name)))
  select.value = now
  return h('label', { class: 'pick' }, h('span', {}, label), select, icon('keyboard_arrow_down'))
}
