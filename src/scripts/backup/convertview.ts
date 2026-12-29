import { isCut, planFor, targetKinds, targetName, type Choices, type Line, type Plan, type Target } from './convert'
import { count, h, icon } from './dom'
import type { Stage } from './library'
import type { Backup } from './read'
import type { Made } from './worker'

// The Convert tab: pick an app, see what goes along, and get the file.

// An app that opens the backup as it is needs no file made, and says where to open it instead.
interface App { name: string; about: string; target: Target | null; steps: string }
const restoreIn: Record<Target, string> = {
  sumizuri: 'In Sumizuri, open Settings, then Backup and files, then Restore a backup, and pick the file.',
  mihon: 'In Mihon or Komikku, open Settings, then Data and storage, then Restore backup, and pick the file.',
  aniyomi: 'In Aniyomi, open Settings, then Data and storage, then Restore backup, and pick the file.',
}

function appsFor(backup: Backup): App[] {
  const sumizuri: App = { name: 'Sumizuri', about: 'Manga, novels and video', target: 'sumizuri', steps: '' }
  switch (backup.from) {
    case 'Mihon': return [sumizuri, { name: 'Aniyomi', about: 'Opens this backup as it is', target: null, steps: restoreIn.aniyomi.replace('the file', 'this backup') }]
    case 'Aniyomi': return [sumizuri, { name: 'Mihon', about: 'And Komikku. Manga only', target: 'mihon', steps: '' }]
    default: {
      const made: App[] = [{ name: 'Mihon', about: 'And Komikku. Manga only', target: 'mihon', steps: '' }, { name: 'Aniyomi', about: 'Manga and video', target: 'aniyomi', steps: '' }]
      return backup.from === 'Sumizuri' ? made : [sumizuri, ...made]
    }
  }
}

// What the person picked stays while the backup is open.
export interface ConvertState { app: number; choices: Choices }
export const freshConvert = (): ConvertState => ({ app: 0, choices: { outside: true, trackers: true, favorites: true } })

// The bytes are read again only for a file that is cut from the backup itself.
export function convertView(stage: Stage, state: ConvertState, original: () => Promise<ArrayBuffer>): HTMLElement {
  const { backup } = stage
  const apps = appsFor(backup)
  const result = h('div', { class: 'result' })
  const root = h('div', { class: 'convert' })
  let worker: Worker | null = null
  let address = ''

  const picks = h('div', { class: 'apps', role: 'radiogroup', 'aria-label': 'App to convert to' }, ...apps.map((app, index) => {
    const radio = h('input', { type: 'radio', name: 'convert-app', checked: index === state.app, change: () => { state.app = index; draw() } })
    return h('label', { class: 'app' }, radio, h('span', { class: 'name' }, h('strong', {}, app.name), h('span', {}, app.about)), icon('check'))
  }))

  function draw() {
    stop()
    const app = apps[state.app]
    if (!app.target) {
      result.replaceChildren(h('section', {}, h('h2', {}, 'No new file needed'), h('p', { class: 'said' }, `${app.name} opens this backup as it is.`), h('p', { class: 'said' }, app.steps)))
      return
    }
    const target = app.target
    const plan = planFor(backup, target, state.choices)
    const action = h('div', { class: 'act' })
    result.replaceChildren(
      ...choices(target),
      h('div', { class: 'overview' },
        h('section', {}, h('h2', {}, 'Goes along'), lines(plan.going, 'Nothing in this backup fits this app.')),
        h('section', {}, h('h2', {}, 'Stays behind'), lines(plan.staying, '')),
      ),
      ...(plan.sources.length ? [sourcesNote(plan)] : []),
      action,
    )
    ready(action, plan)
  }

  function choices(target: Target): Node[] {
    // An Aniyomi backup is cut and not rewritten, so there is nothing to choose.
    if (isCut(backup, target)) return []
    const fits = backup.titles.filter((title) => targetKinds[target].includes(title.kind))
    const has = {
      outside: fits.some((title) => !title.inLibrary),
      trackers: fits.some((title) => title.trackers.length),
      favorites: target !== 'sumizuri' && fits.some((title) => title.favorite),
    }
    const words: [keyof Choices, string, string][] = [
      ['favorites', 'Put favorites on a shelf', 'The other app has no hearts, so they get a shelf called Favorites'],
      ['trackers', 'Tracker links', 'Such as AniList and MyAnimeList. You sign in again over there'],
      ['outside', 'Titles outside the library', 'They only bring their history'],
    ]
    const shown = words.filter(([key]) => has[key])
    if (!shown.length) return []
    return [h('section', {}, h('h2', {}, 'What to take'), h('div', { class: 'options' }, ...shown.map(([key, name, note]) => h('label', { class: 'switch' },
      h('span', { class: 'name' }, h('strong', {}, name), h('span', {}, note)),
      h('input', { type: 'checkbox', role: 'switch', checked: state.choices[key], change: (event: Event) => {
        state.choices[key] = (event.target as HTMLInputElement).checked
        draw()
        result.querySelector<HTMLElement>(`[data-choice="${key}"]`)?.focus({ preventScroll: true })
      }, 'data-choice': key }),
      h('span', { class: 'track', 'aria-hidden': 'true' }),
    ))))]
  }

  function ready(box: HTMLElement, plan: Plan) {
    const name = targetName[plan.target]
    const status = h('p', { class: 'status', role: 'status' })
    const button = h('button', { type: 'button', class: 'button solid', click: () => make(box, plan, status, button) }, `Make a file for ${name}`)
    if (!plan.titles.length) button.disabled = true
    box.replaceChildren(button, h('p', { class: 'note' }, backup.locked ? 'It is made on this device. The new file has no password, so anyone who has it can open it.' : 'It is made on this device. Your backup is not changed.'), status)
  }

  async function make(box: HTMLElement, plan: Plan, status: HTMLElement, button: HTMLButtonElement) {
    stop()
    button.disabled = true
    status.textContent = 'Making the file'
    const mine = (worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }))
    const fail = () => {
      if (worker !== mine) return
      stop()
      button.disabled = false
      status.textContent = 'The file could not be made. The backup may be too big for the memory of the device.'
    }
    mine.onerror = fail
    mine.onmessage = ({ data }: MessageEvent<Made>) => {
      if (worker !== mine) return
      if (!data.ok) return fail()
      stop()
      done(box, plan, new Blob([data.file], { type: 'application/octet-stream' }))
    }
    try {
      if (isCut(backup, plan.target)) {
        const cut = await original()
        if (worker === mine) mine.postMessage({ cut }, [cut])
      } else {
        mine.postMessage({ plan })
      }
    } catch {
      fail()
    }
  }

  function done(box: HTMLElement, plan: Plan, file: Blob) {
    address = URL.createObjectURL(file)
    const save = h('a', { class: 'button solid', href: address, download: fileName(plan.target) }, 'Save the file')
    box.replaceChildren(
      save,
      h('p', { class: 'note', role: 'status' }, `The file is ready, ${size(file.size)}.`),
      h('ol', { class: 'steps' },
        h('li', {}, 'Save the file on the device that has the app.'),
        h('li', {}, restoreIn[plan.target]),
        plan.target !== 'sumizuri' && plan.sources.length > 0 && h('li', {}, 'Open Browse, then Migrate, and move your titles to a source you have there. Your read chapters move with them.'),
      ),
    )
    save.focus()
  }

  function stop() {
    worker?.terminate()
    worker = null
    if (address) URL.revokeObjectURL(address)
    address = ''
  }

  root.append(h('section', {}, h('h2', {}, 'Convert to'), picks), result)
  draw()
  return root
}

function lines(list: Line[], empty: string): HTMLElement {
  if (!list.length) return h('p', { class: 'none' }, empty)
  return h('dl', { class: 'facts' }, ...list.map(({ name, amount, note }) => h('div', {}, h('dt', {}, name, note && h('span', {}, note)), amount !== null && h('dd', {}, amount.toLocaleString('en')))))
}

function sourcesNote(plan: Plan): HTMLElement {
  const name = targetName[plan.target]
  const ours = plan.target === 'sumizuri'
  return h('section', { class: 'card heed' },
    h('h2', {}, ours ? 'Sumizuri looks for your sources' : 'Your sources will be missing at first'),
    h('p', {}, ours ? 'While it restores the file, it looks for these sources among the ones you have and in your repos, and links your titles to them. So add your repos first. Titles it finds no source for stay in your library, and you can migrate them later. Sumizuri also opens this backup as it is.' : `Every app has sources of its own, so ${name} shows these titles under a source it does not have. You move them to one you installed, and what you read stays marked. If you do not, new chapters will not show up.`),
    h('details', {}, h('summary', {}, h('strong', {}, count(plan.sources.length, 'source')), icon('keyboard_arrow_down')), h('p', {}, plan.sources.join(', '))),
  )
}

// The name says what the file is for and when it was made, in the way the other apps write it.
function fileName(target: Target): string {
  const now = new Date()
  const two = (value: number) => String(value).padStart(2, '0')
  return `${target}_converted_${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}_${two(now.getHours())}-${two(now.getMinutes())}.${target === 'sumizuri' ? 'sumizuri' : 'tachibk'}`
}

const size = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`)
