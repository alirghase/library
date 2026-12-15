// Reads the vault's library folder and writes the public data the site is built from (data/*.json).
// Runs on my Mac (publish.sh), never in CI: the vault is not in this repo.
//
// Only these leave the vault:
//   - book notes with `type: literature` and `publish: true`: title, author, genre, status, dates, `year:`,
//     `translation:`, `changed:` and the bullets under "## Best passages". Nothing else in the note.
//   - film and music notes (`type: film` or `type: music`) with `publish: true`: the same public fields.
//   - the "Up next, in order" list in classics.md (title, author, the first sentence of the why).
//   - Reading canon.md (author and title only), minus the books I have notes for.
// Covers are looked up once on Open Library and cached in data/lookups.json.
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';

const [LIB, ...EXTRA] = process.argv.slice(2).filter(a => !a.startsWith('--'));
if (!LIB || ![LIB, ...EXTRA].every(d => fs.existsSync(d))) { console.error('Usage: node export.mjs <Reading vault> [<Films vault> ...]'); process.exit(1); }
// The Reading vault comes first (its lists and canon live there). Any further vaults (e.g. the Films vault) add notes.
const VAULTS = [LIB, ...EXTRA];
const walkAll = () => VAULTS.flatMap(walk);
const OFFLINE = process.argv.includes('--offline');
const DATA = 'data';
fs.mkdirSync(DATA, { recursive: true });

// ---------- reading notes ----------

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    if (e.name.startsWith('.')) return [];
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : e.name.endsWith('.md') ? [p] : [];
  });
}

function readNote(file) {
  const src = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  const m = src.match(/^---\n([\s\S]*?)\n---\n?/);
  return { fm: m ? YAML.parse(m[1]) : {}, body: m ? src.slice(m[0].length) : src };
}

// Obsidian to plain Markdown: drop %% comments %%, turn [[Note|text]] and [[Note]] into text.
const clean = s => String(s ?? '')
  .replace(/%%[\s\S]*?%%/g, '')
  .replace(/!\[\[[^\]]*\]\]/g, '')
  .replace(/\[\[([^\]|#]*)(?:#[^\]|]*)?\|([^\]]*)\]\]/g, '$2')
  .replace(/\[\[([^\]|#]*)(?:#[^\]]*)?\]\]/g, '$1')
  .replace(/\s\^[\w-]+$/gm, '')
  .trim();

const norm = s => clean(s).toLowerCase()
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[*_"'’‘“”]/g, '')
  .replace(/\(.*?\)/g, '')
  .replace(/^(the|a|an) /, '')
  .replace(/[^a-z0-9]+/g, ' ').trim();

const slugify = s => norm(s).replace(/ /g, '-');
// `year:` is when the work was written or made: 1844, -375 (or "375 BC"), "c. 65".
const yearOf = v => {
  if (typeof v === 'number') return v;
  const m = String(v ?? '').match(/(-?\d{1,4})\s*(BC|BCE)?/i);
  return m ? (m[2] ? -Math.abs(+m[1]) : +m[1]) : null;
};
const day = v => v instanceof Date ? v.toISOString().slice(0, 10) : (v ? String(v).slice(0, 10) : null);

function section(body, heading) {
  const lines = body.split('\n');
  const i = lines.findIndex(l => l.trim().toLowerCase() === `## ${heading}`.toLowerCase());
  if (i < 0) return [];
  const out = [];
  for (const l of lines.slice(i + 1)) { if (/^#{1,2} /.test(l)) break; out.push(l); }
  return out;
}

// The bullets under "## Best passages", each with the lines indented under it. Empty template bullets are skipped.
function passages(body) {
  const items = [];
  for (const l of [...section(body, 'Best passages'), ...section(body, 'Best moments')]) {
    if (/^[-*] /.test(l)) items.push(l.replace(/^[-*] /, ''));
    else if (items.length && /^\s+\S/.test(l)) items[items.length - 1] += '\n' + l.trim();
  }
  return items.map(clean).filter(Boolean);
}

const notes = walkAll().map(f => ({ file: f, title: path.basename(f, '.md'), ...readNote(f) }))
  .filter(n => n.fm.type === 'literature');
// Obsidian `aliases:` count too, so "1984" in the canon matches the note "Nineteen Eighty-Four".
const known = new Set(notes.flatMap(n => [n.fm.title || n.title, ...[].concat(n.fm.aliases || [])].map(t => norm(String(t)))));

const published = new Map(); // book slug -> its normalised names
const books = notes.filter(n => n.fm.publish === true).map(n => {
  const title = clean(n.fm.title || n.title);
  published.set(slugify(title), new Set([n.title, title, ...[].concat(n.fm.aliases || [])].map(t => norm(String(t)))));
  return {
    slug: slugify(title),
    title,
    author: clean(n.fm.author) || null,
    genre: clean(n.fm.genre) || null,
    status: n.fm.status === 'done' ? 'done' : n.fm.status === 'reading' ? 'reading' : 'want',
    started: day(n.fm.started),
    finished: day(n.fm.finished),
    year: yearOf(n.fm.year),
    translation: clean(n.fm.translation) || null,
    changed: clean(n.fm.changed) || null,
    passages: passages(n.body),
    read_free: [].concat(n.fm.read_free || []).map(String).filter(u => /^https:\/\//.test(u)),
    cover: /^https:\/\//.test(n.fm.cover || '') ? n.fm.cover : null,
  };
});

// ---------- the word bank ----------
// Word notes, filed from capture/ by file-captures.mjs (or made by hand from the same frontmatter).
const words = walkAll().map(f => ({ title: path.basename(f, '.md'), ...readNote(f) }))
  .filter(n => n.fm.type === 'word' && n.fm.publish === true)
  .map(n => ({
    word: clean(n.fm.word || n.title),
    definition: clean(n.fm.definition) || null,
    sentence: clean(n.fm.sentence) || null,
    book: clean(n.fm.book) || null,
    page: n.fm.page ?? null,
    added: day(n.fm.added),
  }));

// ---------- films and music ----------
// A note with `type: film` or `type: music` and `publish: true`. `director:` or `artist:` says who made it.
// status: `done`; `watching`, `listening` or `reading` for now; anything else for "want to".

const works = walkAll().map(f => ({ file: f, title: path.basename(f, '.md'), ...readNote(f) }))
  .filter(n => ['film', 'music'].includes(n.fm.type) && n.fm.publish === true && n.fm.draft !== true).map(n => {
    const title = clean(n.fm.title || n.title);
    const s = String(n.fm.status || '').toLowerCase();
    return {
      kind: n.fm.type,
      slug: slugify(title),
      title,
      by: clean(n.fm.director || n.fm.artist || n.fm.by || n.fm.author) || null,
      year: yearOf(n.fm.year),
      country: clean(n.fm.country) || null,
      status: s === 'done' ? 'done' : ['watching', 'listening', 'reading', 'now'].includes(s) ? 'now' : 'want',
      started: day(n.fm.started),
      finished: day(n.fm.finished),
      changed: clean(n.fm.changed) || null,
      passages: passages(n.body),
      cover: /^https:\/\//.test(n.fm.cover || '') ? n.fm.cover : null,
    };
  });

// ---------- up next (classics.md) ----------

function upNext() {
  const file = path.join(LIB, 'classics.md');
  if (!fs.existsSync(file)) return [];
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  const i = lines.findIndex(l => /^\*\*Up next, in order\*\*/.test(l));
  if (i < 0) return [];
  const out = [];
  for (const l of lines.slice(i + 1)) {
    if (!/^\d+\. /.test(l)) { if (out.length && l.trim() === '') break; continue; }
    // 1. **Hugo, *Les Misérables*** (Phase 5) — why…
    const m = l.match(/^\d+\. \*\*(.+?), \*(.+?)\*\*\*(.*)$/);
    if (!m) continue;
    const why = clean(m[3].replace(/^\s*\([^)]*\)\s*/, '').replace(/^[—–-]\s*/, ''));
    out.push({ title: clean(m[2]), author: clean(m[1]), why: (why.match(/^.*?[.!?](\s|$)/) || [why])[0].trim() });
  }
  return out.filter(b => !books.some(x => norm(x.title) === norm(b.title) && x.status !== 'want'));
}

// ---------- the canon (Reading canon.md) ----------

function canon() {
  const file = fs.readdirSync(path.join(LIB, 'Canons')).includes('Reading canon.md')
    ? path.join(LIB, 'Canons', 'Reading canon.md') : null;
  if (!file) return [];
  const groups = [];
  let group = null, sub = null;
  for (const l of readNote(file).body.split('\n')) {
    const h = l.match(/^## (?:\d+\.\s*)?(.+)$/);
    if (h) { group = { name: clean(h[1]), books: [] }; groups.push(group); sub = null; continue; }
    const s = l.match(/^\*\*(.+)\*\*\s*$/);
    if (s) { sub = clean(s[1]); continue; }
    const b = l.match(/^- (?:(.+?) — )?\*(.+?)\*(.*)$/);
    if (!b || !group) continue;
    const title = clean(b[2]);
    // A book I have a published note for stays, marked with its status, so the gap map and timeline can count it.
    // One with only a private note is left out, as before.
    const mine = books.find(x => published.get(x.slug)?.has(norm(title)));
    if (known.has(norm(title)) && !mine) continue;
    group.books.push({ title, author: b[1] ? clean(b[1]) : null, extra: clean(b[3].replace('★', '')) || null, star: b[3].includes('★'), sub,
      ...(mine ? { mine: mine.slug, status: mine.status } : {}) });
  }
  return groups.filter(g => g.books.length);
}

// The film and music canons: only so that a note naming an unseen film or album can draw it as a faint node.
// Film: "- *Title* (1953) — Director ★". Music: "- Artist — *Work* (1959)".
function otherCanon(file, form) {
  const p = VAULTS.flatMap(v => [path.join(v, 'Canons', file), path.join(v, file)]).find(f => fs.existsSync(f));
  if (!p) return [];
  return readNote(p).body.split('\n').flatMap(l => {
    const f = l.match(/^- \*(.+?)\*\s*(?:\((\d{4})\))?.*?(?:— (.+?))?\s*★?\s*$/);
    const m = l.match(/^- (.+?) — \*(.+?)\*/);
    const y = l.match(/\((?:c\. )?(\d{4})/);
    if (form === 'film' && f) return [{ title: clean(f[1]), author: f[3] ? clean(f[3].replace('★', '')) : null, year: f[2] ? +f[2] : null, form }];
    if (form === 'music' && m) return [{ title: clean(m[2]), author: clean(m[1]), year: y ? +y[1] : null, form }];
    return [];
  });
}

// ---------- covers and free reading links ----------

const CACHE = path.join(DATA, 'lookups.json');
const cache = fs.existsSync(CACHE) ? JSON.parse(fs.readFileSync(CACHE, 'utf8')) : {};
const UA = { 'User-Agent': 'library-site-builder/1.0 (personal reading site)' };

// Covers are a nice-to-have: they must never slow down or block a publish. One short request per new book,
// no retries, and if Open Library fails once it's skipped for the rest of the run (and tried again next time).
const surname = a => (a || '').split(/\s+(?:&|and)\s+|,/)[0].trim().split(' ').pop().toLowerCase();
const titleMatches = (theirs, ours) => { const t = norm(theirs), o = norm(ours); return t === o || t.startsWith(o + ' '); };
let coversDown = false;
const used = new Set();

async function coverFor(b) {
  const key = `${norm(b.title)}|${surname(b.author)}`;
  used.add(key);
  if (cache[key]?.cover !== undefined || OFFLINE || coversDown) return cache[key]?.cover || null;
  try {
    const q = encodeURIComponent;
    const r = await fetch(`https://openlibrary.org/search.json?title=${q(b.title)}${b.author ? `&author=${q(b.author)}` : ''}&limit=5&fields=title,cover_i`,
      { headers: UA, signal: AbortSignal.timeout(5000) });
    if (!r.ok) throw new Error(String(r.status));
    const hit = ((await r.json()).docs || []).find(d => d.cover_i && titleMatches(d.title, b.title));
    cache[key] = { cover: hit ? `https://covers.openlibrary.org/b/id/${hit.cover_i}-M.jpg` : null };
    return cache[key].cover;
  } catch {
    coversDown = true;
    return null;
  }
}

// Free copies: only the exact links I put in a note's `read_free:`. The site's "Where to read free" section lists
// the libraries I use for everything else.
const linkName = url => ({ 'gutenberg.org': 'Project Gutenberg', 'standardebooks.org': 'Standard Ebooks', 'archive.org': 'Internet Archive',
  'globalgreyebooks.com': 'Global Grey', 'planetebook.com': 'Planet eBook', 'aliceandbooks.com': 'AliceAndBooks',
  'en.wikisource.org': 'Wikisource', 'fadedpage.com': 'Faded Page', 'librivox.org': 'LibriVox' })[new URL(url).hostname.replace(/^www\./, '')]
  || new URL(url).hostname.replace(/^www\./, '');

const up = upNext();
for (const b of [...books, ...up]) {
  b.cover = b.cover || await coverFor(b);
  b.free = (b.read_free || []).map(url => ({ name: linkName(url), url }));
  delete b.read_free;
}
if (coversDown) console.log("Open Library didn't answer, so new covers were skipped. They'll be tried again next publish.");

// ---------- the map: how books and ideas link ----------
// Lines come only from links I wrote: a [[wikilink]] from one published note to another, or, under
// "## Connections", an *italic title* naming an up-next or canon book (drawn as a faint node).
// A line's text is shown only when it comes from "## Connections"; other links draw a bare line.

function buildMap(canonGroups) {
  const all = walkAll().map(f => ({ file: f, title: path.basename(f, '.md'), ...readNote(f) }));
  const nodes = new Map(); // id -> node
  const byName = new Map(); // normalised note name or alias -> id
  for (const b of books) {
    const n = notes.find(x => clean(x.fm.title || x.title) === b.title);
    const id = `book:${b.slug}`;
    nodes.set(id, { id, kind: 'book', title: b.title, author: b.author, status: b.status, slug: b.slug, note: n });
    for (const name of [n.title, b.title, ...[].concat(n.fm.aliases || [])]) byName.set(norm(String(name)), id);
  }
  // Films and music sit on the same map as the books.
  for (const w of works) {
    const n = all.find(x => ['film', 'music'].includes(x.fm.type) && clean(x.fm.title || x.title) === w.title);
    const id = `${w.kind}:${w.slug}`;
    nodes.set(id, { id, kind: w.kind, title: w.title, author: w.by, status: w.status === 'now' ? 'reading' : w.status, slug: w.slug, note: n });
    for (const name of [n.title, w.title, ...[].concat(n.fm.aliases || [])]) byName.set(norm(String(name)), id);
  }
  // Essays (`type: essay`) and idea notes (any other published note that isn't a book, film or album) are nodes too.
  for (const n of all.filter(x => x.fm.publish === true && !['literature', 'film', 'music'].includes(x.fm.type) && x.fm.draft !== true)) {
    const essay = n.fm.type === 'essay';
    const title = clean(n.fm.title || n.title);
    const id = `${essay ? 'essay' : 'idea'}:${slugify(title)}`;
    nodes.set(id, {
      id, kind: essay ? 'essay' : 'idea', title, slug: slugify(title), note: n, body: ideaBody(n.body),
      date: day(n.fm.date) || null, summary: clean(n.fm.summary) || null,
    });
    for (const name of [n.title, title, ...[].concat(n.fm.aliases || [])]) byName.set(norm(String(name)), id);
  }
  const unread = new Map(); // normalised title -> { title, author }
  for (const b of up) unread.set(norm(b.title), { title: b.title, author: b.author, next: true });
  for (const g of canonGroups) for (const b of g.books) if (!b.mine && !unread.has(norm(b.title))) unread.set(norm(b.title), { title: b.title, author: b.author });
  for (const b of [...otherCanon('Film canon.md', 'film'), ...otherCanon('Music canon.md', 'music')])
    if (!unread.has(norm(b.title))) unread.set(norm(b.title), b);
  const unreadNode = name => {
    const t = unread.get(norm(name));
    if (!t || byName.has(norm(name))) return null;
    const id = `unread:${slugify(t.title)}`;
    if (!nodes.has(id)) nodes.set(id, { id, kind: 'unread', title: t.title, author: t.author || null, next: !!t.next, ...(t.form ? { form: t.form } : {}) });
    return id;
  };

  const edges = new Map(); // "a|b" -> edge
  const addEdge = (from, to, text) => {
    if (!to || from === to) return;
    const key = [from, to].sort().join('|');
    const e = edges.get(key) || { source: from, target: to, notes: [] };
    if (text && !e.notes.includes(text)) e.notes.push(text);
    edges.set(key, e);
  };
  const italics = line => [...line.replace(/\*\*/g, '').matchAll(/(?<![*\w])\*([^*]+)\*(?![*\w])/g)].map(m => m[1]);
  for (const node of [...nodes.values()].filter(n => n.note)) {
    const essay = node.kind === 'essay';
    const lines = node.note.body.replace(/```[\s\S]*?```/g, '').replace(/%%[\s\S]*?%%/g, '').split('\n');
    let inConnections = false;
    for (const line of lines) {
      if (/^#{1,6} /.test(line)) inConnections = /^## connections\s*$/i.test(line.trim());
      // The sentence shown on a line: the Connections bullet, or for an essay, its summary.
      const bullet = inConnections && /^[-*] /.test(line) ? clean(line.replace(/^[-*] /, '').replace(/\s+-\s*$/, '')) : null;
      const text = bullet || (essay ? node.summary || `Essay: ${node.title}` : null);
      for (const m of line.matchAll(/\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]*))?\]\]/g)) {
        // [[classics|Plato's Republic]]: the target is a list, but the shown text names a book.
        const to = byName.get(norm(m[1])) || (m[2] && byName.get(norm(m[2].replace(/^.*?'s /, '')))) || unreadNode(m[1]);
        addEdge(node.id, to, text);
      }
      // An *italic title* links too: anywhere in an essay, and under Connections in other notes.
      if (!essay && !text) continue;
      for (const t of italics(line)) addEdge(node.id, byName.get(norm(t)) || unreadNode(t), text);
    }
  }
  return {
    nodes: [...nodes.values()].map(({ note, ...n }) => n),
    edges: [...edges.values()],
  };
}

// An idea note's text for its page: paragraphs and bullets, Obsidian links turned to plain text.
function ideaBody(body) {
  return body.replace(/```[\s\S]*?```/g, '').split('\n').map(l => l.replace(/\s+$/, ''))
    .filter(l => l.trim() && !/^---+$/.test(l.trim())).map(clean).filter(Boolean);
}

const canonGroups = canon();
const write0 = (f, v) => fs.writeFileSync(path.join(DATA, f), JSON.stringify(v, null, 2) + '\n');
write0('map.json', buildMap(canonGroups));

const write = (f, v) => fs.writeFileSync(path.join(DATA, f), JSON.stringify(v, null, 2) + '\n');
write('books.json', books);
write('works.json', works);
write('words.json', words);
write('upnext.json', up);
write('canon.json', canonGroups);
write('lookups.json', Object.fromEntries(Object.entries(cache).filter(([k, v]) => used.has(k) && v.cover !== undefined).map(([k, v]) => [k, { cover: v.cover }]).sort()));
console.log(`Exported ${books.length} books, ${words.length} words, ${works.length} films and albums, ${up.length} up next, ${canonGroups.reduce((n, g) => n + g.books.length, 0)} canon titles.`);
