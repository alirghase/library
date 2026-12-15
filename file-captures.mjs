// Files what was captured from the phone or by Claude (capture/) into the Reading vault, so the vault stays the
// one place everything lives. publish.sh runs it on the Mac before the export:
//   - a quote becomes a bullet under "## Best passages" in its book's note (the comment indented under it), so it
//     joins the commonplace book like any passage. A book with no note yet: the quote goes to "Captured quotes.md".
//   - a word becomes a note in the vault's Words/ folder, as it is. Met again: the new sentence is added to it.
// Each capture leaves capture/ once it is in the vault (git keeps the history), and the export brings it back to
// the site through data/, with the same text and so the same page address.
//
//   node file-captures.mjs <Reading vault> [--dry-run]
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { readCapture, passageBullet, addPassage, titleKey } from './lib/capture.mjs';

const VAULT = process.argv[2];
const DRY = process.argv.includes('--dry-run');
if (!VAULT || !fs.existsSync(VAULT)) { console.error('Usage: node file-captures.mjs <Reading vault> [--dry-run]'); process.exit(1); }

const list = d => fs.existsSync(d) ? fs.readdirSync(d).filter(f => f.endsWith('.md')).sort().map(f => path.join(d, f)) : [];
const write = (f, s) => { if (!DRY) { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, s); } };
const done = f => { if (!DRY) fs.unlinkSync(f); };
function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    if (e.name.startsWith('.') || e.name === 'Archive') return [];
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : e.name.endsWith('.md') ? [p] : [];
  });
}

// Book notes, found by file name, title: or aliases:, the way the export matches them.
const bookNotes = new Map();
for (const f of walk(VAULT)) {
  const src = fs.readFileSync(f, 'utf8');
  const m = src.match(/^---\n([\s\S]*?)\n---/);
  let fm = {}; try { fm = m ? YAML.parse(m[1]) || {} : {}; } catch { continue; }
  if (fm.type !== 'literature') continue;
  for (const name of [path.basename(f, '.md'), fm.title, ...[].concat(fm.aliases || [])].filter(Boolean)) bookNotes.set(titleKey(String(name)), f);
}

let filed = 0;
for (const f of list('capture/quotes')) {
  const q = readCapture(fs.readFileSync(f, 'utf8'));
  if (!q || q.type !== 'quote') continue;
  const bullet = passageBullet(q);
  const note = q.book && bookNotes.get(titleKey(q.book));
  if (note) {
    const src = fs.readFileSync(note, 'utf8');
    if (!src.includes(bullet.split('\n')[0])) write(note, addPassage(src, bullet));
    console.log(`Quote → ${path.relative(VAULT, note)}`);
  } else {
    const inbox = path.join(VAULT, 'Captured quotes.md');
    const src = fs.existsSync(inbox) ? fs.readFileSync(inbox, 'utf8') : '# Captured quotes\n\nQuotes from books with no note yet. Move each to its book\'s "## Best passages" once the note exists.\n';
    const line = bullet.replace(/^- (.*)$/m, `- $1 — ${q.book ? `[[${q.book}]]` : 'unknown book'}`);
    if (!src.includes(bullet.split('\n')[0])) write(inbox, src.replace(/\s*$/, '\n') + line + '\n');
    console.log(`Quote → Captured quotes.md (no note for "${q.book || '?'}" yet)`);
  }
  done(f); filed++;
}

for (const f of list('capture/words')) {
  const src = fs.readFileSync(f, 'utf8'), w = readCapture(src);
  if (!w || w.type !== 'word') continue;
  const dest = path.join(VAULT, 'Words', `${w.word.replace(/[\\/:*?"<>|#^[\]]/g, '').trim() || 'word'}.md`);
  if (!fs.existsSync(dest)) write(dest, src);
  else {
    const old = fs.readFileSync(dest, 'utf8');
    const again = [`## Met again${w.added ? `, ${w.added}` : ''}`, ...(w.sentence ? ['', `> ${w.sentence}${w.page ? ` (p. ${w.page})` : ''}`] : []), ...(w.book ? ['', `In [[${w.book}]]${!w.sentence && w.page ? ` (p. ${w.page})` : ''}.`] : [])].join('\n');
    if (!w.sentence || !old.includes(w.sentence)) write(dest, old.replace(/\s*$/, '\n\n') + again + '\n');
  }
  console.log(`Word → Words/${path.basename(dest)}`);
  done(f); filed++;
}
console.log(filed ? `${DRY ? 'Would file' : 'Filed'} ${filed} capture${filed === 1 ? '' : 's'} into the vault.` : 'No captures to file.');
