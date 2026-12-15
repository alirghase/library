// node --test: the spoken-text parser, the capture notes, and the round trip from capture/ into the vault and back
// to the site with the same passage addresses.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { parseCapture, wordNote, quoteNote, readCapture, passageText, addPassage, wordsToNumber } from '../lib/capture.mjs';

const BOOKS = [{ title: 'Les Misérables' }, { title: 'The Count of Monte Cristo' }, { title: 'Republic' }];
const ROOT = path.resolve(import.meta.dirname, '..');

test('parses a spoken word with page, sentence and book', () => {
  assert.deepEqual(parseCapture('Word sonorous, page 42, sentence: the bell gave a sonorous peal.', BOOKS),
    { type: 'word', page: 42, book: null, fav: false, word: 'sonorous', sentence: 'The bell gave a sonorous peal.' });
  const p = parseCapture('word lugubrious from Les Miserables p. 12 meaning mournful', BOOKS);
  assert.equal(p.book, 'Les Misérables'); assert.equal(p.page, 12); assert.equal(p.definition, 'mournful');
  assert.equal(parseCapture('Ephemeral', BOOKS).word, 'ephemeral');
  assert.equal(parseCapture('add word perspicacious on page one hundred and twelve', BOOKS).page, 112);
});

test('parses a spoken quote; words like "as in" and "meaning" stay in the quote', () => {
  const q = parseCapture('quote To love another person is to see the face of God. Page 1463. My comment: the whole book in a line.', BOOKS);
  assert.equal(q.type, 'quote'); assert.equal(q.page, 1463);
  assert.equal(q.quote, 'To love another person is to see the face of God.'); assert.equal(q.comment, 'The whole book in a line.');
  const r = parseCapture('Add a quote: he who has seen the depths, as in the sea, knows the meaning of calm page forty two', BOOKS);
  assert.equal(r.quote, 'He who has seen the depths, as in the sea, knows the meaning of calm'); assert.equal(r.page, 42);
  const s = parseCapture('quote wait and hope from monte cristo page 1243 favourite', BOOKS);
  assert.equal(s.book, 'The Count of Monte Cristo'); assert.equal(s.fav, true); assert.equal(s.quote, 'Wait and hope');
  assert.equal(parseCapture('the page turned and the night came down over the city', BOOKS).type, 'quote');
});

test('number words', () => {
  assert.equal(wordsToNumber('forty two'), 42); assert.equal(wordsToNumber('one thousand two hundred and five'), 1205); assert.equal(wordsToNumber('bell'), null);
});

test('notes read back to what was written', () => {
  const w = { word: 'sonorous', definition: '(adj.) "Deep" and full: in sound', book: 'Les Misérables', author: 'Victor Hugo', page: 42, sentence: 'A sonorous bell', added: '2026-12-15' };
  const n = wordNote(w);
  assert.equal(n.path, 'capture/words/sonorous.md');
  assert.match(n.text, /book: "\[\[Les Misérables\]\]"/);
  assert.deepEqual(readCapture(n.text), { type: 'word', book: 'Les Misérables', author: 'Victor Hugo', page: 42, added: '2026-12-15', publish: true, word: 'sonorous', definition: w.definition, sentence: w.sentence });
  const q = { quote: 'Even the darkest night will end.', comment: 'Hope as a discipline.\nNot a mood.', book: 'Les Misérables', page: 7, fav: true, added: '2026-12-15' };
  const back = readCapture(quoteNote(q).text);
  assert.equal(back.quote, q.quote); assert.equal(back.comment, q.comment); assert.equal(back.fav, true); assert.equal(back.page, 7);
  assert.equal(passageText(back), '★ Even the darkest night will end. (p. 7)\nHope as a discipline.\nNot a mood.');
});

test('a passage goes at the end of Best passages, replacing an empty template bullet', () => {
  const note = '---\ntype: literature\n---\n# Book\n\n## Best passages\n\n- \n\n## Connections\n- x\n';
  assert.equal(addPassage(note, '- A\n\twhy'), '---\ntype: literature\n---\n# Book\n\n## Best passages\n\n- A\n\twhy\n\n## Connections\n- x\n');
  const two = addPassage(addPassage(note, '- A'), '- B');
  assert.match(two, /- A\n- B\n\n## Connections/);
  assert.match(addPassage('# Book\n', '- A'), /## Best passages\n\n- A\n$/);
});

test('round trip: captured, shown, filed into the vault, exported, shown again at the same address', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cap-'));
  const repo = path.join(tmp, 'repo'), vault = path.join(tmp, 'vault');
  fs.mkdirSync(repo); fs.mkdirSync(path.join(vault, 'Canons'), { recursive: true }); fs.mkdirSync(path.join(vault, 'Classics', 'Les Misérables'), { recursive: true });
  for (const f of ['build.mjs', 'export.mjs', 'file-captures.mjs', 'capture.mjs', 'style.css', 'package.json']) fs.copyFileSync(path.join(ROOT, f), path.join(repo, f));
  fs.cpSync(path.join(ROOT, 'lib'), path.join(repo, 'lib'), { recursive: true });
  fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(repo, 'node_modules'));
  const bookNote = path.join(vault, 'Classics', 'Les Misérables', 'Les Misérables.md');
  fs.writeFileSync(bookNote, '---\ntype: literature\npublish: true\nauthor: Victor Hugo\nstatus: reading\nstarted: 2026-12-01\n---\n# Les Misérables\n\n## Best passages\n\n- \n\n## Connections\n');
  fs.writeFileSync(path.join(vault, 'Canons', 'Reading canon.md'), '# Canon\n');
  const run = (cmd, ...a) => execFileSync('node', [cmd, ...a], { cwd: repo, encoding: 'utf8', env: { ...process.env, BASE: '' } });
  run('export.mjs', vault, '--offline');

  run('capture.mjs', 'quote To love another person is to see the face of God, page 1463, my comment the whole book', '--date', '2026-12-15');
  run('capture.mjs', 'word', 'sonorous', '--page', '42', '--def', '(adj.) deep and full in sound', '--sentence', 'a sonorous bell', '--date', '2026-12-15');
  run('build.mjs');
  const ids = () => fs.readdirSync(path.join(repo, 'public', 'passage')).sort();
  const before = ids();
  assert.equal(before.length, 1);
  assert.match(fs.readFileSync(path.join(repo, 'public', 'words', 'index.html'), 'utf8'), /sonorous/);
  assert.match(fs.readFileSync(path.join(repo, 'public', 'book', 'les-miserables', 'index.html'), 'utf8'), /face of God \(p\. 1463\)/);

  run('file-captures.mjs', vault);
  assert.deepEqual(fs.readdirSync(path.join(repo, 'capture', 'quotes')), []);
  assert.deepEqual(fs.readdirSync(path.join(repo, 'capture', 'words')), []);
  assert.match(fs.readFileSync(bookNote, 'utf8'), /## Best passages\n\n- To love another person is to see the face of God \(p\. 1463\)\n\tThe whole book\n\n## Connections/);
  assert.ok(fs.existsSync(path.join(vault, 'Words', 'sonorous.md')));
  run('file-captures.mjs', vault); // nothing left: changes nothing

  run('export.mjs', vault, '--offline');
  assert.equal(JSON.parse(fs.readFileSync(path.join(repo, 'data', 'words.json'), 'utf8'))[0].book, 'Les Misérables');
  run('build.mjs');
  assert.deepEqual(ids(), before, 'the passage keeps its address after filing');
  assert.equal((fs.readFileSync(path.join(repo, 'public', 'words', 'index.html'), 'utf8').match(/class="word"/g) || []).length, 1, 'the word shows once');
  fs.rmSync(tmp, { recursive: true, force: true });
});
