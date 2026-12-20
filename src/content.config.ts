import { defineCollection, z } from 'astro:content'
import { glob } from 'astro/loaders'

// Every Markdown page: the guides, privacy and terms.
const docs = defineCollection({
  loader: glob({ pattern: '*.md', base: './src/content/docs' }),
  schema: z.object({ title: z.string(), description: z.string() }).passthrough(),
})

export const collections = { docs }
