# library

My reading life: what I'm reading, what I've read and what's next. Live at
[alirghase.github.io/library](https://alirghase.github.io/library).

A book has done its job when I act differently, not when I've finished it. So there are no star ratings: each
finished book shows one line on what it changed, and my best passages.

## How it works

The Obsidian vault is the source of truth. Nothing is edited here by hand.

1. `publish.sh` runs `export.mjs` on my Mac. It reads the vault's library folder and writes **only the public
   fields** to `data/`:
   - book notes with `type: literature` and `publish: true`: title, author, shelf, status, dates, `translation:`,
     `changed:` and the bullets under `## Best passages`. The rest of the note stays in the vault.
   - the "Up next, in order" list in `classics.md`.
   - `Canons/Reading canon.md` (author and title), minus books I have notes for (`aliases:` count too).
2. It looks up a cover for each new book on Open Library (cached in `data/lookups.json`). It uses a 5-second
   timeout and skips it if Open Library doesn't answer, so it never slows a publish. Free copies are not
   searched for: a book's page links only the exact `read_free:` links in its note, and the site's
   "Where to read free" section lists the libraries I use.
3. It scans `data/` for private words (`.blocklist`), Mac paths, `%% comments %%` and `[[links]]`, and stops if it
   finds any. Then it builds, commits `data/` and pushes.
4. GitHub Actions runs `build.mjs` (no dependencies, no network) and deploys `public/` to GitHub Pages.

## The map

`/map/` draws the books and how they link, like a Zettelkasten graph. The layout is worked out at build time, so the
page is a plain SVG. Lines come only from links I wrote:

- a `[[wikilink]]` from one published note to another (books, or idea notes);
- under `## Connections`, an *italic title* naming an up-next or canon book. These show as faint, dashed nodes.

Hovering a line shows the sentence it came from, but only for lines under `## Connections`. Any other link draws a
bare line. **Idea notes** are any note in the library folder with `publish: true` that isn't a book note. Each gets
its own page, with its whole text. Every book page lists what it's connected to.

## Essays

An essay is a note with `type: essay` and `publish: true` anywhere in the library folder (e.g. `Essays/`), made from
the Essay template. Properties: `title`, `date`, `summary` (one line, shown in lists and on the map's lines), and
`draft: true` to keep it off the site. Every book it names, as a `[[wikilink]]` or an *italic title*, gets a line to
it on the map, unread books included: an essay on Mercédès that names the *Odyssey* links Monte Cristo and the
Odyssey. The home page lists essays, and each book page lists the essays and notes written on it.

## Commonplace book

`/passages/` gathers every bullet under `## Best passages` (or `## Best moments` in a film or music note). The first line is
the passage; lines indented under it are why it struck me. Start a passage with ★ to mark a favourite. Each passage
has its own page, and the home page shows a passage of the day (until there are passages, a line from my Connections).

## Films and music

A note with `type: film` or `type: music` and `publish: true` (templates: Film, Music) gets a page and sits on the map
with the books: films are triangles, music rings. Properties: `director:` or `artist:` (or `by:`), `year:`, `country:`,
`status:` (`done`, `watching`/`listening`, or anything else for "want to"), `started:`, `finished:`, `changed:`.
An *italic title* under `## Connections` naming a film or album in the Film or Music canon draws it as a faint node.

## Book note properties

| Property | What it does |
|---|---|
| `publish: true` | Puts the book on the site |
| `status:` | `reading`, `done`, or anything else for "want to read" |
| `started:`, `finished:` | Dates, `YYYY-MM-DD` |
| `year:` | When it was written: `1844`, `-375` for 375 BC. Places it on the timeline |
| `translation:` | The translation I read, shown on the book's page |
| `changed:` | One line: what the book changed in how I act |
| `read_free:` | Optional exact links to a free copy (a list of `https://` URLs) |
| `cover:` | Optional cover image URL, if Open Library's is wrong |
| `aliases:` | Other titles, e.g. `["1984"]`, so the canon knows I've read it |

A wrong cover: set `cover:` in the note, or delete its entry in `data/lookups.json` to look it up again.

## Set up on a new Mac

```sh
git clone https://github.com/alirghase/library ~/Workspace/Projects/library
cd ~/Workspace/Projects/library && npm ci
echo "<path to the vault>/personal/library" > .source
cp ../2026-11_alirghase-github-io/.blocklist .   # the same private words as the main site
./publish.sh --dry-run
```

Preview: `BASE= node build.mjs && python3 -m http.server -d public`, then open http://localhost:8000.
