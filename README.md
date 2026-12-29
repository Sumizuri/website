# Sumizuri website

The website of [Sumizuri](https://github.com/Sumizuri/sumizuri), a media viewer for manga, comics, novels and video.
It lives at [sumizuri.notakari.com](https://sumizuri.notakari.com).

It is built with [Astro](https://astro.build) and served by Firebase Hosting.
The look is Moonlight, the default theme of the app.

## Work on it

You need Node 22 or newer.

```sh
npm install
npm run dev
```

The site opens at `http://localhost:4321`.
Search only works on the built site, so check it with `npm run build` and then `npm run preview`.

## Where things are

| Folder | What it holds |
| --- | --- |
| `src/content/docs` | The guides, privacy and terms, as Markdown. |
| `src/pages` | The home, guides, download, contact and backup viewer pages, and the page for each guide. |
| `src/layouts` | The frame of every page, and the guide and plain page layouts. |
| `src/components` | The top bar, footer, search, icons and other pieces. |
| `src/data/site.ts` | Links, the menu and the list of guides. |
| `src/data/release.ts` | Sorts the files of the newest app release by device. |
| `src/scripts/backup` | The backup viewer: it opens a file, reads it, draws it and converts it for another app, all in the browser. |
| `src/styles` | The theme colors, the base styles and the look of guide text. |
| `public` | The logo and the cover art. |
| `samples/backup` | Made-up backups of Sumizuri, Aniyomi, Mangayomi and Boundless Reader to try the viewer with. The password of the locked ones is `sample`. |

To add a guide, put a Markdown file with a `title` and a `description` in `src/content/docs`, then add it to the list in `src/data/site.ts`.

The backup viewer reads the format the app writes in its `data/backup` folder, so a change to the format there is made here too.
The files it makes for Mihon and Aniyomi use the field numbers of the backup models in their code, and those for Sumizuri the names in `BackupWriter.kt` in the app.
Never put a real backup in this repo.

## Deploy

```sh
npm run deploy
```

It builds the site, makes the search index and sends it to Firebase.
It needs `firebase login` once, with an account that can reach the project.

`SITE_URL` changes the address used in links for search engines.
`GOOGLE_SITE_VERIFICATION` adds the Google Search Console tag.

## Credits

Icons are [Material Symbols](https://fonts.google.com/icons) (Apache 2.0) and [Simple Icons](https://simpleicons.org) (CC0).
Cover art is [Pepper&Carrot](https://www.peppercarrot.com) by David Revoy (CC BY 4.0), the Blender open movies Sintel, Big Buck Bunny and Cosmos Laundromat (CC BY), and The Great Wave by Hokusai (public domain).
