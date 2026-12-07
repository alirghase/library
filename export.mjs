// Reads the vault's library folder and writes the public data the site is built from (data/*.json).
// Runs on my Mac (publish.sh), never in CI: the vault is not in this repo.
//
// Only these leave the vault:
//   - book notes with `type: literature` and `publish: true`: title, author, genre, status, dates,
//     `translation:`, `changed:` and the bullets under "## Best passages". Nothing else in the note.
//   - the "Up next, in order" list in classics.md (title, author, the first sentence of the why).
//   - Reading canon.md (author and title only), minus the books I have notes for.
// Covers and free reading links are looked up once and cached in data/lookups.json.
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';

const LIB = process.argv[2];
if (!LIB || !fs.existsSync(LIB)) { console.error('Usage: node export.mjs <vault>/personal/library'); process.exit(1); }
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
  for (const l of section(body, 'Best passages')) {
    if (/^[-*] /.test(l)) items.push(l.replace(/^[-*] /, ''));
    else if (items.length && /^\s+\S/.test(l)) items[items.length - 1] += '\n' + l.trim();
  }
  return items.map(clean).filter(Boolean);
}

const notes = walk(LIB).map(f => ({ file: f, title: path.basename(f, '.md'), ...readNote(f) }))
  .filter(n => n.fm.type === 'literature');
// Obsidian `aliases:` count too, so "1984" in the canon matches the note "Nineteen Eighty-Four".
const known = new Set(notes.flatMap(n => [n.fm.title || n.title, ...[].concat(n.fm.aliases || [])].map(t => norm(String(t)))));

const books = notes.filter(n => n.fm.publish === true).map(n => {
  const title = clean(n.fm.title || n.title);
  return {
    slug: slugify(title),
    title,
    author: clean(n.fm.author) || null,
    genre: clean(n.fm.genre) || null,
    status: n.fm.status === 'done' ? 'done' : n.fm.status === 'reading' ? 'reading' : 'want',
    started: day(n.fm.started),
    finished: day(n.fm.finished),
    translation: clean(n.fm.translation) || null,
    changed: clean(n.fm.changed) || null,
    passages: passages(n.body),
    read_free: [].concat(n.fm.read_free || []).map(String).filter(u => /^https:\/\//.test(u)),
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
    if (known.has(norm(title))) continue;
    group.books.push({ title, author: b[1] ? clean(b[1]) : null, extra: clean(b[3].replace('★', '')) || null, star: b[3].includes('★'), sub });
  }
  return groups.filter(g => g.books.length);
}

// ---------- covers and free reading links ----------

const CACHE = path.join(DATA, 'lookups.json');
const cache = fs.existsSync(CACHE) ? JSON.parse(fs.readFileSync(CACHE, 'utf8')) : {};
const UA = { 'User-Agent': 'library-site-builder/1.0 (personal reading site)' };

async function get(url, { timeout = 30000, tries = 2 } = {}) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(timeout) });
      if (!r.ok) throw new Error(`${r.status} ${new URL(url).hostname}`);
      return r;
    } catch (e) {
      if (i >= tries) throw e;
      await new Promise(r => setTimeout(r, 2000 * i));
    }
  }
}
const getJson = async (url, opts) => (await get(url, opts)).json();

const surname = a => (a || '').split(/\s*(?:&|and|,)\s*/)[0].trim().split(' ').pop().toLowerCase();
const titleMatches = (theirs, ours) => { const t = norm(theirs), o = norm(ours); return t === o || t.startsWith(o + ' ') || t.startsWith(o); };
const unxml = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&');

// Project Gutenberg's own search (an OPDS feed): fast and official. Everything on it is public domain in the US.
async function gutenbergSearch(b) {
  const xml = await (await get(`https://www.gutenberg.org/ebooks/search.opds/?query=${encodeURIComponent(`${b.title} ${surname(b.author)}`.trim())}`)).text();
  for (const entry of xml.split('<entry>').slice(1)) {
    const id = (entry.match(/<id>[^<]*\/ebooks\/(\d+)(?:\.opds)?<\/id>/) || [])[1];
    const title = unxml((entry.match(/<title[^>]*>([^<]*)<\/title>/) || [])[1] || '');
    if (id && titleMatches(title.split(/[;:]/)[0], b.title) && (!b.author || unxml(entry).toLowerCase().includes(surname(b.author))))
      return `https://www.gutenberg.org/ebooks/${id}`;
  }
  return null;
}
// Gutendex, the fallback when Gutenberg's search is down. Often slow, so a long timeout.
async function gutendexSearch(b) {
  const r = await getJson(`https://gutendex.com/books/?search=${encodeURIComponent(`${b.title} ${surname(b.author)}`.trim())}`, { timeout: 60000 });
  const hit = (r.results || []).find(d => d.copyright === false && titleMatches(d.title.split(/[;:]/)[0], b.title)
    && (!b.author || d.authors.some(a => a.name.toLowerCase().includes(surname(b.author)))));
  return hit ? `https://www.gutenberg.org/ebooks/${hit.id}` : null;
}

// Each lookup stores a link, or null for "checked, nothing there". A lookup that failed (timeout, server down)
// stores nothing, so the next run tries it again.
const LOOKUPS = {
  async cover(b) {
    const q = encodeURIComponent;
    const r = await getJson(`https://openlibrary.org/search.json?title=${q(b.title)}${b.author ? `&author=${q(b.author)}` : ''}&limit=5&fields=title,cover_i,author_name`);
    const hit = (r.docs || []).find(d => d.cover_i && titleMatches(d.title, b.title));
    return hit ? `https://covers.openlibrary.org/b/id/${hit.cover_i}-M.jpg` : null;
  },
  async gutenberg(b) {
    try { return await gutenbergSearch(b); }
    catch (e) { console.warn(`  Gutenberg search failed (${e.message}), trying Gutendex`); return gutendexSearch(b); }
  },
  async archive(b) {
    const query = `title:(${b.title}) AND mediatype:texts AND NOT collection:(inlibrary) AND NOT collection:(printdisabled) AND NOT collection:(lendinglibrary)${b.author ? ` AND creator:(${surname(b.author)})` : ''}`;
    const r = await getJson(`https://archive.org/advancedsearch.php?q=${encodeURIComponent(query)}&fl[]=identifier&fl[]=title&sort[]=downloads+desc&rows=5&output=json`);
    const hit = (r.response?.docs || []).find(d => titleMatches([].concat(d.title)[0], b.title));
    return hit ? `https://archive.org/details/${hit.identifier}` : null;
  },
};

async function lookup(b) {
  const key = `${norm(b.title)}|${surname(b.author)}`;
  const found = cache[key] || {};
  if (OFFLINE) return found;
  const todo = Object.keys(LOOKUPS).filter(k => found[k] === undefined);
  if (!todo.length) return found;
  console.log(`Looking up ${b.title}: ${todo.join(', ')}`);
  for (const k of todo) {
    try { found[k] = await LOOKUPS[k](b); }
    catch (e) { console.warn(`  ${k}: ${e.message}. Will try again next run.`); }
  }
  found.checked = new Date().toISOString().slice(0, 10);
  cache[key] = found;
  fs.writeFileSync(CACHE, JSON.stringify(cache, null, 2) + '\n'); // keep progress if the run is stopped
  await new Promise(r => setTimeout(r, 300)); // be gentle with free services
  return found;
}

// Global Grey, Planet eBook and AliceAndBooks have no search API: link a site search instead.
// Only offered for books that are public domain (found on Gutenberg) or that I gave a link for.
const siteSearch = (site, b) => `https://duckduckgo.com/?q=${encodeURIComponent(`site:${site} ${b.title} ${b.author || ''}`.trim())}`;

function freeLinks(b, found) {
  const links = b.read_free.map(url => ({ name: new URL(url).hostname.replace(/^www\./, ''), url, exact: true }));
  if (found.gutenberg) links.push({ name: 'Project Gutenberg', url: found.gutenberg, exact: true });
  if (found.archive) links.push({ name: 'Internet Archive', url: found.archive, exact: true });
  if (found.gutenberg) for (const [name, site] of [['Global Grey', 'globalgreyebooks.com'], ['Planet eBook', 'planetebook.com'], ['AliceAndBooks', 'aliceandbooks.com']])
    links.push({ name, url: siteSearch(site, b), exact: false });
  return links;
}

const up = upNext();
for (const b of books) {
  const found = await lookup(b);
  b.cover = b.cover || found.cover || null;
  b.free = freeLinks(b, found);
}
for (const b of up) {
  const found = await lookup(b);
  b.cover = found.cover || null;
  b.free = freeLinks({ ...b, read_free: [] }, found);
}

const write = (f, v) => fs.writeFileSync(path.join(DATA, f), JSON.stringify(v, null, 2) + '\n');
write('books.json', books);
write('upnext.json', up);
write('canon.json', canon());
write('lookups.json', Object.fromEntries(Object.entries(cache).sort()));
console.log(`Exported ${books.length} books, ${up.length} up next, ${canon().reduce((n, g) => n + g.books.length, 0)} canon titles.`);
