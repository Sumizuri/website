// Small helpers to build the page. Everything from a backup goes in as text, never as HTML.

type Child = Node | string | null | false | undefined
type Props = Record<string, string | boolean | ((event: any) => void) | null | undefined>

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag)
  for (const [name, value] of Object.entries(props)) {
    if (value === null || value === undefined || value === false) continue
    if (typeof value === 'function') element.addEventListener(name, value)
    else element.setAttribute(name, value === true ? '' : value)
  }
  for (const child of children) if (child !== null && child !== undefined && child !== false) element.append(child)
  return element
}

// The icons are drawn into templates when the site is built, so the page only copies them.
export function icon(name: string): Node | null {
  const template = document.querySelector<HTMLTemplateElement>(`template[data-icon="${name}"]`)
  return template ? template.content.cloneNode(true) : null
}

export function link(url: string, label: string) {
  return h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, label)
}

// Fills a list a part at a time, so thousands of rows do not stall the page.
export function fill<T>(list: HTMLElement, items: T[], draw: (item: T) => Node, step = 200, what = ''): HTMLElement {
  const box = h('div', {}, list)
  let shown = 0
  const more = h('button', { type: 'button', class: 'button more', click: () => add(true) })
  function add(focus: boolean) {
    const next = items.slice(shown, shown + step).map(draw)
    list.append(...next)
    shown += next.length
    if (shown < items.length) {
      more.textContent = `Show ${Math.min(step, items.length - shown)} more${what && ` ${what}`}`
      box.append(more)
    } else {
      more.remove()
    }
    if (focus) (next[0] as HTMLElement | undefined)?.querySelector<HTMLElement>('button, a')?.focus()
  }
  add(false)
  return box
}

const long = new Intl.DateTimeFormat('en', { year: 'numeric', month: 'long', day: 'numeric' })
const short = new Intl.DateTimeFormat('en', { year: 'numeric', month: 'short', day: 'numeric' })
export const day = (at: number) => long.format(at)
export const shortDay = (at: number) => short.format(at)
export const count = (amount: number, one: string, many = `${one}s`) => `${amount.toLocaleString('en')} ${amount === 1 ? one : many}`
export const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1)
