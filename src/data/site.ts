// Names, links and the list of guides, shared by every page.
export const repo = 'Sumizuri/sumizuri'
// The sync server has its own repo and releases.
export const syncRepo = 'Sumizuri/sync'
export const links = {
  github: `https://github.com/${repo}`,
  issues: `https://github.com/${repo}/issues`,
  releases: `https://github.com/${repo}/releases`,
  readme: `https://github.com/${repo}#readme`,
  discord: 'https://discord.gg/JZaqv5VFj7',
  translate: 'https://github.com/Sumizuri/translations#translate',
  tsukuri: 'https://github.com/Sumizuri/Tsukuri',
  site: 'https://github.com/Sumizuri/website',
}

export const nav = [
  { label: 'Guides', href: '/guides', icon: 'menu_book' },
  { label: 'Download', href: '/download', icon: 'download' },
  { label: 'Contact', href: '/contact', icon: 'chat' },
]

export interface Guide {
  slug: string
  title: string
  text: string
  icon: string
  tag?: string
}
export interface GuideGroup {
  label: string
  guides: Guide[]
}

export const groups: GuideGroup[] = [
  {
    label: 'Using Sumizuri',
    guides: [
      { slug: 'getting-started', title: 'Getting started', text: 'Install the app, add a repo and open your first title.', icon: 'touch_app' },
      { slug: 'browse', title: 'Browse and sources', text: 'Find titles, lay out Browse your way and keep sources in folders.', icon: 'explore' },
      { slug: 'library', title: 'Your library', text: 'Shelves, search, new chapters, history and moving titles.', icon: 'shelves' },
      { slug: 'reading', title: 'Reading', text: 'Reading modes, the look of pages, novels, taps and keys.', icon: 'auto_stories' },
      { slug: 'watching', title: 'Watching', text: 'The player, subtitles, audio and what to do when a video fails.', icon: 'play_circle' },
      { slug: 'downloads', title: 'Downloads and local files', text: 'Read offline, read your own files and free up space.', icon: 'folder' },
      { slug: 'trackers', title: 'Trackers', text: 'Keep AniList, MyAnimeList, Kitsu and MangaBaka up to date.', icon: 'update' },
      { slug: 'backups', title: 'Backups and moving apps', text: 'Back up, restore, and come over from Mihon or Mangayomi.', icon: 'inventory_2' },
      { slug: 'sync', title: 'Sync your devices', text: 'The same library on every device, on your own server.', icon: 'sync' },
      { slug: 'profiles', title: 'Profiles and privacy', text: 'Profiles, your profile page, lists and the app lock.', icon: 'lock' },
      { slug: 'network', title: 'Network', text: 'Send the app through a proxy, SSH or WireGuard.', icon: 'lan' },
      { slug: 'tv', title: 'TV', text: 'Watch on Android TV and set it up from your phone.', icon: 'tv' },
    ],
  },
  {
    label: 'Going further',
    guides: [
      { slug: 'extensions', title: 'Writing extensions', text: 'Connect Sumizuri to a site or an API of your own.', icon: 'code', tag: 'For developers' },
      { slug: 'profile-blocks', title: 'Profile block scripts', text: 'Make your own blocks for the profile page.', icon: 'widgets', tag: 'For tinkerers' },
      { slug: 'sync-server', title: 'Run a sync server', text: 'Host the server that keeps your devices in step.', icon: 'dns', tag: 'For self-hosters' },
    ],
  },
]

export const guides = groups.flatMap((group) => group.guides.map((guide) => ({ ...guide, group: group.label })))
