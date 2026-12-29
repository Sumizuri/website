import type { Kind, Title, Tracker } from './read'
import { capital, count, day, fill, h, icon, link, shortDay } from './dom'
import { titleList, titleRow, viewSwitch, type Stage } from './library'
import { chapterName, kindName, kindPlural, languageName, partName, progress, trackerName, trackStatus } from './words'

export function overviewView(stage: Stage): HTMLElement {
  const { backup } = stage
  const inside = backup.titles.filter((title) => title.inLibrary)
  const chapters = backup.titles.reduce((sum, title) => sum + title.chapters.length, 0)
  const read = backup.titles.reduce((sum, title) => sum + title.readCount, 0)
  const marks = backup.titles.reduce((sum, title) => sum + title.chapters.filter((chapter) => chapter.bookmarked).length, 0)
  const kinds = (['manga', 'novel', 'anime'] as Kind[]).map((kind) => [inside.filter((title) => title.kind === kind).length, kind] as const).filter(([amount]) => amount)
  const recent = backup.titles.filter((title) => title.lastReadAt).sort((a, b) => b.lastReadAt! - a.lastReadAt!).slice(0, 5)
  const number = (amount: number) => amount.toLocaleString('en')
  const all = backup.titles.every((title) => title.allChapters)
  const facts: [string, string, string?][] = [
    ['Titles in the library', number(inside.length), kinds.map(([amount, kind]) => `${number(amount)} ${(amount === 1 ? kindName : kindPlural)[kind]}`).join(', ')],
    all ? ['Chapters and episodes', number(chapters), `${number(read)} read`] : ['Chapters read', number(read), `${number(chapters - read)} more started`],
    ['Shelves', number(backup.shelves.length)],
  ]
  if (all) facts.splice(2, 0, ['Bookmarks', number(marks)])
  if (backup.from === 'Sumizuri') facts.push(['Lists', number(backup.lists.length)])
  if (backup.titles.length > inside.length) facts.splice(1, 0, ['Titles outside the library', number(backup.titles.length - inside.length), 'Kept for their history'])

  const has = backup.parts
  const parts = ([
    ['Library, shelves and progress', true, ''],
    ['Sources and repos', has.sources, [backup.sources.length || !backup.repos.length ? count(backup.sources.length, 'source') : '', backup.repos.length ? count(backup.repos.length, 'repo') : ''].filter(Boolean).join(', ')],
    ['Source settings', has.values, ''],
    ['App settings', has.settings, count(backup.settings.reduce((sum, group) => sum + group.count, 0), 'setting')],
    ['Site logins', has.signIns, count(backup.signIns.length, 'site')],
  ] as [string, boolean | null, string][]).filter(([, there]) => there !== null)
  return h('div', { class: 'overview' },
    h('section', {}, h('h2', {}, 'Library'), h('dl', { class: 'facts' }, ...facts.map(([name, value, note]) => h('div', {}, h('dt', {}, name, note && h('span', {}, note)), h('dd', {}, value))))),
    h('section', {}, h('h2', {}, 'What the backup holds'), h('ul', { class: 'holds' }, ...parts.map(([name, there, note]) =>
      h('li', { class: there ? 'there' : 'left' }, icon(there ? 'check' : 'remove'), h('span', {}, name), h('span', {}, there ? note : 'Left out'))))),
    backup.titles.length > 0 && h('section', { class: 'whole card heed offer' },
      h('div', {}, h('h2', {}, 'Moving to another app?'), h('p', {}, 'Convert this backup, or see which apps open it as it is.')),
      h('button', { type: 'button', class: 'button', click: () => stage.go('convert') }, 'Convert')),
    recent.length > 0 && h('section', { class: 'whole' }, h('h2', {}, 'Read last'), h('ul', { class: 'titles' }, ...recent.map((title) => titleRow(title, stage)))),
  )
}

export function shelvesView(stage: Stage): HTMLElement {
  const { shelves, titles } = stage.backup
  const folds = h('div', { class: 'folds' })
  // Shelves that were open stay open when the view changes.
  const draw = () => {
    const open = [...folds.children].map((box) => (box as HTMLDetailsElement).open)
    folds.replaceChildren(...shelves.map((shelf) => fold(
      shelf.name,
      [shelf.kind ? `${kindPlural[shelf.kind]} only` : '', count(shelf.titles.length, 'title'), shelf.rules ? 'Fills itself by rules' : ''].filter(Boolean).join(' · '),
      () => (shelf.titles.length ? titleList(shelf.titles.map((id) => titles[id]), stage) : h('p', { class: 'none' }, shelf.rules ? 'The app fills this shelf by its rules, so the backup does not name its titles.' : 'This shelf is empty.')),
    )))
    folds.querySelectorAll('details').forEach((box, index) => { box.open = open[index] ?? false })
  }
  draw()
  return h('div', {}, h('div', { class: 'above' }, h('p', { class: 'found' }, count(shelves.length, 'shelf', 'shelves')), viewSwitch(draw)), folds)
}

export function listsView(stage: Stage): HTMLElement {
  return h('div', { class: 'folds' }, ...stage.backup.lists.map((list) => fold(list.name, count(list.items.length, 'title'), () => h('div', {},
    list.about && h('p', { class: 'said' }, list.about),
    fill(h('ul', { class: 'lines' }), list.items, (item) => {
      const title = item.title === null ? null : stage.backup.titles[item.title]
      return h('li', {},
        h('span', { class: 'name' }, title ? h('button', { type: 'button', class: 'text', click: () => stage.open(title) }, item.name) : h('strong', {}, item.name), item.note && h('span', {}, item.note)),
        h('span', { class: 'side' }, kindName[item.kind]),
      )
    }),
  ))))
}

// Reading grouped by day and title, newest first.
export function historyView(stage: Stage): HTMLElement {
  const days = new Map<string, { at: number; titles: Map<Title, number[]> }>()
  for (const title of stage.backup.titles) {
    title.chapters.forEach((chapter, index) => {
      if (!chapter.readAt) return
      const date = new Date(chapter.readAt)
      const key = `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`
      let entry = days.get(key)
      if (!entry) days.set(key, (entry = { at: chapter.readAt, titles: new Map() }))
      entry.at = Math.max(entry.at, chapter.readAt)
      const list = entry.titles.get(title)
      if (list) list.push(index)
      else entry.titles.set(title, [index])
    })
  }
  const sorted = [...days.values()].sort((a, b) => b.at - a.at)
  return fill(h('div', { class: 'days' }), sorted, ({ at, titles }) => h('section', {},
    h('h2', {}, day(at)),
    fill(h('ul', { class: 'lines' }), [...titles], ([title, indexes]) => {
      const last = indexes.reduce((best, index) => ((title.chapters[index].readAt ?? 0) >= (title.chapters[best].readAt ?? 0) ? index : best))
      const name = chapterName(title.chapters[last], title.kind)
      return h('li', {},
        h('span', { class: 'name' }, h('button', { type: 'button', class: 'text', click: () => stage.open(title) }, title.name), h('span', {}, name)),
        indexes.length > 1 && h('span', { class: 'side' }, count(indexes.length, partName(title.kind))),
      )
    }, 50),
  ), 14, 'days')
}

export function sourcesView(stage: Stage): HTMLElement {
  const { sources, repos } = stage.backup
  return h('div', { class: 'stack' },
    sources.length > 0 && h('section', {}, h('h2', {}, 'Sources'), fill(h('ul', { class: 'lines' }), sources, (source) => h('li', {},
      h('span', { class: 'name' }, h('strong', {}, source.name), source.site && h('span', {}, link(source.site, source.site.replace(/^https?:\/\//, '').replace(/\/$/, '')))),
      h('span', { class: 'side' }, [kindName[source.kind], languageName(source.lang), source.enabled ? '' : 'Off', source.values ? count(source.values, 'saved setting') : ''].filter(Boolean).join(' · ')),
    ))),
    repos.length > 0 && h('section', {}, h('h2', {}, 'Repos'), h('ul', { class: 'lines' }, ...repos.map((repo) => h('li', {}, h('span', { class: 'name' }, h('strong', {}, repo.name), repo.url && h('span', {}, link(repo.url, repo.url.replace(/^https?:\/\//, '').split('/')[0]))))))),
  )
}

export function settingsView(stage: Stage): HTMLElement {
  const { settings, themes, signIns } = stage.backup
  const lines = (rows: [string, string][]) => h('ul', { class: 'lines' }, ...rows.map(([name, note]) => h('li', {}, h('span', { class: 'name' }, h('strong', {}, name)), note && h('span', { class: 'side' }, note))))
  return h('div', { class: 'stack' },
    settings.length > 0 && h('section', {}, h('h2', {}, 'App settings'), lines(settings.map(({ name, count: amount }) => [name, count(amount, 'setting')]))),
    themes.length > 0 && h('section', {}, h('h2', {}, 'Your themes'), lines(themes.map((name) => [name, '']))),
    signIns.length > 0 && h('section', {}, h('h2', {}, 'Site logins'), h('p', { class: 'said' }, 'Anyone with this backup can use these logins.'), lines(signIns.map(({ site, count: amount }) => [site, count(amount, 'cookie')]))),
  )
}

// A row that opens. What is inside is only built the first time.
function fold(name: string, note: string, body: () => HTMLElement): HTMLElement {
  const box = h('details', { toggle: () => { if (box.open && box.childElementCount === 1) box.append(body()) } },
    h('summary', {}, h('strong', {}, name), h('span', {}, note), icon('keyboard_arrow_down')))
  return box
}

// The panel of one title, with everything the backup says about it.
export function titlePanel(title: Title, picture: HTMLElement | null): Node[] {
  const facts: [string, Node | string | null][] = [
    ['Author', title.author],
    ['Source', title.source],
    ['Shelves', title.shelves.join(', ')],
    ['Genres', title.genres.join(', ')],
    ['Rating', title.rating === null ? '' : String(title.rating)],
    ['Added', title.addedAt ? day(title.addedAt) : ''],
    ['Last read', title.lastReadAt ? day(title.lastReadAt) : ''],
    ['Web page', title.url ? link(title.url, title.url.replace(/^https?:\/\//, '')) : null],
  ]
  let season = ''
  return [
    h('div', { class: 'top' }, picture, h('div', {}, h('h2', { id: 'panel-name' }, title.name), h('p', {}, [kindName[title.kind], title.status && title.status !== 'unknown' ? capital(title.status) : '', title.inLibrary ? '' : 'Not in the library'].filter(Boolean).join(' · ')))),
    ...(title.summary ? [h('p', { class: 'summary' }, title.summary)] : []),
    h('dl', { class: 'about' }, ...facts.filter(([, value]) => value).map(([name, value]) => h('div', {}, h('dt', {}, name), h('dd', {}, value)))),
    ...(title.trackers.length ? [h('h3', {}, 'Trackers'), h('ul', { class: 'lines' }, ...title.trackers.map((track) => trackerRow(track, title.kind)))] : []),
    h('h3', {}, title.kind === 'anime' ? 'Episodes' : 'Chapters', h('span', {}, title.allChapters ? `${title.readCount} of ${title.chapters.length} ${title.kind === 'anime' ? 'watched' : 'read'}` : progress(title))),
    title.chapters.length ? fill(h('ul', { class: 'lines chapters' }), title.chapters, (chapter) => {
      const head = chapter.season && chapter.season !== season ? h('span', { class: 'season' }, chapter.season) : null
      season = chapter.season || season
      return h('li', { class: chapter.read ? 'read' : null },
        head,
        h('span', { class: 'mark' }, chapter.read ? icon('check') : null),
        h('span', { class: 'name' }, h('span', {}, chapterName(chapter, title.kind)), chapter.by && h('span', { class: 'by' }, chapter.by), chapter.bookmarked && h('span', { class: 'fav' }, icon('bookmark'), h('span', { class: 'sr-only' }, 'Bookmarked'))),
        h('span', { class: 'side' }, chapter.read ? (chapter.readAt ? shortDay(chapter.readAt) : 'Read') : chapter.position ? `${Math.round(chapter.position * 100)}%` : chapter.page ? `Page ${chapter.page}` : ''),
      )
    }) : h('p', { class: 'none' }, title.allChapters ? 'The backup has no chapters for this title.' : 'You have not opened a chapter of this title.'),
  ]
}

function trackerRow(track: Tracker, kind: Kind): HTMLElement {
  const name = trackerName(track.name)
  return h('li', {},
    h('span', { class: 'name' }, track.url ? link(track.url, name) : h('strong', {}, name), track.title && h('span', {}, track.title)),
    h('span', { class: 'side' }, [trackStatus(track.status, kind), `${track.progress}${track.total ? ` of ${track.total}` : ''}`, track.score ? `Score ${track.score}` : ''].filter(Boolean).join(' · ')),
  )
}
