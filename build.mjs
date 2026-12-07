// Builds the library pages from data/*.json (written by export.mjs from the vault) into public/.
// No vault access and no network here: it runs the same on my Mac and in GitHub Actions.
import fs from 'node:fs';
import path from 'node:path';

const OUT = 'public';
const BASE = (process.env.BASE ?? '/library').replace(/\/$/, ''); // served at alirghase.github.io/library
const SITE = 'https://alirghase.github.io';
const BRAND = 'Ali';
const read = f => fs.existsSync(`data/${f}`) ? JSON.parse(fs.readFileSync(`data/${f}`, 'utf8')) : [];
const books = read('books.json');
const upnext = read('upnext.json');
const key = t => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/^(the|a|an) /, '').replace(/[^a-z0-9]+/g, ' ').trim();
const queued = new Set(upnext.map(b => key(b.title)));
// The canon minus what's already in the up-next queue (books with notes were dropped by export.mjs).
const canon = read('canon.json').map(g => ({ ...g, books: g.books.filter(b => !queued.has(key(b.title))) })).filter(g => g.books.length);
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
  .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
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

function card(b, { link = true, note = '' } = {}) {
  const inner = `${cover(b)}<h3>${esc(b.title)}</h3>${b.author ? `<p class="by">${esc(b.author)}</p>` : ''}${note ? `<p class="meta">${note}</p>` : ''}`;
  return `<li class="card">${link ? `<a href="${BASE}/book/${b.slug}/">${inner}</a>` : inner}</li>`;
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
  ${b.passages?.length ? `<h2>Best passages</h2>${b.passages.map(p => `<blockquote>${inline(p)}</blockquote>`).join('')}` : ''}
  <h2>Read it free</h2>${b.free?.length ? freeLinks(b) : ''}<p class="small">More in <a href="${BASE}/#free">where to read free</a>.</p>
</article>`;
}

function layout({ title, main, description, here }) {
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
  <nav><a href="${BASE}/" class="active">Library</a><a href="${SITE}/">Site</a>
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
const seen = new Set();
for (const b of books) {
  if (seen.has(b.slug)) throw new Error(`Two books share the slug "${b.slug}". Give one a title: property.`);
  seen.add(b.slug);
  emit(`book/${b.slug}`, layout({ title: b.title, here: `/book/${b.slug}/`, main: bookPage(b), description: `${b.title}${b.author ? ` by ${b.author}` : ''}, in my library.` }));
}
fs.writeFileSync(path.join(OUT, '.nojekyll'), '');
console.log(`Built ${books.length} book pages and the library page into ${OUT}/ (base ${BASE || '/'}).`);
