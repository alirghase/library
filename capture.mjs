#!/usr/bin/env node
// Add a word or a quote to capture/ from the command line. This is how Claude records one when I say
// "add word sonorous from Les Misérables, page 42": it runs this, then commits and pushes (see CLAUDE.md).
//
//   node capture.mjs "word sonorous page 42 sentence the bell gave a sonorous peal"
//   node capture.mjs "quote To love another person is to see the face of God, page 1463, my comment the whole book"
//   node capture.mjs word sonorous --page 42 --book "Les Misérables" --def "(adj.) deep and full in sound"
//   node capture.mjs quote "To love another person…" --page 1463 --comment "…" --fav
//
// The book defaults to the one I'm reading now (data/books.json). A word's meaning is looked up on the Free
// Dictionary API when --def is not given; if that can't be reached, the note is saved without one.
import fs from 'node:fs';
import path from 'node:path';
import { parseCapture, wordNote, quoteNote, titleKey } from './lib/capture.mjs';

const args = process.argv.slice(2);
const flags = {}, rest = [];
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--fav' || a === '--dry-run') flags[a.slice(2)] = true;
  else if (a.startsWith('--')) flags[a.slice(2)] = args[++i];
  else rest.push(a);
}
if (!rest.length) { console.error(fs.readFileSync(new URL(import.meta.url), 'utf8').split('\n').slice(1, 11).join('\n')); process.exit(1); }

const books = fs.existsSync('data/books.json') ? JSON.parse(fs.readFileSync('data/books.json', 'utf8')) : [];
const reading = books.filter(b => b.status === 'reading').sort((a, b) => (b.started || '').localeCompare(a.started || ''))[0];

// Either a whole spoken sentence, or a kind followed by the text.
let e;
if (/^(word|quote)$/i.test(rest[0]) && rest.length > 1 && Object.keys(flags).length) e = { type: rest[0].toLowerCase(), [rest[0].toLowerCase()]: rest.slice(1).join(' ') };
else e = parseCapture(rest.join(' '), books);
if (flags.book) e.book = flags.book;
if (flags.page) e.page = +flags.page;
if (flags.def) e.definition = flags.def;
if (flags.sentence) e.sentence = flags.sentence;
if (flags.comment) e.comment = flags.comment;
if (flags.fav) e.fav = true;
if (flags.date) e.added = flags.date;
const book = e.book ? books.find(b => titleKey(b.title) === titleKey(e.book)) : reading;
if (book) { e.book = book.title; e.author = book.author; }
else if (e.book) console.warn(`Note: "${e.book}" has no published note, so the capture won't link to a book page.`);

async function define(word) {
  try {
    const r = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`, { signal: AbortSignal.timeout(5000) });
    if (!r.ok) return null;
    const POS = { noun: 'n.', verb: 'v.', adjective: 'adj.', adverb: 'adv.' };
    const m = (await r.json())[0]?.meanings?.[0], d = m?.definitions?.[0]?.definition;
    return d ? `(${POS[m.partOfSpeech] || m.partOfSpeech}) ${d}` : null;
  } catch { return null; }
}

let note;
if (e.type === 'word') {
  if (!e.word) { console.error('Which word?'); process.exit(1); }
  if (!e.definition) e.definition = await define(e.word);
  if (!e.definition) console.warn('Note: no meaning found or the dictionary was unreachable. Pass --def "…" to add one.');
  note = wordNote(e);
} else {
  if (!e.quote) { console.error('What was the quote?'); process.exit(1); }
  note = quoteNote(e);
}

// A note with that name already there (the same word met again): name-2, name-3…
let file = note.path;
for (let n = 2; fs.existsSync(file); n++) file = note.path.replace(/\.md$/, `-${n}.md`);
if (!flags['dry-run']) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, note.text); }
console.log(`${flags['dry-run'] ? 'Would write' : 'Wrote'} ${file}\n\n${note.text}`);
