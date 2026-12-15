// Capture: words and quotes met while reading. Shared by the phone page (/add/, inlined by build.mjs), the
// command line (capture.mjs), filing into the vault (file-captures.mjs) and the site build.
// Pure functions only, no imports: build.mjs inlines this file into a browser page.
//
// A capture is a small Obsidian note in capture/words/ or capture/quotes/: frontmatter plus a readable body.
// The site shows it straight away; the next publish on the Mac moves it into the vault (see file-captures.mjs).

// The same key the site uses for titles: lower case, no accents, no leading article, single spaces.
export const titleKey = t => String(t ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/^(the|a|an) /, '').replace(/[^a-z0-9]+/g, ' ').trim();
export const slugOf = t => titleKey(t).replace(/ /g, '-') || 'untitled';
const unlink = s => String(s ?? '').replace(/\[\[([^\]|#]*)(?:#[^\]|]*)?\|([^\]]*)\]\]/g, '$2').replace(/\[\[([^\]|#]*)(?:#[^\]]*)?\]\]/g, '$1').trim();

// ---------- spoken or typed text to fields ----------
// "word sonorous page 42 sentence the bell gave a sonorous peal"
// "quote to love another person is to see the face of God page 1463 my comment the whole book in a line"
// "word lugubrious from Les Misérables p. 12 meaning mournful"
// Dictation gives digits for numbers; number words ("page forty two") work too.

const ONES = { zero: 0, oh: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const TENS = { twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const NUMWORD = `(?:${[...Object.keys(ONES), ...Object.keys(TENS), 'hundred', 'thousand'].join('|')})`;
export function wordsToNumber(s) {
  let total = 0, cur = 0, any = false;
  for (const w of s.toLowerCase().split(/[\s-]+/).filter(x => x && x !== 'and')) {
    if (w in ONES) cur += ONES[w]; else if (w in TENS) cur += TENS[w];
    else if (w === 'hundred') cur = (cur || 1) * 100; else if (w === 'thousand') { total += (cur || 1) * 1000; cur = 0; }
    else return null;
    any = true;
  }
  return any ? total + cur : null;
}

const WORD_KINDS = 'word|vocab|vocabulary|define|definition';
const QUOTE_KINDS = 'quote|quotation|passage|line|phrase|insight|sentence';
const LABELS = {
  comment: /\b(?:my\s+(?:comment|note|take|thoughts?)|comment)\b[\s:,.-]*/i,
  sentence: /\b(?:sentence|context|as\s+in|example)\b[\s:,.-]*/i,
  definition: /\b(?:meaning|means|definition)\b[\s:,.-]*/i,
};
const deaccent = s => [...s].map(c => { const d = c.normalize('NFD').replace(/[̀-ͯ]/g, ''); return d.length === 1 ? d : c; }).join('');
const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const tidy = s => s.replace(/\s+/g, ' ').replace(/^[\s,.;:–—-]+|[\s,;:–—-]+$/g, '').replace(/^["“”']+|["“”']+$/g, '').trim();

// books: [{ title }] the titles to recognise after "from", "in" or "book". Returns the fields it found.
export function parseCapture(text, books = []) {
  let t = ' ' + String(text ?? '').replace(/\s+/g, ' ').trim() + ' ';
  const out = { type: null, page: null, book: null, fav: false };

  const kind = t.match(new RegExp(`^\\s*(?:add\\s+)?(?:a\\s+|the\\s+|new\\s+)?(${WORD_KINDS}|${QUOTE_KINDS})\\b[\\s:,.-]*`, 'i'));
  if (kind) { out.type = new RegExp(`^(${WORD_KINDS})$`, 'i').test(kind[1]) ? 'word' : 'quote'; t = ' ' + t.slice(kind[0].length); }

  const fav = t.match(/[\s,.]*(?:mark(?:ed)?\s+(?:it\s+)?(?:as\s+)?(?:a\s+)?)?favou?rite[.!]?\s*$/i);
  if (fav) { out.fav = true; t = t.slice(0, fav.index) + ' '; }

  const page = t.match(new RegExp(`[\\s,(]*\\b(?:on\\s+)?(?:page|pg\\.?|p\\.)\\s*(\\d{1,5}|${NUMWORD}(?:[\\s-]+(?:and\\s+)?${NUMWORD})*)\\b[)\\s,.]*`, 'i'));
  if (page) {
    const n = /^\d+$/.test(page[1]) ? +page[1] : wordsToNumber(page[1]);
    if (n) { out.page = n; t = t.slice(0, page.index) + ' ' + t.slice(page.index + page[0].length); }
  }

  // "from Les Misérables", "in The Count of Monte Cristo", "book Republic"; also the last two words of a long title.
  const plain = deaccent(t);
  for (const b of books) {
    const toks = titleKey(b.title).split(' ').filter(Boolean);
    const forms = [toks, ...(toks.length >= 3 ? [toks.slice(-2)] : [])];
    for (const f of forms) {
      const m = plain.match(new RegExp(`[\\s,]*\\b(?:from|in|book)\\s+(?:the\\s+book\\s+)?(?:(?:the|a|an)\\s+)?${f.map(escRe).join('[^a-z0-9]+')}\\b[\\s,.]*`, 'i'));
      if (m) { out.book = b.title; t = t.slice(0, m.index) + ' ' + t.slice(m.index + m[0].length); break; }
    }
    if (out.book) break;
  }

  // Labelled parts, in the order spoken. What comes before the first label is the word or the quote. A quote only
  // listens for "comment" / "my note", so "as in" or "meaning" inside a quote stay part of it.
  const split = keys => {
    const found = keys.map(k => { const m = t.match(LABELS[k]); return m && { k, i: m.index, len: m[0].length }; })
      .filter(Boolean).sort((a, b) => a.i - b.i);
    const parts = { head: tidy(t.slice(0, found.length ? found[0].i : undefined)) };
    found.forEach((f, j) => { parts[f.k] = tidy(t.slice(f.i + f.len, j + 1 < found.length ? found[j + 1].i : undefined)); });
    return parts;
  };
  let parts = out.type === 'quote' ? split(['comment']) : split(['comment', 'sentence', 'definition']);
  if (!out.type) {
    out.type = parts.head.split(' ').filter(Boolean).length <= 3 ? 'word' : 'quote';
    if (out.type === 'quote') parts = split(['comment']);
  }
  const head = parts.head;
  if (out.type === 'word') {
    out.word = /^[A-Z][a-z'’-]*$/.test(head) ? head.toLowerCase() : head.replace(/[.!?]+$/, '');
    out.definition = parts.definition;
    out.sentence = parts.sentence || parts.comment;
  } else {
    out.quote = head ? head.charAt(0).toUpperCase() + head.slice(1) : '';
    out.comment = parts.comment;
  }
  const cap = s => s && s.charAt(0).toUpperCase() + s.slice(1);
  out.comment = cap(out.comment); out.sentence = cap(out.sentence);
  for (const k of Object.keys(out)) if (out[k] === '' || out[k] === undefined) delete out[k];
  return out;
}

// ---------- notes ----------
const yamlStr = s => JSON.stringify(String(s)); // a JSON string is a valid YAML double-quoted string
const today = () => new Date().toISOString().slice(0, 10);
const pageNote = p => p ? ` (p. ${p})` : '';

// The passage text, exactly as export.mjs will read it once filed into the book note, so the passage keeps its
// page address (its id is a hash of this text) when it moves from capture/ into the vault.
export function passageText(q) {
  const first = `${q.fav ? '★ ' : ''}${unlink(q.quote).replace(/\s*\n\s*/g, ' ')}${pageNote(q.page)}`;
  const why = commentLines(q.comment).map(unlink);
  return [first, ...why].join('\n').trim();
}
export const commentLines = c => String(c ?? '').split('\n').map(l => l.trim()).filter(Boolean);
// The bullet that goes under "## Best passages" in the book note.
export function passageBullet(q) {
  const first = `${q.fav ? '★ ' : ''}${String(q.quote).replace(/\s*\n\s*/g, ' ')}${pageNote(q.page)}`;
  return [`- ${first}`, ...commentLines(q.comment).map(l => `\t${l}`)].join('\n');
}

// Filing (file-captures.mjs): adds a bullet at the end of "## Best passages" (replacing an empty template bullet), or adds the section.
export function addPassage(src, bullet) {
  const lines = src.replace(/\r\n/g, '\n').split('\n');
  const i = lines.findIndex(l => l.trim().toLowerCase() === '## best passages');
  if (i < 0) return src.replace(/\s*$/, '') + '\n\n## Best passages\n\n' + bullet + '\n';
  let end = lines.length;
  for (let j = i + 1; j < lines.length; j++) if (/^#{1,2} /.test(lines[j])) { end = j; break; }
  let last = i;
  for (let j = i + 1; j < end; j++) if (lines[j].trim()) last = j;
  const add = bullet.split('\n');
  if (last > i && /^[-*]\s*$/.test(lines[last])) lines.splice(last, 1, ...add);
  else lines.splice(last + 1, 0, ...(last === i ? ['', ...add] : add));
  const after = lines.findIndex((l, j) => j > i && /^#{1,2} /.test(l));
  if (after > 0 && lines[after - 1].trim()) lines.splice(after, 0, '');
  return lines.join('\n');
}

export function wordNote(w) {
  const added = w.added || today();
  const fm = ['---', 'type: word', `word: ${yamlStr(w.word)}`];
  if (w.definition) fm.push(`definition: ${yamlStr(w.definition)}`);
  if (w.book) fm.push(`book: ${yamlStr(`[[${w.book}]]`)}`);
  if (w.author) fm.push(`author: ${yamlStr(w.author)}`);
  if (w.page) fm.push(`page: ${+w.page}`);
  if (w.sentence) fm.push(`sentence: ${yamlStr(w.sentence)}`);
  fm.push(`added: ${added}`, 'publish: true', 'tags: [word]', '---');
  const body = [`**${w.word}**${w.definition ? `: ${w.definition}` : ''}`];
  if (w.sentence) body.push('', `> ${w.sentence}${pageNote(w.page)}`);
  if (w.book) body.push('', `From [[${w.book}]]${!w.sentence ? pageNote(w.page) : ''}.`);
  return { path: `capture/words/${slugOf(w.word)}.md`, text: fm.join('\n') + '\n' + body.join('\n') + '\n' };
}

export function quoteNote(q) {
  const added = q.added || today();
  const fm = ['---', 'type: quote'];
  if (q.book) fm.push(`book: ${yamlStr(`[[${q.book}]]`)}`);
  if (q.author) fm.push(`author: ${yamlStr(q.author)}`);
  if (q.page) fm.push(`page: ${+q.page}`);
  if (q.fav) fm.push('favourite: true');
  fm.push(`added: ${added}`, 'publish: true', 'tags: [quote]', '---');
  const body = [...String(q.quote).split('\n').map(l => `> ${l}`)];
  if (q.comment) body.push('', ...commentLines(q.comment));
  // A short stable suffix keeps two quotes from the same book on the same day apart.
  let h = 0; for (const c of q.quote) h = (h * 31 + c.codePointAt(0)) >>> 0;
  return { path: `capture/quotes/${added}-${slugOf(q.book || 'quote')}-${h.toString(36).slice(0, 5)}.md`, text: fm.join('\n') + '\n' + body.join('\n') + '\n' };
}

// Reads a capture note back. Only the flat `key: value` frontmatter written above, so the build needs no YAML library.
export function readCapture(src) {
  src = String(src).replace(/\r\n/g, '\n');
  const m = src.match(/^---\n([\s\S]*?)\n---\n?/);
  if (!m) return null;
  const fm = {};
  for (const line of m[1].split('\n')) {
    const kv = line.match(/^([A-Za-z_]+):\s*(.*)$/);
    if (!kv) continue;
    let v = kv[2].trim();
    if (/^".*"$/.test(v)) { try { v = JSON.parse(v); } catch { v = v.slice(1, -1); } }
    else if (/^'.*'$/.test(v)) v = v.slice(1, -1).replace(/''/g, "'");
    else if (/^-?\d+$/.test(v)) v = +v;
    else if (v === 'true' || v === 'false') v = v === 'true';
    fm[kv[1]] = v;
  }
  const body = src.slice(m[0].length);
  const e = { type: fm.type, book: fm.book ? unlink(fm.book) : null, author: fm.author || null, page: fm.page || null, added: fm.added ? String(fm.added).slice(0, 10) : null, publish: fm.publish === true };
  if (fm.type === 'word') return { ...e, word: fm.word, definition: fm.definition || null, sentence: fm.sentence || null };
  if (fm.type === 'quote') {
    const lines = body.split('\n');
    const quote = lines.filter(l => /^>\s?/.test(l)).map(l => l.replace(/^>\s?/, '')).join('\n').trim();
    const comment = lines.filter(l => l.trim() && !/^>/.test(l)).join('\n').trim();
    return { ...e, quote, comment: comment || null, fav: fm.favourite === true };
  }
  return null;
}
