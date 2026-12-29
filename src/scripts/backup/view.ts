import type { Answer } from './worker'
import type { Backup } from './read'
import { convertView, freshConvert } from './convertview'
import { day, h } from './dom'
import { cover, freshLibrary, libraryView, type Stage } from './library'
import { historyView, listsView, overviewView, settingsView, shelvesView, sourcesView, titlePanel } from './parts'
import { appName, problemText } from './words'

const find = <T extends HTMLElement>(name: string) => document.querySelector<T>(`[data-part="${name}"]`)!
const start = find('start')
const drop = find('drop')
const input = find<HTMLInputElement>('file')
const status = find('status')
const problem = find('problem')
const form = find<HTMLFormElement>('password')
const secret = find<HTMLInputElement>('secret')
const viewer = find('viewer')
const tabs = find('tabs')
const body = find('body')
const covers = find<HTMLInputElement>('covers')
const panel = find<HTMLDialogElement>('panel')
const inside = find('inside')

let file: File | null = null
let worker: Worker | null = null
let library = freshLibrary()
let convert = freshConvert()

const works = typeof DecompressionStream === 'function' && typeof Worker === 'function' && Boolean(globalThis.crypto?.subtle)
find('old').hidden = works
drop.hidden = !works

function say(text: string) {
  problem.textContent = text
  problem.hidden = !text
}

function stop() {
  worker?.terminate()
  worker = null
  drop.classList.remove('busy')
  status.textContent = ''
}

// Reads the file and opens it in a worker of its own, which ends as soon as it has answered.
async function open(password = '') {
  if (!file) return
  stop()
  say('')
  drop.classList.add('busy')
  status.textContent = 'Opening the backup'
  const mine = (worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }))
  const fail = (text: string) => {
    if (worker !== mine) return
    stop()
    say(text)
  }
  mine.onerror = () => fail('This backup could not be opened in this browser. It may be too big for the memory of the device.')
  mine.onmessage = ({ data }: MessageEvent<Answer>) => {
    if (worker !== mine) return
    if (data.ok) {
      stop()
      show(data.backup)
      return
    }
    const asks = data.problem === 'needs-password' || data.problem === 'wrong-password'
    fail(problemText(data.problem, data.kind))
    form.hidden = !asks
    if (asks) {
      secret.select()
      secret.focus()
    }
  }
  try {
    const bytes = await file.arrayBuffer()
    if (worker === mine) mine.postMessage({ bytes, password }, [bytes])
  } catch {
    fail('This file could not be read.')
  }
}

function take(chosen: File | null | undefined) {
  if (!chosen || !works) return
  close()
  file = chosen
  open()
}

// Puts the page back to its start and lets go of everything that was read.
function close() {
  stop()
  file = null
  library = freshLibrary()
  convert = freshConvert()
  form.reset()
  form.hidden = true
  input.value = ''
  covers.checked = false
  if (panel.open) panel.close()
  inside.replaceChildren()
  tabs.replaceChildren()
  body.replaceChildren()
  viewer.hidden = true
  start.hidden = false
  say('')
}

function show(backup: Backup) {
  const stage: Stage = {
    backup,
    covers: () => covers.checked,
    open: (title) => {
      inside.replaceChildren(...titlePanel(title, cover(title, stage)))
      panel.showModal()
      inside.scrollTop = 0
    },
    go: (tab) => {
      choose(tab)
      document.getElementById(`tab-${tab}`)?.focus()
    },
  }
  const views: [string, string, () => HTMLElement][] = [['overview', 'Overview', () => overviewView(stage)]]
  if (backup.titles.length) views.push(['library', 'Library', () => libraryView(stage, library)])
  if (backup.shelves.length) views.push(['shelves', 'Shelves', () => shelvesView(stage)])
  if (backup.lists.length) views.push(['lists', 'Lists', () => listsView(stage)])
  if (backup.titles.some((title) => title.lastReadAt)) views.push(['history', 'History', () => historyView(stage)])
  if (backup.sources.length || backup.repos.length) views.push(['sources', 'Sources', () => sourcesView(stage)])
  // The settings of another app say nothing by name here, so the overview only counts them.
  if (backup.from === 'Sumizuri' && (backup.settings.length || backup.signIns.length)) views.push(['settings', 'Settings', () => settingsView(stage)])

  if (backup.titles.length) views.push(['convert', 'Convert', () => convertView(stage, convert, () => file!.arrayBuffer())])

  // The other apps write the day into the name of the file and not into the backup.
  const named = file?.name.match(/(\d{4})-(\d\d)-(\d\d)_(\d\d)-(\d\d)/)?.slice(1).map(Number)
  const made = backup.made ?? (named ? new Date(named[0], named[1] - 1, named[2], named[3], named[4]).getTime() : null)
  find('made').textContent = [
    appName(backup, file?.name ?? ''),
    made ? `Made ${day(made)}` : '',
    backup.locked === null ? '' : backup.locked ? 'Locked with a password' : 'No password',
  ].filter(Boolean).join(' · ')

  let now = 'overview'
  const buttons = views.map(([id, label], index) => h('button', {
    type: 'button', role: 'tab', id: `tab-${id}`, 'aria-controls': 'backup-body',
    click: () => choose(id),
    keydown: (event: KeyboardEvent) => {
      const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
      if (!step) return
      const next = (index + step + views.length) % views.length
      choose(views[next][0])
      buttons[next].focus()
    },
  }, label))
  function choose(id: string) {
    now = id
    views.forEach(([view], index) => {
      buttons[index].setAttribute('aria-selected', String(view === id))
      buttons[index].tabIndex = view === id ? 0 : -1
      if (view === id) buttons[index].scrollIntoView({ block: 'nearest', inline: 'nearest' })
    })
    body.setAttribute('aria-labelledby', `tab-${id}`)
    body.replaceChildren(views.find(([view]) => view === id)![2]())
  }
  covers.onchange = () => choose(now)

  tabs.replaceChildren(...buttons)
  form.reset()
  form.hidden = true
  start.hidden = true
  viewer.hidden = false
  choose(now)
  scrollTo({ top: 0 })
  find('name').focus({ preventScroll: true })
}

find('choose').addEventListener('click', () => input.click())
input.addEventListener('change', () => take(input.files?.[0]))
form.addEventListener('submit', (event) => {
  event.preventDefault()
  open(secret.value)
})
find('close').addEventListener('click', () => {
  close()
  find('choose').focus()
})
find('panel-close').addEventListener('click', () => panel.close())
panel.addEventListener('click', (event) => { if (event.target === panel) panel.close() })
panel.addEventListener('close', () => inside.replaceChildren())

// A file can be dropped anywhere on the page, which also keeps the browser from opening it by itself.
const holdsFile = (event: DragEvent) => event.dataTransfer?.types.includes('Files')
addEventListener('dragover', (event) => {
  if (!holdsFile(event)) return
  event.preventDefault()
  drop.classList.add('over')
})
addEventListener('dragleave', (event) => { if (!event.relatedTarget) drop.classList.remove('over') })
addEventListener('drop', (event) => {
  if (!holdsFile(event)) return
  event.preventDefault()
  drop.classList.remove('over')
  take(event.dataTransfer?.files[0])
})
