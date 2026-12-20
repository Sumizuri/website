import { defineConfig } from 'astro/config'
import sitemap from '@astrojs/sitemap'

// The address search engines should list, not the web.app copy Firebase also serves.
const site = process.env.SITE_URL ?? 'https://sumizuri.notakari.com'

export default defineConfig({
  site,
  trailingSlash: 'never',
  build: { format: 'file' },
  integrations: [sitemap({ filter: (page) => !page.endsWith('/404') })],
  markdown: {
    shikiConfig: { themes: { light: 'github-light', dark: 'github-dark-dimmed' }, defaultColor: false },
  },
  devToolbar: { enabled: false },
})
