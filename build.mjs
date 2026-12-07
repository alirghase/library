// Builds the library pages from data/*.json (written by export.mjs from the vault) into public/.
// No vault access and no network here: it runs the same on my Mac and in GitHub Actions.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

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
const sources = [...books.map(b => ({ ...b, kind: 'book', by: b.author, href: `${BASE}/book/${b.slug}/` })), ...works.map(w => ({ ...w, href: workHref(w) }))];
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

${dailyCard()}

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

const NAV = [['Library', '/'], ['Map', '/map/'], ['Passages', '/passages/']];

function layout({ title, main, description, here, active = '/' }) {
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
<link rel="canonical" href="${SITE}${BASE}${here}">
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
  <nav>${NAV.map(([t, u]) => `<a href="${BASE}${u}"${active === u ? ' class="active"' : ''}>${t}</a>`).join('')}<a href="${SITE}/">Site</a>
    <button class="theme" id="theme" aria-label="Switch between light and dark"><svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M8 1.75a6.25 6.25 0 0 1 0 12.5z" fill="currentColor"/></svg></button></nav>
</div></header>
<main><div class="wrap">${main}</div></main>
<footer><div class="wrap">
  <span><a href="${BASE}/#free">Where to read free</a></span>
  <span>Written in Obsidian. Covers from Open Library.</span>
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
emit('passages', layout({ title: 'Commonplace book', here: '/passages/', active: '/passages/', main: passagesPage(), description: 'Passages that stopped me, from the books, films and music I take in.' }));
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
