// Builds the library pages from data/*.json (written by export.mjs from the vault) into public/.
// No vault access and no network here: it runs the same on my Mac and in GitHub Actions.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { readCapture, passageText, slugOf } from './lib/capture.mjs';

const OUT = 'public';
const BASE = (process.env.BASE ?? '/library').replace(/\/$/, ''); // served at alirghase.github.io/library
const SITE = 'https://alirghase.github.io';
const BRAND = 'Ali';
const read = f => fs.existsSync(`data/${f}`) ? JSON.parse(fs.readFileSync(`data/${f}`, 'utf8')) : [];
const books = read('books.json');
const upnext = read('upnext.json');
const works = read('works.json'); // films and music
const map = fs.existsSync('data/map.json') ? JSON.parse(fs.readFileSync('data/map.json', 'utf8')) : { nodes: [], edges: [] };
const key = t => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/^(the|a|an) /, '').replace(/[^a-z0-9]+/g, ' ').trim();
const queued = new Set(upnext.map(b => key(b.title)));
// The whole canon, with the books I have notes for marked `mine` (for the gap map and the timeline)...
const canonAll = read('canon.json');
// ...and the rest of it, minus those and what's already in the up-next queue.
const canon = canonAll.map(g => ({ ...g, books: g.books.filter(b => !b.mine && !queued.has(key(b.title))) })).filter(g => g.books.length);
const CSS = fs.readFileSync('style.css', 'utf8');

// ---------- captures ----------
// Words and quotes added from the phone (/add/) or by Claude land in capture/ and show here at once, without the
// Mac. The next publish files them into the vault (file-captures.mjs), and they come back through data/. A quote
// joins its book's passages with the same text it will have in the book note, so its page address never changes.
const readDir = d => fs.existsSync(d) ? fs.readdirSync(d).filter(f => f.endsWith('.md')).sort().map(f => readCapture(fs.readFileSync(path.join(d, f), 'utf8'))).filter(e => e?.publish) : [];
const capturedQuotes = readDir('capture/quotes').filter(q => q.type === 'quote' && q.quote);
const looseSources = []; // quotes from a book with no published note: shown, linked to the commonplace book
for (const q of capturedQuotes) {
  const b = books.find(x => key(x.title) === key(q.book || ''));
  if (b) { b.passages = [...(b.passages || []), passageText(q)]; continue; }
  const title = q.book || 'Unknown book';
  let s = looseSources.find(x => key(x.title) === key(title));
  if (!s) looseSources.push(s = { kind: 'book', slug: slugOf(title), title, author: q.author, passages: [] });
  s.passages.push(passageText(q));
}
// The word bank: words filed in the vault (data/words.json) and words captured since, newest first.
const words = [...read('words.json'), ...readDir('capture/words').filter(w => w.type === 'word' && w.word)]
  .sort((a, b) => (b.added || '').localeCompare(a.added || '') || a.word.localeCompare(b.word));

// Where I read free: legal sources only.
const SOURCES = [
  ['Project Gutenberg', 'https://www.gutenberg.org/', 'Over 75,000 public-domain ebooks. The first place to look for anything old.'],
  ['Standard Ebooks', 'https://standardebooks.org/', 'Public-domain classics, carefully proofread and beautifully typeset.'],
  ['Global Grey', 'https://www.globalgreyebooks.com/', 'Free classics and philosophy, cleanly formatted.'],
  ['Planet eBook', 'https://www.planetebook.com/', 'Free classic literature as clean PDFs and ebooks.'],
  ['AliceAndBooks', 'https://www.aliceandbooks.com/', 'Free classics to read online or download, by category.'],
  ['Wikisource', 'https://en.wikisource.org/', 'Public-domain texts and old translations, such as Gummere\'s Seneca.'],
  ['Perseus Digital Library', 'https://www.perseus.tufts.edu/hopper/', 'Greek and Latin classics in the original and in translation.'],
  ['Ganjoor', 'https://ganjoor.net/', 'Persian poetry in Farsi: Ferdowsi, Rumi, Hafez, Attar, Saadi.'],
  ['Internet Archive', 'https://archive.org/details/texts', 'Scans of old books and editions.'],
  ['Open Library', 'https://openlibrary.org/', 'Borrow ebooks of newer books for free with an account.'],
  ['Libby', 'https://libbyapp.com/', 'Borrow ebooks and audiobooks free with a library card.'],
  ['LibriVox', 'https://librivox.org/', 'Free audiobooks of public-domain books, read by volunteers.'],
  ['Athenaeum Book Club', 'https://athenaeum.substack.com/', 'A Substack book club for reading the classics together.'],
];

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Small inline Markdown: *italic*, **bold**, [text](https://…). Everything else is escaped.
const inline = s => esc(s)
  .replace(/\*\*(.+?)\*\*(?!\*)/g, '<strong>$1</strong>')
  .replace(/(^|[^*\w])\*(?!\s)(.+?)\*(?!\w)/g, '$1<em>$2</em>')
  .replace(/\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g, '<a href="$2">$1</a>')
  .replace(/\n/g, '<br>');
const date = d => d ? new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '';
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

function cover(b, size = '') {
  const label = `${esc(b.title)}${b.author ? ` by ${esc(b.author)}` : ''}`;
  return b.cover
    ? `<div class="cover ${size}"><img src="${esc(b.cover)}" alt="Cover of ${label}" loading="lazy" onerror="this.parentNode.classList.add('plain');this.remove()"><span class="plain-title">${esc(b.title)}</span></div>`
    : `<div class="cover plain ${size}" aria-hidden="true"><span class="plain-title">${esc(b.title)}</span></div>`;
}

function card(b, { link = true, note = '', href = `${BASE}/book/${b.slug}/` } = {}) {
  const by = b.author || b.by;
  const inner = `${cover(b)}<h3>${esc(b.title)}</h3>${by ? `<p class="by">${esc(by)}</p>` : ''}${note ? `<p class="meta">${note}</p>` : ''}`;
  return `<li class="card">${link ? `<a href="${href}">${inner}</a>` : inner}</li>`;
}

// ---------- the commonplace book ----------
// Every bullet under "## Best passages" (or "## Best moments" for films and music) is a passage. Its first line is
// the passage, the lines indented under it are why it struck me. Starting it with ★ marks a favourite.
// Each gets its own page; the id comes from its text, so it stays put when passages are added around it.

const workHref = w => `${BASE}/${w.kind}/${w.slug}/`;
const sources = [...books.map(b => ({ ...b, kind: 'book', by: b.author, href: `${BASE}/book/${b.slug}/` })), ...works.map(w => ({ ...w, href: workHref(w) })),
  ...looseSources.map(s => ({ ...s, by: s.author, href: `${BASE}/passages/` }))];
const passages = sources.flatMap(s => (s.passages || []).map(text => {
  const [first, ...rest] = text.split('\n');
  return {
    id: `${s.slug}-${crypto.createHash('sha1').update(text).digest('hex').slice(0, 6)}`,
    quote: first.replace(/^★\s*/, ''), why: rest.join('\n'), fav: /^★/.test(first), src: s,
  };
}));
const passageHref = p => `${BASE}/passage/${p.id}/`;

function passageItem(p) {
  return `<li class="passage" data-text="${esc([p.quote, p.why, p.src.title, p.src.by].join(' ').toLowerCase())}">
    <a class="quote-link" href="${passageHref(p)}"><blockquote>${inline(p.quote)}</blockquote></a>
    ${p.why ? `<p class="small why-line">${inline(p.why)}</p>` : ''}
    <p class="meta"><a href="${p.src.href}"><em>${esc(p.src.title)}</em></a>${p.src.by ? `<span>${esc(p.src.by)}</span>` : ''}${p.fav ? '<span>★ favourite</span>' : ''}</p>
  </li>`;
}

function passagesPage() {
  const intro = `<div class="intro col-wide"><p class="eyebrow">Library</p><h1>Commonplace book</h1>
  <p class="lede">Every passage that stopped me, from books, films and music, each with a line on why. Search them, or wander.</p></div>`;
  if (!passages.length) return `${intro}<p class="small empty-line">No passages yet. They come from the bullets under <span class="mono">## Best passages</span> in a published note.</p>`;
  const bySource = sources.filter(s => s.passages?.length);
  return `${intro}
<div class="search-row"><input type="search" id="q" placeholder="Search ${plural(passages.length, 'passage')}…" aria-label="Search passages">
  <select id="src" aria-label="From"><option value="">Everything</option>${bySource.map(s => `<option value="${esc(s.title.toLowerCase())}">${esc(s.title)}</option>`).join('')}</select></div>
<ul class="passages" id="passages">${passages.map(passageItem).join('')}</ul>
<p class="small empty-line" id="none" hidden>Nothing matches.</p>
<script>
const q = document.getElementById('q'), src = document.getElementById('src'), items = [...document.querySelectorAll('#passages .passage')];
const run = () => { const t = q.value.trim().toLowerCase(), s = src.value; let n = 0;
  items.forEach(li => { const on = (!t || li.dataset.text.includes(t)) && (!s || li.dataset.text.includes(s)); li.hidden = !on; n += on; });
  document.getElementById('none').hidden = n > 0; };
q.oninput = src.onchange = run;
</script>`;
}

function passagePage(p, i) {
  const prev = passages[(i - 1 + passages.length) % passages.length], next = passages[(i + 1) % passages.length];
  return `
<a class="back" href="${BASE}/passages/">← Commonplace book</a>
<article class="book passage-page">
  <blockquote class="big-quote">${inline(p.quote)}</blockquote>
  ${p.why ? `<p class="why-big">${inline(p.why)}</p>` : ''}
  <p class="attribution">— <a href="${p.src.href}"><em>${esc(p.src.title)}</em></a>${p.src.by ? `, ${esc(p.src.by)}` : ''}</p>
  ${passages.length > 1 ? `<nav class="pager"><a href="${passageHref(prev)}">← Previous</a><a href="${passageHref(next)}">Next →</a></nav>` : ''}
</article>`;
}

// The home page's daily card: a passage, picked by the date in the reader's browser so it changes each day without a
// rebuild. With no passages yet, it draws on the sentences I wrote on the map's lines instead.
function dailyCard() {
  const pool = passages.length
    ? passages.map(p => ({ label: 'Passage of the day', q: inline(p.quote), why: p.why ? inline(p.why) : '', src: esc(p.src.title), by: esc(p.src.by || ''), href: passageHref(p) }))
    : map.edges.flatMap(e => e.notes.map(t => {
        const a = nodeById.get(e.source), b = nodeById.get(e.target);
        return { label: 'From my notes', q: inline(t), why: '', src: `${esc(a.title)} → ${esc(b.title)}`, by: '', href: hrefOf(a) || hrefOf(b) || `${BASE}/map/` };
      }));
  if (!pool.length) return '';
  const first = pool[0];
  return `<section id="daily" class="daily">
  <p class="eyebrow" id="daily-label">${first.label}</p>
  <blockquote class="big-quote" id="daily-q">${first.q}</blockquote>
  <p class="small why-line" id="daily-why"${first.why ? '' : ' hidden'}>${first.why}</p>
  <p class="attribution">— <a id="daily-src" href="${first.href}"><em>${first.src}</em></a><span id="daily-by">${first.by ? `, ${first.by}` : ''}</span></p>
</section>
<script>
(() => { const pool = ${JSON.stringify(pool).replace(/</g, '\\u003c')};
  const d = Math.floor((Date.now() - new Date().getTimezoneOffset() * 60000) / 864e5), p = pool[(d * 2654435761 >>> 0) % pool.length];
  const $ = id => document.getElementById(id);
  $('daily-label').textContent = p.label; $('daily-q').innerHTML = p.q; $('daily-why').innerHTML = p.why; $('daily-why').hidden = !p.why;
  $('daily-src').href = p.href; $('daily-src').innerHTML = '<em>' + p.src + '</em>'; $('daily-by').innerHTML = p.by ? ', ' + p.by : '';
})();
</script>`;
}

// ---------- the canon in time and space: the timeline and the gap map ----------
// When and where each part of the canon was written. The canon's own headings say what each group is; this adds
// the centuries its books span (a few groups span two separate stretches) and whether it's a culture or a field.
// Keyed by group name, then by sub-heading. Ranges are years; negative is BC.

const ERAS = {
  'Ancient Near East & Americas': { is: 'culture', span: [[-2100, -1800], [1550, 1560]] },
  'Ancient Greece': { is: 'culture', subs: { 'Epic, myth & lyric': [[-750, -600]], Drama: [[-458, -405]], History: [[-430, -400]], Philosophy: [[-399, -330]] } },
  Rome: { is: 'culture', span: [[-55, 180]] },
  Persia: { is: 'culture', span: [[1010, 1390]] },
  'Arabic & Islamic Traditions': { is: 'culture', span: [[550, 650], [900, 1380]] },
  India: { is: 'culture', span: [[-1500, -1100], [-800, 400], [1905, 1915]] },
  China: { is: 'culture', span: [[-1000, -90], [1320, 1792]] },
  Japan: { is: 'culture', span: [[1000, 1371], [1689, 1702]] },
  'Jewish & Christian Traditions': { is: 'culture', subs: { Bible: [[-1000, 100]], Thought: [[-200, 200], [397, 1427]] } },
  'Medieval & Renaissance Europe': { is: 'culture', span: [[700, 1615]] },
  'The Novel: 18th–19th Century': { is: 'culture', subs: { 'Britain & Ireland': [[1719, 1891]], France: [[1759, 1885]], Germany: [[1774, 1774]], Russia: [[1840, 1886]], Americas: [[1850, 1899]] } },
  'Modern Fiction: Europe': { is: 'culture', span: [[1899, 2007]] },
  'Modern Fiction: United States': { is: 'culture', span: [[1920, 1985]] },
  'Modern Fiction: Latin America': { is: 'culture', span: [[1944, 2004]] },
  'Africa, the Caribbean & the Middle East': { is: 'culture', span: [[1235, 1240], [1950, 2006]] },
  'Modern Fiction: Asia': { is: 'culture', span: [[1914, 2007]] },
  Drama: { is: 'field', subs: { Shakespeare: [[1590, 1611]], 'Other playwrights': [[1592, 1993]] } },
  Poetry: { is: 'field', span: [[1609, 1990]] },
  'Political Thought': { is: 'field', span: [[1651, 1977]] },
  Philosophy: { is: 'field', span: [[1641, 1971]] },
  'History & Testimony': { is: 'field', span: [[1776, 1789], [1845, 2015]] },
  'Economics & Society': { is: 'field', span: [[1776, 2013]] },
  Science: { is: 'field', subs: { Foundations: [[-300, -300], [1543, 1859]], Modern: [[1916, 1988]] } },
  'Biology, Ecology & Medicine': { is: 'field', span: [[1628, 1628], [1814, 2020]] },
  Psychology: { is: 'field', span: [[1902, 2011]] },
  'Computing & AI': { is: 'field', subs: { Foundations: [[1854, 1979]], 'Modern AI': [[1995, 2020]], 'AI & society': [[2016, 2021]] } },
  'Technology, Systems & Futures': { is: 'field', span: [[1934, 2017]] },
  'Science Fiction': { is: 'field', subs: { Origins: [[1870, 1930]], 'Golden age & mid-century': [[1950, 1975]], Contemporary: [[1979, 2015]] } },
  'Utopia & Dystopia': { is: 'field', span: [[1826, 2020]] },
};
const eraOf = (g, sub) => { const e = ERAS[g] || {}; return (sub && e.subs?.[sub]) || e.span || (e.subs ? Object.values(e.subs).flat() : []); };
const bookBySlug = new Map(books.map(b => [b.slug, b]));
const readFlag = b => b.mine ? (bookBySlug.get(b.mine)?.status || b.status) : null; // 'done', 'reading' or 'want'

// A piecewise time axis: the ancient world is long and thin on books, the last three centuries crowded.
const AXIS = [[-2100, 0], [-800, .07], [0, .2], [500, .28], [1000, .36], [1500, .47], [1700, .57], [1800, .66], [1900, .8], [2030, 1]];
const tx = y => { y = Math.max(-2100, Math.min(2030, y)); for (let i = 1; i < AXIS.length; i++) if (y <= AXIS[i][0]) { const [a, fa] = AXIS[i - 1], [b, fb] = AXIS[i]; return fa + (fb - fa) * (y - a) / (b - a); } return 1; };
const yearLabel = y => y < 0 ? `${-y} BC` : y === 0 ? 'AD 1' : String(y);

function timelinePage() {
  const intro = `<div class="intro col-wide"><p class="eyebrow">Library</p><h1>Timeline of ideas</h1>
  <p class="lede">Every part of the canon, laid out by when it was written. Grey bands are what's there to read; black marks are what I've read, hollow ones what I'm reading. Empty rows are the centuries and cultures I haven't visited yet.</p></div>`;
  const L = 230, W = 1000, R = 24, ROW = 24, TOP = 34;
  const x = y => L + tx(y) * (W - L - R);
  // Rows: the canon groups in order of when they start, then what I've read from outside the canon, then films and music.
  const rows = canonAll.map(g => {
    const subs = [...new Set(g.books.map(b => b.sub))];
    const bands = subs.flatMap(sub => eraOf(g.name, sub));
    const mine = g.books.filter(b => b.mine).map(b => { const bk = bookBySlug.get(b.mine); const span = eraOf(g.name, b.sub)[0] || bands[0];
      return { title: bk?.title || b.title, href: `${BASE}/book/${b.mine}/`, status: readFlag(b), year: bk?.year ?? (span ? Math.round((span[0] + span[1]) / 2) : null) }; });
    return { name: g.name, bands, total: g.books.length, read: g.books.filter(b => readFlag(b) === 'done').length, marks: mine, start: Math.min(...bands.map(b => b[0]), 9999) };
  }).filter(r => r.bands.length).sort((a, b) => a.start - b.start);
  const inCanon = new Set(canonAll.flatMap(g => g.books.filter(b => b.mine).map(b => b.mine)));
  const outside = books.filter(b => !inCanon.has(b.slug) && b.year != null && b.status !== 'want');
  if (outside.length) rows.push({ name: 'Outside the canon', bands: [], marks: outside.map(b => ({ title: b.title, href: `${BASE}/book/${b.slug}/`, status: b.status, year: b.year })) });
  const seenWorks = works.filter(w => w.year != null && w.status !== 'want');
  if (seenWorks.length) rows.push({ name: 'Films and music', bands: [], film: true, marks: seenWorks.map(w => ({ title: w.title, href: workHref(w), status: w.status === 'now' ? 'reading' : 'done', year: w.year, kind: w.kind })) });
  const H = TOP + rows.length * ROW + 16;
  const ticks = AXIS.slice(0, -1).concat([[2000]]).map(([y]) => `<g class="tick"><line x1="${x(y).toFixed(1)}" x2="${x(y).toFixed(1)}" y1="${TOP - 8}" y2="${H - 10}"/><text x="${x(y).toFixed(1)}" y="${TOP - 14}">${yearLabel(y)}</text></g>`).join('');
  const body = rows.map((r, i) => {
    const cy = TOP + i * ROW + ROW / 2;
    // Merge overlapping stretches so a row's bands don't stack into darker patches.
    const merged = [...r.bands].sort((a, b) => a[0] - b[0]).reduce((m, [a, b]) => { const last = m.at(-1); if (last && a <= last[1]) last[1] = Math.max(last[1], b); else m.push([a, b]); return m; }, []);
    const bands = merged.map(([a, b]) => `<rect class="band" x="${x(a).toFixed(1)}" y="${cy - 5}" width="${Math.max(x(b) - x(a), 4).toFixed(1)}" height="10" rx="5"/>`).join('');
    // Marks close together share one label, so titles never print over each other.
    const ms = r.marks.filter(m => m.year != null).sort((a, b) => a.year - b.year);
    const clusters = ms.reduce((c, m) => { const last = c.at(-1); if (last && x(m.year) - x(last.at(-1).year) < 40) last.push(m); else c.push([m]); return c; }, []);
    const marks = ms.map(m => {
      const mx = x(m.year).toFixed(1);
      const shape = m.kind === 'film' ? `<path class="mark ${m.status}" d="M${(+mx - 5).toFixed(1)} ${cy - 6} L${(+mx + 6).toFixed(1)} ${cy} L${(+mx - 5).toFixed(1)} ${cy + 6} Z"/>` : `<circle class="mark ${m.status}" cx="${mx}" cy="${cy}" r="6"/>`;
      return `<a href="${m.href}"><g class="tl-mark"><title>${esc(m.title)} (${yearLabel(m.year)})</title>${shape}</g></a>`;
    }).join('') + clusters.map(c => {
      const label = c.map(m => m.title).join(' · '), x0 = x(c[0].year), x1 = x(c.at(-1).year), right = x1 + 10 + label.length * 6.4 < W;
      return `<text class="tl-label" x="${(right ? x1 + 10 : x0 - 10).toFixed(1)}" y="${cy + 4}" text-anchor="${right ? 'start' : 'end'}">${esc(label)}</text>`;
    }).join('');
    const empty = r.bands.length && !r.marks.length;
    return `<g class="tl-row${empty ? ' empty' : ''}"><text class="lane" x="${L - 14}" y="${cy + 4}">${esc(r.name.replace('Africa, the Caribbean & the Middle East', 'Africa, Caribbean, Middle East').replace('Modern Fiction: ', 'Modern fiction: '))}</text><line class="rule" x1="${L}" x2="${W - R}" y1="${cy}" y2="${cy}"/>${bands}${marks}</g>`;
  }).join('');
  const visited = rows.filter(r => r.bands.length && r.marks.length).length, all = rows.filter(r => r.bands.length).length;
  return `${intro}
<p class="small tl-sum">${visited} of ${all} parts of the canon visited so far.</p>
<div class="map timeline"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="The canon on a timeline, with what I've read marked">${ticks}${body}</svg></div>
<p class="small">Dates are when a work was written; a book note's <span class="mono">year:</span> places it exactly. The scale stretches the last three centuries, where most of the books are. See <a href="${BASE}/gaps/">the gap map</a> for what to read next in each.</p>`;
}

function gapsPage() {
  const intro = `<div class="intro col-wide"><p class="eyebrow">Library</p><h1>Gap map</h1>
  <p class="lede">The canon by culture and by field, shaded by how much of each I've read. Dashed tiles are unexplored. Each names where to start, from my own canon.</p></div>`;
  const tile = g => {
    const read = g.books.filter(b => readFlag(b) === 'done').length, now = g.books.filter(b => readFlag(b) === 'reading').length, n = g.books.length;
    const share = (read + now / 2) / n;
    const next = g.books.find(b => !b.mine && b.star) || g.books.find(b => !b.mine);
    const subs = [...new Set(g.books.map(b => b.sub).filter(Boolean))];
    const subRow = subs.length > 1 ? `<ul class="subs">${subs.map(s => { const bs = g.books.filter(b => b.sub === s), r = bs.filter(b => readFlag(b)).length;
      return `<li class="${r ? 'on' : ''}" title="${esc(s)}: ${r} of ${bs.length}">${esc(s)}</li>`; }).join('')}</ul>` : '';
    return `<li class="tile${read + now ? '' : ' unexplored'}" style="--share:${Math.round(Math.max(share, read + now ? .04 : 0) * 100)}%">
      <h3>${esc(g.name)}</h3>
      <p class="count">${read + now ? `${read} of ${n} read${now ? `, ${now} on the go` : ''}` : `Unexplored · ${n} books`}</p>
      <div class="bar"><span></span></div>
      ${subRow}
      ${next ? `<p class="start">Start: ${next.author ? `${esc(next.author)}, ` : ''}<em>${esc(next.title)}</em></p>` : ''}
    </li>`;
  };
  const by = is => canonAll.filter(g => (ERAS[g.name]?.is || 'field') === is);
  const unexplored = canonAll.filter(g => !g.books.some(b => readFlag(b) === 'done' || readFlag(b) === 'reading'));
  return `${intro}
<p class="small tl-sum">${canonAll.length - unexplored.length} of ${canonAll.length} explored.</p>
<section class="gap-sec"><div class="sec-head"><h2>Cultures</h2><span class="small">where and when</span></div><ul class="tiles">${by('culture').map(tile).join('')}</ul></section>
<section class="gap-sec"><div class="sec-head"><h2>Fields</h2><span class="small">what about</span></div><ul class="tiles">${by('field').map(tile).join('')}</ul></section>`;
}

// ---------- what changed me ----------
// Only the `changed:` lines, newest first: the running record of how the reading has changed what I do.

const changes = sources.filter(s => s.changed).map(s => ({ line: s.changed, src: s, when: s.finished || s.started || null }))
  .sort((a, b) => (b.when || '').localeCompare(a.when || ''));

function changedPage() {
  const intro = `<div class="intro col-wide"><p class="eyebrow">Library</p><h1>What changed me</h1>
  <p class="lede">A book has done its job when I act differently. This is the record: one line for each book, film or album that changed what I do.</p></div>`;
  if (!changes.length) return `${intro}<p class="small empty-line">Nothing yet. A line appears here when a published note has <span class="mono">changed:</span> filled in, usually when I finish it.</p>`;
  return `${intro}<ol class="wall">${changes.map(c => `<li><p class="wall-line">${inline(c.line)}</p><p class="meta"><a href="${c.src.href}"><em>${esc(c.src.title)}</em></a>${c.src.by ? `<span>${esc(c.src.by)}</span>` : ''}${c.when ? `<span>${date(c.when)}</span>` : ''}</p></li>`).join('')}</ol>`;
}

// ---------- the year in review ----------
// A page for every year with something finished or written in it. The current year's page says "so far" until
// December, when the home page starts pointing to it.

const yearOfDate = d => d ? +d.slice(0, 4) : null;
const NOW = new Date();
const reviewYears = [...new Set([...sources.map(s => yearOfDate(s.finished)), ...map.nodes.filter(n => n.kind === 'essay').map(n => yearOfDate(n.date))].filter(Boolean))].sort((a, b) => b - a);

function yearPage(y) {
  const finished = sources.filter(s => yearOfDate(s.finished) === y && s.status === 'done');
  const started = sources.filter(s => yearOfDate(s.started) === y && !finished.includes(s));
  const touched = [...finished, ...started];
  const essays = map.nodes.filter(n => n.kind === 'essay' && yearOfDate(n.date) === y);
  const degree = id => map.edges.filter(e => e.source === id || e.target === id).length;
  const hub = touched.map(s => ({ s, d: degree(`${s.kind}:${s.slug}`) })).sort((a, b) => b.d - a.d)[0];
  const kept = passages.filter(p => touched.includes(p.src));
  const fav = kept.find(p => p.fav) || kept[0];
  const changedThisYear = changes.filter(c => touched.includes(c.src));
  // Parts of the canon first visited this year.
  const firstYear = g => Math.min(...g.books.filter(b => b.mine).map(b => { const bk = bookBySlug.get(b.mine); return yearOfDate(bk?.finished) || yearOfDate(bk?.started) || 9999; }));
  const newParts = canonAll.filter(g => g.books.some(b => b.mine) && firstYear(g) === y);
  const soFar = y === NOW.getFullYear() && NOW.getMonth() < 11;
  const books_ = finished.filter(s => s.kind === 'book'), seen = finished.filter(s => s.kind !== 'book');
  const stat = (n, w) => `<div class="stat"><span class="n">${n}</span><span class="w">${w}</span></div>`;
  return `
<div class="intro col-wide"><p class="eyebrow">Library · year in review</p><h1>${y}${soFar ? ', so far' : ''}</h1>
<p class="lede">What I read, watched, wrote and kept in ${y}.</p></div>
<div class="stats">${stat(books_.length, books_.length === 1 ? 'book finished' : 'books finished')}${stat(seen.length, 'films and music')}${stat(essays.length, essays.length === 1 ? 'essay' : 'essays')}${stat(kept.length, kept.length === 1 ? 'passage kept' : 'passages kept')}</div>
${fav ? `<section><div class="sec-head"><h2>Favourite passage</h2></div><a class="quote-link" href="${passageHref(fav)}"><blockquote class="big-quote">${inline(fav.quote)}</blockquote></a><p class="attribution">— <em>${esc(fav.src.title)}</em></p></section>` : ''}
${changedThisYear.length ? `<section><div class="sec-head"><h2>What changed</h2></div><ol class="wall">${changedThisYear.map(c => `<li><p class="wall-line">${inline(c.line)}</p><p class="meta"><a href="${c.src.href}"><em>${esc(c.src.title)}</em></a></p></li>`).join('')}</ol></section>` : ''}
${books_.length ? `<section><div class="sec-head"><h2>Finished</h2><span class="small">${plural(books_.length, 'book')}</span></div><ul class="shelf">${books_.map(b => card(b, { href: b.href, note: date(b.finished) })).join('')}</ul></section>` : ''}
${seen.length ? `<section><div class="sec-head"><h2>Watched and heard</h2></div><ul class="shelf">${seen.map(w => card(w, { href: w.href, note: date(w.finished) })).join('')}</ul></section>` : ''}
${hub?.d ? `<section><div class="sec-head"><h2>Most connected</h2></div><p class="hub"><a href="${hub.s.href}"><em>${esc(hub.s.title)}</em></a> linked to ${plural(hub.d, 'other thing')} on <a href="${BASE}/map/">the map</a>${linksOf(`${hub.s.kind}:${hub.s.slug}`).length ? `: ${linksOf(`${hub.s.kind}:${hub.s.slug}`).map(l => `<em>${esc(l.other.title)}</em>`).join(', ')}` : ''}.</p></section>` : ''}
${essays.length ? `<section><div class="sec-head"><h2>Essays</h2></div><ul class="links">${essays.map(e => `<li><a href="${hrefOf(e)}"><strong>${esc(e.title)}</strong></a>${e.summary ? `<p class="small">${inline(e.summary)}</p>` : ''}</li>`).join('')}</ul></section>` : ''}
${newParts.length ? `<section><div class="sec-head"><h2>New ground</h2><a href="${BASE}/gaps/">Gap map →</a></div><p class="small" style="margin-top:14px">First books in: ${newParts.map(g => esc(g.name)).join(', ')}.</p></section>` : ''}
${started.length ? `<section><div class="sec-head"><h2>Started, still going</h2></div><ul class="links">${started.filter(s => s.status !== 'done').map(s => `<li><a href="${s.href}"><em>${esc(s.title)}</em></a>${s.by ? ` <span class="by">${esc(s.by)}</span>` : ''}</li>`).join('')}</ul></section>` : ''}
${reviewYears.length > 1 ? `<p class="small" style="margin-top:56px">Other years: ${reviewYears.filter(o => o !== y).map(o => `<a href="${BASE}/year/${o}/">${o}</a>`).join(' · ')}</p>` : ''}`;
}

// ---------- recall ----------
// Old passages and ideas come back so they stick. Spaced repetition in the browser: each card sits in a box, and
// remembering it moves it to a box that comes round less often (1, 3, 7, 16, 35, 90, 180 days). Forgetting sends it
// back to tomorrow. Progress is kept in this browser only (localStorage); nothing is sent anywhere.

function recallItems() {
  return [
    ...passages.map(p => ({ id: `p:${p.id}`, kind: 'Passage', prompt: `A passage you kept from <em>${esc(p.src.title)}</em>. What did it say, and why did it stop you?`, answer: `<blockquote>${inline(p.quote)}</blockquote>${p.why ? `<p class="small">${inline(p.why)}</p>` : ''}`, href: passageHref(p) })),
    ...changes.map(c => ({ id: `c:${c.src.kind}:${c.src.slug}`, kind: 'Changed', prompt: `What did <em>${esc(c.src.title)}</em> change in how you act? Are you still doing it?`, answer: `<p class="wall-line">${inline(c.line)}</p>`, href: c.src.href })),
    ...map.edges.flatMap(e => e.notes.map((t, i) => { const a = nodeById.get(e.source), b = nodeById.get(e.target);
      return { id: `e:${e.source}|${e.target}|${i}`, kind: 'Connection', prompt: `How does <em>${esc(a.title)}</em> connect to <em>${esc(b.title)}</em>?`, answer: `<p>${inline(t)}</p>`, href: hrefOf(a) || hrefOf(b) || `${BASE}/map/` }; })),
    ...map.nodes.filter(n => n.kind === 'essay' && n.summary).map(n => ({ id: `s:${n.slug}`, kind: 'Essay', prompt: `Your essay <em>${esc(n.title)}</em>: what was its argument?`, answer: `<p>${inline(n.summary)}</p>`, href: hrefOf(n) })),
  ];
}

function recallPage() {
  const items = recallItems();
  const intro = `<div class="intro col-wide"><p class="eyebrow">Library</p><h1>Recall</h1>
  <p class="lede">Reading fades unless it comes back. Each day a few passages, changes and connections from my notes return. Try to recall each before revealing it; the ones I remember come back less often.</p></div>`;
  if (!items.length) return `${intro}<p class="small empty-line">Nothing to recall yet. Passages, <span class="mono">changed:</span> lines and Connections in published notes come here.</p>`;
  return `${intro}
${recallWidget(items, { storeKey: 'library-recall', perDay: 5 })}`;
}

// One spaced-repetition deck: a card at a time, Show, then Remembered or Forgot. Used by Recall and the word bank,
// each with its own progress in localStorage.
function recallWidget(items, { storeKey, perDay, linkText = 'Open the note →' }) {
  return `<p class="small tl-sum" id="rc-status">&nbsp;</p>
<div class="recall-card" id="rc" hidden>
  <p class="eyebrow" id="rc-kind"></p>
  <p class="rc-prompt" id="rc-prompt"></p>
  <div class="rc-answer" id="rc-answer" hidden></div>
  <div class="rc-buttons">
    <button class="btn" id="rc-show">Show</button>
    <button class="btn ghost" id="rc-forgot" hidden>Forgot</button>
    <button class="btn" id="rc-knew" hidden>Remembered</button>
  </div>
  <p class="small rc-link"><a id="rc-href" href="#">${linkText}</a></p>
</div>
<div id="rc-done" hidden><p class="big-quote" style="font-size:26px">All caught up for today.</p><p class="small" id="rc-next"></p><p style="margin-top:18px"><button class="btn ghost" id="rc-more">One more anyway</button></p></div>
<p class="small" style="margin-top:48px">Kept in this browser only. <button class="linkish" id="rc-reset">Start over</button></p>
<script>
(() => {
  const ITEMS = ${JSON.stringify(items).replace(/</g, '\\u003c')};
  const GAPS = [1, 3, 7, 16, 35, 90, 180], PER_DAY = ${perDay}, KEY = '${storeKey}';
  const today = () => Math.floor((Date.now() - new Date().getTimezoneOffset() * 60000) / 864e5);
  let st; try { st = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { st = {}; }
  st.cards = st.cards || {}; if (st.day !== today()) { st.day = today(); st.seen = 0; }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) {} };
  const $ = id => document.getElementById(id);
  // Due: anything never seen, or whose day has come. Shuffled by the day so the order changes.
  const due = () => ITEMS.filter(i => !st.cards[i.id] || st.cards[i.id].due <= today()).sort((a, b) => ((a.id.length * 31 + st.day) % 7) - ((b.id.length * 31 + st.day) % 7));
  let cur = null, extra = false;
  function show() {
    const d = due(), left = Math.max(PER_DAY - st.seen, 0);
    $('rc-status').textContent = d.length + ' due · ' + ITEMS.length + ' in rotation · ' + st.seen + ' done today';
    cur = (left > 0 || extra) ? (d[0] || (extra ? ITEMS[Math.floor(Math.random() * ITEMS.length)] : null)) : null;
    $('rc').hidden = !cur; $('rc-done').hidden = !!cur;
    if (!cur) { const next = Math.min(...ITEMS.map(i => st.cards[i.id]?.due ?? today()).filter(x => x > today())); $('rc-next').textContent = isFinite(next) ? 'Next one comes back in ' + (next - today()) + ' day' + (next - today() === 1 ? '' : 's') + '.' : ''; return; }
    $('rc-kind').textContent = cur.kind; $('rc-prompt').innerHTML = cur.prompt; $('rc-answer').innerHTML = cur.answer; $('rc-href').href = cur.href;
    $('rc-answer').hidden = true; $('rc-show').hidden = false; $('rc-forgot').hidden = $('rc-knew').hidden = true;
  }
  $('rc-show').onclick = () => { $('rc-answer').hidden = false; $('rc-show').hidden = true; $('rc-forgot').hidden = $('rc-knew').hidden = false; $('rc-knew').focus(); };
  const grade = ok => { const c = st.cards[cur.id] || { box: 0 }; c.box = ok ? Math.min(c.box + 1, GAPS.length - 1) : 0; c.due = today() + GAPS[ok ? c.box : 0]; st.cards[cur.id] = c; st.seen++; extra = false; save(); show(); };
  $('rc-knew').onclick = () => grade(true); $('rc-forgot').onclick = () => grade(false);
  $('rc-more').onclick = () => { extra = true; show(); };
  $('rc-reset').onclick = () => { st = { cards: {}, day: today(), seen: 0 }; save(); show(); };
  show();
})();
</script>`;
}

// ---------- films and music ----------

function workPage(w) {
  const facts = [
    ['Status', { now: w.kind === 'film' ? 'Watching now' : 'Listening now', done: w.kind === 'film' ? 'Watched' : 'Heard', want: 'Want to ' + (w.kind === 'film' ? 'watch' : 'hear') }[w.status]],
    ['Year', w.year],
    ['Country', w.country],
    ['Started', date(w.started)],
    ['Finished', date(w.finished)],
  ].filter(([, v]) => v);
  return `
<a class="back" href="${BASE}/#films">← Library</a>
<article class="book">
  <div class="book-head">
    ${cover(w, 'big')}
    <div>
      <p class="eyebrow">${w.kind === 'film' ? 'Film' : 'Music'}</p>
      <h1>${esc(w.title)}</h1>
      ${w.by ? `<p class="subtitle">${esc(w.by)}</p>` : ''}
      <dl class="facts">${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${inline(String(v))}</dd></div>`).join('')}</dl>
    </div>
  </div>
  ${w.changed ? `<div class="changed"><p class="eyebrow">What it changed</p><p>${inline(w.changed)}</p></div>` : ''}
  ${w.passages?.length ? `<h2>Best moments</h2>${passages.filter(p => p.src.slug === w.slug && p.src.kind === w.kind).map(p => `<a class="quote-link" href="${passageHref(p)}"><blockquote>${inline(p.quote)}</blockquote></a>${p.why ? `<p class="small why-line">${inline(p.why)}</p>` : ''}`).join('')}` : ''}
  ${connected(`${w.kind}:${w.slug}`)}
</article>`;
}

function freeLinks(b) {
  if (!b.free?.length) return '';
  return `<ul class="free">${b.free.map(l => `<li><a href="${esc(l.url)}" rel="noopener">${esc(l.name)}</a></li>`).join('')}</ul>`;
}

function homePage() {
  const now = books.filter(b => b.status === 'reading').sort((a, b) => (b.started || '').localeCompare(a.started || ''));
  const done = books.filter(b => b.status === 'done').sort((a, b) => (b.finished || '').localeCompare(a.finished || ''));
  const canonCount = canon.reduce((n, g) => n + g.books.length, 0);
  return `
<div class="intro col-wide">
  <p class="eyebrow">Library</p>
  <h1>What I'm reading</h1>
  <p class="lede">Books I'm reading, have read and will read next. A book has done its job when I act differently, not when I've finished it.</p>
</div>

<nav class="library-shortcuts" aria-label="Browse the library">
  <span class="eyebrow">Browse</span>
  ${[['now', 'Reading now', now.length], ['next', 'Up next', upnext.length], ['read', 'Finished', done.length],
    ['films', 'Films & music', works.length], ['essays', 'Essays', writing.length], ['free', 'Free reading', SOURCES.length], ['canon', 'Canon', canonCount]]
    .filter(([, , count]) => count).map(([id, label, count]) => `<a href="#${id}">${label}<span>${count}</span></a>`).join('')}
  <span class="library-divider" aria-hidden="true">·</span>
  <a href="${BASE}/map/">Map</a><a href="${BASE}/timeline/">Timeline</a><a href="${BASE}/gaps/">Explore topics</a>
  ${passages.length ? `<a href="${BASE}/passages/">Passages</a>` : ''}
  ${words.length ? `<a href="${BASE}/words/">Word bank</a>` : ''}
</nav>

${now[0] ? `<a class="continue-card" href="${BASE}/book/${now[0].slug}/">
  <span class="eyebrow">Pick up where you left off</span>
  <strong>${esc(now[0].title)}</strong>
  <span class="by">${esc(now[0].author || '')}${now[0].started ? ` · Since ${date(now[0].started)}` : ''}</span>
  <span class="continue-action">Open book <span aria-hidden="true">→</span></span>
</a>` : ''}

${reviewYears.includes(NOW.getFullYear()) && NOW.getMonth() === 11 ? `<p class="review-banner"><a href="${BASE}/year/${NOW.getFullYear()}/">${NOW.getFullYear()} in review →</a></p>` : ''}
${dailyCard()}
<p class="small daily-more">${[passages.length && `<a href="${BASE}/passages/">All passages</a>`, recallItems().length && `<a href="${BASE}/recall/">Recall today's ideas</a>`, changes.length && `<a href="${BASE}/changed/">What changed me</a>`].filter(Boolean).join(' · ')}${reviewYears.length ? ` · Years: ${reviewYears.map(y => `<a href="${BASE}/year/${y}/">${y}</a>`).join(', ')}` : ''}</p>

<section id="now">
  <div class="sec-head"><h2>Reading now</h2><span class="small">${plural(now.length, 'book')}</span></div>
  ${now.length ? `<ul class="shelf">${now.map(b => card(b, { note: b.started ? `Since ${date(b.started)}` : '' })).join('')}</ul>` : '<p class="small empty-line">Nothing on the go.</p>'}
</section>

${upnext.length ? `<section id="next">
  <div class="sec-head"><h2>Up next</h2><span class="small">in order</span></div>
  <ol class="queue">${upnext.map((b, i) => `<li><span class="num">${i + 1}</span>${cover(b, 'small')}<div><h3>${esc(b.title)}</h3><p class="by">${esc(b.author)}</p>${b.why ? `<p class="why">${inline(b.why.charAt(0).toUpperCase() + b.why.slice(1))}</p>` : ''}${b.free?.length ? `<div class="free-row"><span class="faint">Read free:</span>${freeLinks(b)}</div>` : ''}</div></li>`).join('')}</ol>
</section>` : ''}

<section id="read">
  <div class="sec-head"><h2>Finished</h2><span class="small">${plural(done.length, 'book')}</span></div>
  ${done.length ? `<ul class="shelf">${done.map(b => card(b, { note: b.finished ? date(b.finished) : '' })).join('')}</ul>` : '<p class="small empty-line">None yet.</p>'}
</section>

${works.length ? `<section id="films">
  <div class="sec-head"><h2>Films and music</h2><span class="small">${works.filter(w => w.status === 'done').length} seen or heard</span></div>
  <ul class="shelf">${[...works].sort((a, b) => ({ now: 0, done: 1, want: 2 }[a.status] - { now: 0, done: 1, want: 2 }[b.status]) || (b.finished || '').localeCompare(a.finished || '')).map(w => card(w, { href: workHref(w),
    note: w.status === 'now' ? (w.kind === 'film' ? 'Watching now' : 'Listening now') : [w.kind === 'film' ? 'Film' : 'Music', w.year].filter(Boolean).join(' · ') })).join('')}</ul>
</section>` : ''}

${writing.length ? `<section id="essays">
  <div class="sec-head"><h2>Essays</h2><span class="small">${plural(writing.length, 'essay')}</span></div>
  <ul class="links">${writing.map(e => {
    const on = linksOf(e.id).filter(l => isWork(l.other)).map(l => `<em>${esc(l.other.title)}</em>`);
    return `<li><a href="${hrefOf(e)}"><strong>${esc(e.title)}</strong></a>${e.date ? ` <span class="meta">${date(e.date)}</span>` : ''}${e.summary ? `<p class="small">${inline(e.summary)}</p>` : ''}${on.length ? `<p class="small faint">On ${on.join(', ')}</p>` : ''}</li>`;
  }).join('')}</ul>
</section>` : ''}

<section id="free">
  <div class="sec-head"><h2>Where to read free</h2><span class="small">legal sources only</span></div>
  <ul class="sources-list">${SOURCES.map(([t, u, d]) => `<li><a href="${u}" rel="noopener">${t}</a><span>${esc(d)}</span></li>`).join('')}</ul>
</section>

${canon.length ? `<section id="canon">
  <div class="sec-head"><h2>The rest of the canon</h2><button class="reveal btn ghost" aria-pressed="false" id="reveal">Reveal</button></div>
  <p class="sec-intro">The ${canonCount} books I pick from, one at a time. Blurred until it's their turn.</p>
  <div class="canon blurred" id="canon-list">${canon.map(g => `<div class="group"><h3>${esc(g.name)}</h3><ul>${g.books.map(b => `<li${b.star ? ' class="star"' : ''}>${b.author ? `<span class="by">${esc(b.author)}</span> ` : ''}<em>${esc(b.title)}</em>${b.extra ? ` <span class="faint">${inline(b.extra)}</span>` : ''}</li>`).join('')}</ul></div>`).join('')}</div>
</section>` : ''}`;
}

function bookPage(b) {
  const facts = [
    ['Status', { reading: 'Reading now', done: 'Finished', want: 'Want to read' }[b.status]],
    ['Started', date(b.started)],
    ['Finished', date(b.finished)],
    ['Translation', b.translation],
    ['Shelf', b.genre],
  ].filter(([, v]) => v);
  return `
<a class="back" href="${BASE}/">← Library</a>
<article class="book">
  <div class="book-head">
    ${cover(b, 'big')}
    <div>
      <h1>${esc(b.title)}</h1>
      ${b.author ? `<p class="subtitle">${esc(b.author)}</p>` : ''}
      <dl class="facts">${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${inline(v)}</dd></div>`).join('')}</dl>
    </div>
  </div>
  ${b.changed ? `<div class="changed"><p class="eyebrow">What it changed</p><p>${inline(b.changed)}</p></div>` : ''}
  ${b.passages?.length ? `<h2>Best passages</h2>${passages.filter(p => p.src.kind === 'book' && p.src.slug === b.slug).map(p => `<a class="quote-link" href="${passageHref(p)}"><blockquote>${inline(p.quote)}</blockquote></a>${p.why ? `<p class="small why-line">${inline(p.why)}</p>` : ''}`).join('')}` : ''}
  ${wordsFrom(b).length ? `<h2>Words met here</h2><ul class="words compact">${wordsFrom(b).map(w => wordItem(w, { book: false })).join('')}</ul>` : ''}
  ${connected(`book:${b.slug}`)}
  <h2>Read it free</h2>${b.free?.length ? freeLinks(b) : ''}<p class="small">More in <a href="${BASE}/#free">where to read free</a>.</p>
</article>`;
}

// ---------- the map ----------
// Nodes are books and published idea notes; faint dashed nodes are unread books a read book points to.
// Lines come only from links I wrote (see export.mjs). The layout is worked out here, at build time,
// so the page is a plain SVG: no script, nothing to load.

const nodeById = new Map(map.nodes.map(n => [n.id, n]));
const hrefOf = n => ['book', 'idea', 'essay', 'film', 'music'].includes(n.kind) ? `${BASE}/${n.kind}/${n.slug}/` : null;
const isWork = n => ['book', 'film', 'music', 'unread'].includes(n.kind);
const writing = map.nodes.filter(n => n.kind === 'essay').sort((a, b) => (b.date || '').localeCompare(a.date || ''));

function linksOf(id) {
  return map.edges.filter(e => e.source === id || e.target === id).map(e => ({ other: nodeById.get(e.source === id ? e.target : e.source), notes: e.notes }));
}

// On a page: my essays and notes on this book first, then the books it links to.
function connected(id) {
  const links = linksOf(id);
  const mine = links.filter(l => l.other.kind === 'essay' || l.other.kind === 'idea')
    .sort((a, b) => (a.other.kind === 'essay' ? 0 : 1) - (b.other.kind === 'essay' ? 0 : 1));
  const books = links.filter(l => isWork(l.other));
  const item = ({ other, notes }) => {
    const isBook = isWork(other);
    const name = isBook ? `<em>${esc(other.title)}</em>` : esc(other.title);
    const label = hrefOf(other) ? `<a href="${hrefOf(other)}">${name}</a>` : `${name}<span class="faint"> · not ${other.form === 'film' ? 'seen' : other.form === 'music' ? 'heard' : 'read'} yet</span>`;
    const form = other.form || other.kind;
    const kind = other.kind === 'essay' ? '<span class="tag">Essay</span>' : other.kind === 'idea' ? '<span class="tag">Note</span>' : form === 'film' ? '<span class="tag">Film</span>' : form === 'music' ? '<span class="tag">Music</span>' : '';
    const sub = isBook ? notes : [other.summary || (other.body || [])[0] || ''].filter(Boolean);
    return `<li>${kind}${label}${other.author ? ` <span class="by">${esc(other.author)}</span>` : ''}${sub.map(t => `<p class="small">${inline(t)}</p>`).join('')}</li>`;
  };
  return (mine.length ? `<h2>My notes and essays</h2><ul class="links">${mine.map(item).join('')}</ul>` : '')
    + (books.length ? `<h2>Connected to</h2><ul class="links">${books.map(item).join('')}</ul>` : '');
}

// A small force layout: nodes repel, lines pull, a weak pull to the centre. Seeded, so it's stable between builds.
function layoutGraph(nodes, edges, W, H) {
  let seed = 42;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const P = new Map(nodes.map((n, i) => [n.id, { x: W / 2 + Math.cos(i * 2.4) * 160 * Math.sqrt(i + 1) / 2 + rand(), y: H / 2 + Math.sin(i * 2.4) * 160 * Math.sqrt(i + 1) / 2 + rand() }]));
  const ids = nodes.map(n => n.id);
  for (let it = 0; it < 600; it++) {
    const cool = 1 - it / 600;
    const F = new Map(ids.map(id => [id, { x: 0, y: 0 }]));
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
      const a = P.get(ids[i]), b = P.get(ids[j]);
      let dx = a.x - b.x, dy = a.y - b.y; const d2 = Math.max(dx * dx + dy * dy, 100), d = Math.sqrt(d2);
      const f = 60000 / d2; dx /= d; dy /= d;
      F.get(ids[i]).x += dx * f; F.get(ids[i]).y += dy * f; F.get(ids[j]).x -= dx * f; F.get(ids[j]).y -= dy * f;
    }
    for (const e of edges) {
      const a = P.get(e.source), b = P.get(e.target);
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.max(Math.hypot(dx, dy), 1), f = (d - 170) * 0.05;
      F.get(e.source).x += dx / d * f; F.get(e.source).y += dy / d * f; F.get(e.target).x -= dx / d * f; F.get(e.target).y -= dy / d * f;
    }
    for (const id of ids) {
      const p = P.get(id), f = F.get(id);
      f.x += (W / 2 - p.x) * 0.012; f.y += (H / 2 - p.y) * 0.012;
      const m = Math.hypot(f.x, f.y), step = Math.min(m, 30 * cool + 1);
      if (m > 0) { p.x += f.x / m * step; p.y += f.y / m * step; }
    }
  }
  return P;
}

function wrapLabel(t, max = 18) {
  const words = t.split(' '), lines = [''];
  for (const w of words) { if ((lines.at(-1) + ' ' + w).trim().length > max && lines.at(-1)) lines.push(w); else lines[lines.length - 1] = (lines.at(-1) + ' ' + w).trim(); }
  return lines;
}

function mapPage() {
  const intro = `<div class="intro col-wide"><p class="eyebrow">Library</p><h1>The map</h1>
  <p class="lede">How the books, films and music I've taken in talk to each other. Every line is a link I wrote in my notes; hover one to read it. Circles are books, triangles films, rings music. Squares are my essays, diamonds my notes. Faint dashed ones I haven't got to yet.</p></div>`;
  if (!map.nodes.length) return intro + '<p class="small">No links yet.</p>';
  const W = 1000, H = 640;
  const P = layoutGraph(map.nodes, map.edges, W, H);
  // Fit to the box with a margin for labels.
  const xs = [...P.values()].map(p => p.x), ys = [...P.values()].map(p => p.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const sx = (W - 200) / Math.max(x1 - x0, 1), sy = (H - 140) / Math.max(y1 - y0, 1), k = Math.min(sx, sy, 1.6);
  const at = id => { const p = P.get(id); return { x: 100 + (p.x - x0) * k + ((W - 200) - (x1 - x0) * k) / 2, y: 60 + (p.y - y0) * k + ((H - 140) - (y1 - y0) * k) / 2 }; };
  const degree = id => map.edges.filter(e => e.source === id || e.target === id).length;
  const lines = map.edges.map(e => {
    const a = at(e.source), b = at(e.target);
    const tip = [`${nodeById.get(e.source).title} — ${nodeById.get(e.target).title}`, ...e.notes.map(t => t.replace(/\*+/g, ''))].join('\n');
    const faint = nodeById.get(e.source).kind === 'unread' || nodeById.get(e.target).kind === 'unread';
    return `<g class="edge${faint ? ' faint' : ''}${e.notes.length ? ' noted' : ''}" data-a="${esc(e.source)}" data-b="${esc(e.target)}"><title>${esc(tip)}</title><line x1="${a.x.toFixed(1)}" y1="${a.y.toFixed(1)}" x2="${b.x.toFixed(1)}" y2="${b.y.toFixed(1)}"/><line class="hit" x1="${a.x.toFixed(1)}" y1="${a.y.toFixed(1)}" x2="${b.x.toFixed(1)}" y2="${b.y.toFixed(1)}"/></g>`;
  }).join('');
  const dots = map.nodes.map(n => {
    const { x, y } = at(n.id), r = (n.kind === 'idea' ? 6 : n.kind === 'essay' ? 7 : 8 + Math.min(degree(n.id), 6) * 1.5) * ((n.form || n.kind) === 'film' ? 1.2 : 1);
    const label = wrapLabel(n.title).map((l, i) => `<tspan x="${x.toFixed(1)}" dy="${i ? '1.15em' : 0}">${esc(l)}</tspan>`).join('');
    const form = n.form || n.kind;
    const shape = form === 'film'
      ? `<path d="M${(x - r * .8).toFixed(1)} ${(y - r).toFixed(1)} L${(x + r * 1.05).toFixed(1)} ${y.toFixed(1)} L${(x - r * .8).toFixed(1)} ${(y + r).toFixed(1)} Z"/>`
      : form === 'music'
      ? `<circle class="ring" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r}"/><circle class="hole" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(r * .32).toFixed(1)}"/>`
      : n.kind === 'essay'
      ? `<rect x="${(x - r).toFixed(1)}" y="${(y - r).toFixed(1)}" width="${2 * r}" height="${2 * r}"/>`
      : n.kind === 'idea'
      ? `<rect x="${(x - r).toFixed(1)}" y="${(y - r).toFixed(1)}" width="${2 * r}" height="${2 * r}" transform="rotate(45 ${x.toFixed(1)} ${y.toFixed(1)})"/>`
      : `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r}"/>`;
    const g = `<g class="node ${n.kind} ${n.form || ''} ${n.status || ''}" data-id="${esc(n.id)}"><title>${esc(n.title)}${n.author ? ` — ${esc(n.author)}` : ''}${n.kind === 'unread' ? ` (not ${n.form === 'film' ? 'seen' : n.form === 'music' ? 'heard' : 'read'} yet)` : ''}</title>${shape}<text x="${x.toFixed(1)}" y="${(y + r + 16).toFixed(1)}">${label}</text></g>`;
    return hrefOf(n) ? `<a href="${hrefOf(n)}">${g}</a>` : g;
  }).join('');
  const legend = `<ul class="legend"><li><svg width="16" height="16"><circle cx="8" cy="8" r="6" class="lg done"/></svg>Read</li><li><svg width="16" height="16"><circle cx="8" cy="8" r="6" class="lg reading"/></svg>Reading now</li><li><svg width="16" height="16"><rect x="4" y="4" width="8" height="8" transform="rotate(45 8 8)" class="lg idea"/></svg>Note</li><li><svg width="16" height="16"><rect x="3" y="3" width="10" height="10" class="lg essay"/></svg>Essay</li><li><svg width="16" height="16"><path d="M4 2 L14 8 L4 14 Z" class="lg"/></svg>Film</li><li><svg width="16" height="16"><circle cx="8" cy="8" r="5.5" class="lg ring"/><circle cx="8" cy="8" r="1.8" class="lg"/></svg>Music</li><li><svg width="16" height="16"><circle cx="8" cy="8" r="6" class="lg unread"/></svg>Not read or seen yet</li></ul>`;
  const lonely = map.nodes.filter(n => ['book', 'film', 'music'].includes(n.kind) && !degree(n.id));
  return `${intro}
<div class="map" id="map"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="A map of my books and how they link">${lines}${dots}</svg></div>
${legend}
<script>
// Like Obsidian's graph: hover a node to light up what it links to and fade the rest.
const svg = document.querySelector('#map svg');
svg.querySelectorAll('.node').forEach(n => {
  n.addEventListener('mouseenter', () => {
    const id = n.dataset.id, near = new Set([id]);
    svg.querySelectorAll('.edge').forEach(e => { const on = e.dataset.a === id || e.dataset.b === id; e.classList.toggle('lit', on); if (on) { near.add(e.dataset.a); near.add(e.dataset.b); } });
    svg.querySelectorAll('.node').forEach(m => m.classList.toggle('lit', near.has(m.dataset.id)));
    svg.classList.add('focus');
  });
  n.addEventListener('mouseleave', () => svg.classList.remove('focus'));
});
</script>
${lonely.length ? `<p class="small">Not linked to anything yet: ${lonely.map(n => `<a href="${hrefOf(n)}"><em>${esc(n.title)}</em></a>`).join(', ')}. A line appears when a note names another under <span class="mono">Connections</span>, or an essay links them.</p>` : ''}`;
}

function ideaPage(n) {
  return `
<a class="back" href="${BASE}/${n.kind === 'essay' ? '#essays' : 'map/'}">← ${n.kind === 'essay' ? 'Library' : 'The map'}</a>
<article class="book idea-page">
  <p class="eyebrow">${n.kind === 'essay' ? 'Essay' : 'Note'}${n.date ? ` · ${date(n.date)}` : ''}</p>
  <h1>${esc(n.title)}</h1>
  ${n.summary ? `<p class="subtitle">${inline(n.summary)}</p>` : ''}
  <div class="prose">${(n.body || []).map(l => /^[-*] /.test(l) ? `<p class="bullet">${inline(l.replace(/^[-*] /, ''))}</p>` : /^#+ /.test(l) ? `<h3>${inline(l.replace(/^#+ /, ''))}</h3>` : /^> /.test(l) ? `<blockquote>${inline(l.replace(/^> /, ''))}</blockquote>` : `<p>${inline(l)}</p>`).join('')}</div>
  ${connected(n.id)}
</article>`;
}


// ---------- word bank ----------
// Words I didn't know when I met them, with the sentence they came in. Ten come back a day on the words page, in
// their own deck, until they stick.
const bookOf = title => title ? books.find(b => key(b.title) === key(title)) : null;
const wordsFrom = b => words.filter(w => bookOf(w.book) === b);
const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// The sentence with the word marked, whatever ending it has there ("sonorously", "lugubrious,").
const markWord = (sentence, word) => esc(sentence).replace(new RegExp(`\\b(${reEsc(esc(word).slice(0, Math.max(4, word.length - 2)))}[\\w'’-]*)`, 'i'), '<mark>$1</mark>');
const wordId = w => `w:${slugOf(w.word)}:${slugOf(w.book || '')}`;

function wordItem(w, { book = true } = {}) {
  const b = bookOf(w.book);
  const from = book && w.book ? (b ? `<a href="${BASE}/book/${b.slug}/"><em>${esc(w.book)}</em></a>` : `<em>${esc(w.book)}</em>`) : '';
  return `<li class="word" data-text="${esc([w.word, w.definition, w.sentence, w.book].join(' ').toLowerCase())}">
    <p><strong class="w">${esc(w.word)}</strong>${w.definition ? ` <span class="def">${esc(w.definition)}</span>` : ''}</p>
    ${w.sentence ? `<p class="small ctx">“${markWord(w.sentence, w.word)}”</p>` : ''}
    <p class="meta">${from}${w.page ? `<span>p. ${esc(w.page)}</span>` : ''}${w.added ? `<span>${date(w.added)}</span>` : ''}</p>
  </li>`;
}

function wordCards() {
  return words.map(w => {
    const b = bookOf(w.book);
    return { id: wordId(w), kind: w.book ? `Word · ${esc(w.book)}` : 'Word',
      prompt: `<span class="rc-word">${esc(w.word)}</span>${w.sentence ? `<span class="small rc-ctx">“${markWord(w.sentence, w.word)}”</span>` : ''}What does it mean?`,
      answer: `<p>${esc(w.definition || 'No definition saved: look it up and add one.')}</p>`,
      href: b ? `${BASE}/book/${b.slug}/` : `${BASE}/words/` };
  });
}

function wordsPage() {
  return `<div class="intro col-wide"><p class="eyebrow">Library</p><h1>Word bank</h1>
  <p class="lede">Words I didn't know when I met them in a book, each with the sentence it came in. Ten come back each day; the ones I know come back less often, the ones I miss come back tomorrow.</p></div>
<section><div class="sec-head"><h2>Today's words</h2><span class="small"><a href="${BASE}/add/">Add a word →</a></span></div>
${recallWidget(wordCards(), { storeKey: 'library-words', perDay: 10, linkText: 'Open the book →' })}</section>
<section><div class="sec-head"><h2>All words</h2><span class="small">${plural(words.length, 'word')}</span></div>
<div class="search-row"><input type="search" id="q" placeholder="Search words, meanings, sentences…" aria-label="Search words"></div>
<ul class="words" id="words">${words.map(w => wordItem(w)).join('')}</ul>
<p class="small empty-line" id="none" hidden>Nothing matches.</p></section>
<script>
const q = document.getElementById('q'), items = [...document.querySelectorAll('#words .word')];
q.oninput = () => { const t = q.value.trim().toLowerCase(); let n = 0; items.forEach(li => { li.hidden = !!t && !li.dataset.text.includes(t); n += !li.hidden; }); document.getElementById('none').hidden = n > 0; };
</script>`;
}

// ---------- capture (/add/) ----------
// The phone page for adding a word or a quote while reading: say it (or type it), check what it heard, save.
// Saving commits one small note to capture/ through the GitHub API, with a token kept only on that phone, so the
// site shows it in about a minute and the next publish files it into the vault. Not in the menu; I bookmark it.
const CAPTURE_LIB = fs.readFileSync('lib/capture.mjs', 'utf8').replace(/^export /gm, '');

function addPage() {
  const order = { reading: 0, done: 1, want: 2 };
  const list = [...books].sort((a, b) => order[a.status] - order[b.status] || (b.started || '').localeCompare(a.started || ''))
    .map(b => ({ title: b.title, author: b.author, status: b.status }));
  return `<div class="intro col-wide"><p class="eyebrow">Library</p><h1>Capture</h1>
  <p class="lede">Say it, check it, save it. A word goes to the <a href="${BASE}/words/">word bank</a>, a quote to the <a href="${BASE}/passages/">commonplace book</a>.</p></div>

<section id="setup" class="cap-card" hidden>
  <h2>Set up this phone (once)</h2>
  <ol class="small cap-steps">
    <li>Open <a href="https://github.com/settings/personal-access-tokens/new" rel="noopener">a new fine-grained token</a> on GitHub.</li>
    <li>Repository access: <strong>Only select repositories</strong> → <span class="mono">library</span>. Permissions: <strong>Contents → Read and write</strong>. Nothing else.</li>
    <li>Generate it, copy it, paste it here.</li>
  </ol>
  <input id="tok" type="password" autocomplete="off" placeholder="github_pat_…" aria-label="GitHub token">
  <p><button class="btn" id="tok-save" type="button">Save token</button> <span class="small" id="tok-msg"></span></p>
  <p class="small">The token stays in this phone's browser and can only write to this one repository.</p>
</section>

<form id="cap" class="cap" data-type="word" autocomplete="off">
  <div class="cap-say">
    <textarea id="say" rows="3" placeholder="Say “word sonorous page 42” or “quote … page 12, my comment …”" aria-label="Say or type the capture"></textarea>
    <button type="button" class="cap-mic" id="mic" aria-label="Dictate" hidden><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><rect x="9" y="3" width="6" height="12" rx="3" fill="currentColor"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round"/></svg></button>
  </div>
  <p class="small cap-hint" id="hint">Tap the keyboard's mic to dictate. I fill in the fields below; fix anything before saving.</p>

  <div class="cap-row">
    <div class="cap-seg" role="radiogroup" aria-label="Kind">
      <button type="button" data-t="word" role="radio">Word</button><button type="button" data-t="quote" role="radio">Quote</button>
    </div>
    <input id="page" inputmode="numeric" pattern="[0-9]*" placeholder="Page" aria-label="Page" class="cap-page">
  </div>
  <select id="book" aria-label="Book">${list.map(b => `<option>${esc(b.title)}</option>`).join('')}<option value="">Another book…</option></select>
  <input id="book-other" placeholder="Book title, as in its Obsidian note" aria-label="Other book" hidden>

  <div class="for-word">
    <input id="word" placeholder="Word" aria-label="Word" autocapitalize="none" spellcheck="false">
    <div id="senses" class="cap-senses"></div>
    <textarea id="def" rows="2" placeholder="Meaning (filled in for you)" aria-label="Meaning"></textarea>
    <textarea id="sentence" rows="2" placeholder="The sentence it came in (optional)" aria-label="Sentence"></textarea>
  </div>
  <div class="for-quote">
    <textarea id="quote" rows="4" placeholder="The quote. Long-press here and choose Scan Text to copy it straight off the page." aria-label="Quote"></textarea>
    <textarea id="comment" rows="2" placeholder="Why it stopped you (optional)" aria-label="Comment"></textarea>
    <label class="small cap-fav"><input type="checkbox" id="fav"> ★ Favourite</label>
  </div>

  <p><button class="btn" id="save" type="submit">Save</button> <span class="small" id="msg" role="status"></span></p>
</form>

<section class="cap-recent" id="recent-sec" hidden><h2>Saved from this phone</h2><ul class="small" id="recent"></ul></section>
<p class="small" style="margin-top:40px"><button class="linkish" id="tok-forget" type="button">Forget this phone's token</button></p>

<script>
${CAPTURE_LIB}
(() => {
  const BOOKS = ${JSON.stringify(list).replace(/</g, '\\u003c')};
  const API = 'https://api.github.com/repos/alirghase/library/contents/', BRANCH = 'main', BASE = ${JSON.stringify(BASE)};
  const $ = id => document.getElementById(id), form = $('cap');
  const ls = { get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} } };
  let token = ls.get('cap-token', '');

  // ---- kind, book, fields ----
  const setType = t => { form.dataset.type = t; document.querySelectorAll('.cap-seg button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.t === t))); ls.set('cap-type', t); };
  document.querySelectorAll('.cap-seg button').forEach(b => b.onclick = () => setType(b.dataset.t));
  setType(ls.get('cap-type', 'word'));
  const lastBook = ls.get('cap-book', null);
  if (lastBook && BOOKS.some(b => b.title === lastBook)) $('book').value = lastBook;
  $('book').onchange = () => { $('book-other').hidden = $('book').value !== ''; if ($('book').value) ls.set('cap-book', $('book').value); };
  const bookTitle = () => ($('book').value || $('book-other').value).trim();

  // ---- say it: parse into the fields ----
  let lastParsed = {};
  function fill() {
    const p = parseCapture($('say').value, BOOKS);
    if (!$('say').value.trim()) return;
    setType(p.type);
    if (p.book) { $('book').value = p.book; $('book-other').hidden = true; }
    const set = (id, v) => { if (v !== undefined && v !== null && $(id).value !== String(v)) $(id).value = v; };
    set('page', p.page || ''); set('word', p.word || ''); set('def', p.definition || (p.word && p.word === lastParsed.word ? $('def').value : ''));
    set('sentence', p.sentence || ''); set('quote', p.quote || ''); set('comment', p.comment || ''); $('fav').checked = !!p.fav;
    if (p.type === 'word' && p.word !== lastParsed.word) lookupSoon();
    lastParsed = p;
  }
  let t1; $('say').oninput = () => { clearTimeout(t1); t1 = setTimeout(fill, 250); };

  // ---- the mic button, where the browser offers speech recognition; otherwise the keyboard's mic ----
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (SR) {
    $('mic').hidden = false; $('hint').textContent = 'Tap the mic and speak, or type. I fill in the fields below; fix anything before saving.';
    let rec = null, base = '';
    $('mic').onclick = () => {
      if (rec) { rec.stop(); return; }
      rec = new SR(); rec.lang = 'en-GB'; rec.interimResults = true; rec.continuous = true;
      base = $('say').value.trim() ? $('say').value.trim() + ' ' : '';
      rec.onresult = e => { $('say').value = base + [...e.results].map(r => r[0].transcript).join(' ').replace(/\\s+/g, ' '); fill(); };
      rec.onend = rec.onerror = () => { rec = null; $('mic').classList.remove('on'); };
      $('mic').classList.add('on'); rec.start();
    };
  }

  // ---- meanings: Free Dictionary API, then Wiktionary; tap one to use it ----
  const POS = { noun: 'n.', verb: 'v.', adjective: 'adj.', adverb: 'adv.', preposition: 'prep.', conjunction: 'conj.', interjection: 'interj.', pronoun: 'pron.' };
  async function senses(w) {
    try { const r = await fetch('https://api.dictionaryapi.dev/api/v2/entries/en/' + encodeURIComponent(w));
      if (r.ok) return (await r.json()).flatMap(e => e.meanings.flatMap(m => m.definitions.map(d => ({ pos: m.partOfSpeech, def: d.definition })))); } catch (e) {}
    try { const r = await fetch('https://en.wiktionary.org/api/rest_v1/page/definition/' + encodeURIComponent(w));
      if (r.ok) return ((await r.json()).en || []).flatMap(m => m.definitions.map(d => ({ pos: m.partOfSpeech.toLowerCase(), def: d.definition.replace(/<[^>]+>/g, '').trim() })).filter(d => d.def)); } catch (e) {}
    return [];
  }
  let t2, asked = '';
  const lookupSoon = () => { clearTimeout(t2); t2 = setTimeout(lookup, 500); };
  async function lookup() {
    const w = $('word').value.trim().toLowerCase();
    if (!w || w === asked || w.split(' ').length > 3) return;
    asked = w; $('senses').innerHTML = '<span class="small">Looking it up…</span>';
    const list = (await senses(w)).slice(0, 5);
    if ($('word').value.trim().toLowerCase() !== w) return;
    const fmt = s => (POS[s.pos] ? '(' + POS[s.pos] + ') ' : s.pos ? '(' + s.pos + ') ' : '') + s.def;
    $('senses').innerHTML = list.length ? '' : '<span class="small">No meaning found. Type one, or save without and add it later.</span>';
    list.forEach((s, i) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = fmt(s);
      b.onclick = () => { $('def').value = fmt(s); [...$('senses').children].forEach(x => x.classList.toggle('on', x === b)); };
      $('senses').append(b); if (i === 0 && !$('def').value.trim()) b.click(); });
  }
  $('word').oninput = lookupSoon;

  // ---- saving: one commit per capture; offline ones wait on the phone ----
  const b64 = s => { const bytes = new TextEncoder().encode(s); let out = ''; for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(out); };
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  async function put(file) {
    for (let n = 1, tries = 0; n < 10 && tries < 15; tries++) {
      const path = n === 1 ? file.path : file.path.replace(/\\.md$/, '-' + n + '.md');
      const r = await fetch(API + path.split('/').map(encodeURIComponent).join('/'), { method: 'PUT',
        headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json' },
        body: JSON.stringify({ message: file.message, content: b64(file.text), branch: BRANCH }) });
      if (r.ok) return path;
      if (r.status === 422) { n++; continue; }           // a note with that name exists: try name-2, name-3…
      if (r.status === 409) { await sleep(800); continue; } // the branch moved under us: try again
      const e = new Error(r.status === 401 ? 'GitHub refused the token. Set it up again below.' : r.status === 403 || r.status === 404 ? 'This token can\\'t write to the library. Check it has Contents: Read and write on it.' : 'GitHub said ' + r.status + '.');
      e.status = r.status; throw e;
    }
    throw new Error('Could not find a free file name.');
  }
  const remember = label => { const r = ls.get('cap-recent', []); r.unshift({ label, when: Date.now() }); ls.set('cap-recent', r.slice(0, 10)); showRecent(); };
  function showRecent() {
    const r = ls.get('cap-recent', []), q = ls.get('cap-queue', []);
    $('recent-sec').hidden = !r.length && !q.length;
    $('recent').innerHTML = [...q.map(f => '<li>Waiting to send: ' + f.label.replace(/</g, '&lt;') + '</li>'), ...r.map(x => '<li>' + x.label.replace(/</g, '&lt;') + ' <span class="faint">· ' + new Date(x.when).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + '</span></li>')].join('');
  }
  async function flush() {
    if (!token) return;
    const q = ls.get('cap-queue', []), left = [];
    for (const f of q) { try { await put(f); remember(f.label); } catch (e) { left.push(f); if (e.status) break; } }
    ls.set('cap-queue', left); showRecent();
  }
  window.addEventListener('online', flush);

  form.onsubmit = async e => {
    e.preventDefault();
    const type = form.dataset.type, book = bookTitle(), info = BOOKS.find(b => b.title === book), page = +$('page').value || null, msg = $('msg');
    let note, label;
    if (type === 'word') {
      const word = $('word').value.trim(); if (!word) { msg.textContent = 'Which word?'; $('word').focus(); return; }
      note = wordNote({ word, definition: $('def').value.trim(), sentence: $('sentence').value.trim(), book, author: info?.author, page });
      label = word + (book ? ' · ' + book : '') + (page ? ', p. ' + page : '');
    } else {
      const quote = $('quote').value.trim(); if (!quote) { msg.textContent = 'What was the quote?'; $('quote').focus(); return; }
      note = quoteNote({ quote, comment: $('comment').value.trim(), fav: $('fav').checked, book, author: info?.author, page });
      label = '“' + (quote.length > 60 ? quote.slice(0, 57) + '…' : quote) + '”' + (book ? ' · ' + book : '') + (page ? ', p. ' + page : '');
    }
    const file = { ...note, label, message: (type === 'word' ? 'Capture word: ' : 'Capture quote: ') + label };
    if (book) ls.set('cap-book', book);
    $('save').disabled = true; msg.textContent = 'Saving…';
    try {
      if (!token) throw Object.assign(new Error('Set up this phone first (above).'), { status: 401 });
      await put(file); remember(label);
      msg.innerHTML = 'Saved. On the <a href="' + BASE + (type === 'word' ? '/words/' : '/passages/') + '">site</a> in about a minute.';
      ['say', 'word', 'def', 'sentence', 'quote', 'comment', 'page'].forEach(id => $(id).value = ''); $('fav').checked = false; $('senses').innerHTML = ''; asked = ''; lastParsed = {};
      flush();
    } catch (err) {
      if (err.status) { msg.textContent = err.message; if (err.status === 401) $('setup').hidden = false; }
      else { const q = ls.get('cap-queue', []); q.push(file); ls.set('cap-queue', q); showRecent(); msg.textContent = 'No connection: kept on this phone, sent when you are back online.';
        ['say', 'word', 'def', 'sentence', 'quote', 'comment', 'page'].forEach(id => $(id).value = ''); }
    } finally { $('save').disabled = false; }
  };

  // ---- token ----
  $('setup').hidden = !!token;
  $('tok-save').onclick = async () => {
    const t = $('tok').value.trim(); if (!t) return;
    $('tok-msg').textContent = 'Checking…';
    try { const r = await fetch('https://api.github.com/repos/alirghase/library', { headers: { Authorization: 'Bearer ' + t } });
      if (!r.ok) { $('tok-msg').textContent = 'GitHub refused that token (' + r.status + ').'; return; } } catch (e) { $('tok-msg').textContent = 'No connection; saved anyway.'; }
    token = t; ls.set('cap-token', t); $('tok').value = ''; $('setup').hidden = true; flush();
  };
  $('tok-forget').onclick = () => { token = ''; ls.set('cap-token', ''); $('setup').hidden = false; };

  // A Siri Shortcut or a link can hand over what was said: /add/?say=word%20sonorous%20page%2042
  const said = new URLSearchParams(location.search).get('say');
  if (said) { $('say').value = said; fill(); }
  showRecent(); flush();
})();
</script>`;
}

// The site's own menu, the same on every page of both. The site's publish script hands over data/nav.json.
const MENU = fs.existsSync('data/nav.json') ? JSON.parse(fs.readFileSync('data/nav.json', 'utf8')).map(m => [m.title, m.url]) : [['Projects', '/projects/'], ['Library', '/library/'], ['About', '/about/']];
// The library's own pages, in a quiet row under the menu. A page with nothing on it yet isn't built or listed.
const NAV = [['Shelf', '/', 1], ['Map', '/map/', 1], ['Timeline', '/timeline/', 1], ['Gaps', '/gaps/', 1], ['Passages', '/passages/', passages.length], ['Changed', '/changed/', changes.length], ['Recall', '/recall/', recallItems().length], ['Words', '/words/', words.length]]
  .filter(([, , n]) => n);

function layout({ title, main, description, here, active = '/', head = '' }) {
  return `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · ${BRAND}</title>
<meta name="description" content="${esc(description)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:type" content="website">
<meta property="og:image" content="${SITE}/avatar.jpg">
<link rel="canonical" href="${SITE}${BASE}${here}">${head}
<link rel="icon" href="${SITE}/avatar.jpg">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,500;0,600;0,700;1,500&family=Lora:ital,wght@0,400;0,500;0,600;1,400&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet">
<script>try{const t=localStorage.getItem('theme');if(t)document.documentElement.dataset.theme=t}catch(e){}</script>
<style>${CSS}</style>
</head>
<body>
<header class="top"><div class="wrap">
  <a class="brand" href="${SITE}/"><img class="avatar tiny" src="${SITE}/avatar.jpg" alt="">${BRAND}</a>
  <nav>${MENU.map(([t, u]) => `<a href="${SITE}${u}"${u === '/library/' ? ' class="active"' : ''}>${t}</a>`).join('')}
    <button class="theme" id="theme" aria-label="Switch between light and dark"><svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M8 1.75a6.25 6.25 0 0 1 0 12.5z" fill="currentColor"/></svg></button></nav>
</div></header>
<main><div class="wrap"><nav class="sub" aria-label="Library">${NAV.map(([t, u]) => `<a href="${BASE}${u}"${active === u ? ' class="active"' : ''}>${t}</a>`).join('')}</nav>
${main}</div></main>
<footer><div class="wrap">
  <span>© ${new Date().getFullYear()} ${BRAND}</span>
  <span><a href="${BASE}/#free">Where to read free</a> · Covers from Open Library · Written in Obsidian.</span>
</div></footer>
<script>
document.getElementById('theme').onclick = () => {
  const r = document.documentElement;
  const dark = r.dataset.theme ? r.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  r.dataset.theme = dark ? 'light' : 'dark';
  try { localStorage.setItem('theme', r.dataset.theme); } catch (e) {}
};
const reveal = document.getElementById('reveal');
if (reveal) reveal.onclick = () => {
  const on = document.getElementById('canon-list').classList.toggle('blurred');
  reveal.setAttribute('aria-pressed', String(!on));
  reveal.textContent = on ? 'Reveal' : 'Blur';
};
</script>
</body>
</html>`;
}

function emit(rel, html) {
  const file = path.join(OUT, rel, 'index.html');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, html);
}

fs.rmSync(OUT, { recursive: true, force: true });
emit('', layout({ title: 'Library', here: '/', main: homePage(), description: "What I'm reading, what I've read and what's next." }));
emit('map', layout({ title: 'The map', here: '/map/', active: '/map/', main: mapPage(), description: 'How the books I have read link to each other.' }));
for (const n of map.nodes.filter(n => n.kind === 'idea' || n.kind === 'essay'))
  emit(`${n.kind}/${n.slug}`, layout({ title: n.title, here: `/${n.kind}/${n.slug}/`, active: n.kind === 'essay' ? '/' : '/map/', main: ideaPage(n), description: n.summary || `${n.kind === 'essay' ? 'An essay' : 'A note'} from my reading: ${n.title}.` }));
emit('timeline', layout({ title: 'Timeline of ideas', here: '/timeline/', active: '/timeline/', main: timelinePage(), description: 'The canon by when it was written, with what I have read marked.' }));
emit('gaps', layout({ title: 'Gap map', here: '/gaps/', active: '/gaps/', main: gapsPage(), description: 'The canon by culture and field, shaded by how much I have read.' }));
if (changes.length) emit('changed', layout({ title: 'What changed me', here: '/changed/', active: '/changed/', main: changedPage(), description: 'One line for each book that changed how I act.' }));
if (recallItems().length) emit('recall', layout({ title: 'Recall', here: '/recall/', active: '/recall/', main: recallPage(), description: 'Passages and ideas from my reading, coming back so they stick.' }));
if (words.length) emit('words', layout({ title: 'Word bank', here: '/words/', active: '/words/', main: wordsPage(), description: 'Words I met in books and did not know, with the sentence they came in.' }));
emit('add', layout({ title: 'Capture', here: '/add/', active: '/words/', main: addPage(), description: 'Add a word or a quote while reading.',
  head: `\n<meta name="robots" content="noindex"><meta name="theme-color" content="#000000"><link rel="apple-touch-icon" href="${SITE}/avatar.jpg"><meta name="apple-mobile-web-app-title" content="Capture">` }));
for (const y of reviewYears) emit(`year/${y}`, layout({ title: `${y} in review`, here: `/year/${y}/`, main: yearPage(y), description: `What I read, watched, wrote and kept in ${y}.` }));
if (passages.length) emit('passages', layout({ title: 'Commonplace book', here: '/passages/', active: '/passages/', main: passagesPage(), description: 'Passages that stopped me, from the books, films and music I take in.' }));
passages.forEach((p, i) => emit(`passage/${p.id}`, layout({ title: `${p.src.title}: a passage`, here: `/passage/${p.id}/`, active: '/passages/', main: passagePage(p, i), description: p.quote.replace(/[*_]/g, '').slice(0, 150) })));
for (const w of works) emit(`${w.kind}/${w.slug}`, layout({ title: w.title, here: `/${w.kind}/${w.slug}/`, main: workPage(w), description: `${w.title}${w.by ? ` by ${w.by}` : ''}, in my library.` }));
const seen = new Set();
for (const b of books) {
  if (seen.has(b.slug)) throw new Error(`Two books share the slug "${b.slug}". Give one a title: property.`);
  seen.add(b.slug);
  emit(`book/${b.slug}`, layout({ title: b.title, here: `/book/${b.slug}/`, main: bookPage(b), description: `${b.title}${b.author ? ` by ${b.author}` : ''}, in my library.` }));
}
fs.writeFileSync(path.join(OUT, '.nojekyll'), '');
console.log(`Built ${books.length} book pages and the library page into ${OUT}/ (base ${BASE || '/'}).`);
