// Sorting the files of a GitHub release by device, shared by the build and the browser.
import { repo } from './site'

export const latestApi = (from: string = repo) => `https://api.github.com/repos/${from}/releases/latest`

export interface Asset { name: string; size: number; browser_download_url: string }
export interface Release { tag_name: string; published_at: string; html_url: string; assets: Asset[] }
export type Device = 'android' | 'tv' | 'ios' | 'windows' | 'mac' | 'linux' | 'server'
export interface Entry { key: string; label: string; note?: string; name: string; size: number; url: string }

const abi: Record<string, [string, string]> = {
  universal: ['Universal', 'Works on every phone. The biggest file.'],
  'arm64-v8a': ['ARM 64-bit', 'Most phones from the last years.'],
  'armeabi-v7a': ['ARM 32-bit', 'Older phones.'],
  x86_64: ['x86 64-bit', 'Emulators and some tablets.'],
  x86: ['x86 32-bit', 'Old emulators.'],
}
const tvAbi: Record<string, [string, string]> = {
  universal: ['Universal', 'Works on every TV. Take this one if you are not sure.'],
  'arm64-v8a': ['ARM 64-bit', 'Newer TVs and boxes that run 64-bit apps.'],
  'armeabi-v7a': ['ARM 32-bit', 'Most TVs and TV sticks.'],
  x86_64: ['x86 64-bit', 'TV emulators.'],
  x86: ['x86 32-bit', 'Old TV emulators.'],
}
const order = Object.keys(abi)

export function sortFiles(release: Release | null): Record<Device, Entry[]> {
  const out: Record<Device, Entry[]> = { android: [], tv: [], ios: [], windows: [], mac: [], linux: [], server: [] }
  for (const asset of release?.assets ?? []) {
    const name = asset.name
    const base = { name, size: asset.size, url: asset.browser_download_url }
    const cpu = name.endsWith('.apk') ? order.find((key) => name.endsWith(`-${key}.apk`)) : undefined
    // TV files say TV in their names and would look like phone files by their ending alone.
    if (cpu && name.includes('-TV-')) out.tv.push({ ...base, key: `tv:${cpu}`, label: tvAbi[cpu][0], note: tvAbi[cpu][1] })
    else if (cpu) out.android.push({ ...base, key: `android:${cpu}`, label: abi[cpu][0], note: abi[cpu][1] })
    else if (name.endsWith('-setup.exe')) out.windows.push({ ...base, key: 'windows', label: 'Installer', note: 'Windows 10 and 11, 64-bit.' })
    else if (name.endsWith('.ipa')) out.ios.push({ ...base, key: 'ios', label: 'App file (.ipa)', note: 'Not signed. Install it with Sideloadly or AltStore.' })
    else if (name.endsWith('.dmg')) out.mac.push({ ...base, key: 'mac', label: 'Disk image (.dmg)', note: 'Macs with Apple silicon. Intel Macs are not supported.' })
    else if (name.endsWith('.deb')) out.linux.push({ ...base, key: 'linux:deb', label: '.deb package', note: 'Debian, Ubuntu and their relatives.' })
    else if (/\.tar\.(xz|gz)$/.test(name)) out.linux.push({ ...base, key: 'linux:tar', label: 'Archive', note: 'Any other Linux. Unpack it and run.' })
    else if (name.startsWith('sumizuri-sync')) out.server.push({ ...base, key: `server:${name}`, label: name })
  }
  const rank = (entry: Entry) => order.indexOf(entry.key.split(':')[1] ?? '')
  out.android.sort((a, b) => rank(a) - rank(b))
  out.tv.sort((a, b) => rank(a) - rank(b))
  return out
}

export function megabytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / 1024 / 1024).toFixed(bytes > 100 * 1024 * 1024 ? 0 : 1)} MB`
}

export async function fetchLatest(from: string = repo): Promise<Release | null> {
  try {
    const answer = await fetch(latestApi(from), { headers: { Accept: 'application/vnd.github+json' } })
    return answer.ok ? ((await answer.json()) as Release) : null
  } catch {
    return null
  }
}
