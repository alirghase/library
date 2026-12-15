# Library site: notes for Claude

The Obsidian vaults are the source of truth; `data/` is written only by `export.mjs` on the Mac. Don't edit `data/`
by hand. The one folder written from outside the vault is `capture/` (see capture/README.md).

## Recording a word or a quote for A-

When A- says something like "add word sonorous from Les Misérables, page 42" or "quote: … page 12, my comment …":

1. From the repo root: `node capture.mjs "<what they said>"`. It parses the kind, page, book ("from …"), sentence,
   meaning and comment, defaults the book to the one being read now, and looks up the meaning. Flags override:
   `--book "…" --page 42 --def "(adj.) …" --sentence "…" --comment "…" --fav`. `--dry-run` shows the note only.
2. Check the note it prints. If the dictionary was unreachable, add a short, accurate meaning with `--def`, in the
   sense the word has in their sentence. Keep their own words for quotes and comments; fix only obvious dictation slips.
3. Commit (`Capture word: sonorous`), push, open a PR and merge it (A-'s standing rule), so it reaches `main`.
4. Reply in one line with what was saved and where: /library/words/ or /library/passages/.

Several at once: run `capture.mjs` once per item, one commit.

## Checks

`npm test` (node --test) covers the parser, the notes and the capture → vault → site round trip.
