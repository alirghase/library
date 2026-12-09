#!/usr/bin/env bash
# Publish my library: read the vault, keep only the public fields, scan for anything private, build, push.
# Usage: ./publish.sh            (publish)
#        ./publish.sh --dry-run  (build into public/ without pushing; preview with: python3 -m http.server -d public)
set -euo pipefail
cd "$(dirname "$0")"

# When run from Obsidian, the Terminal setup isn't loaded: find Homebrew and node (nvm) ourselves.
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v node >/dev/null && [ -s "$HOME/.nvm/nvm.sh" ]; then . "$HOME/.nvm/nvm.sh" >/dev/null; fi
[ -d node_modules ] || npm ci --silent

# The vault's library folder (.source) and the private words to block (.blocklist, one regex) live in
# files that aren't committed, so this public script never names them.
[ -s .source ] || { echo "STOP: .source is missing. Put the path to the Reading vault in it, and the Films vault on a second line." >&2; exit 1; }
# One vault per line: the Reading vault first, then any others (the Films vault).
SRCS=()
while IFS= read -r line; do [ -n "$line" ] && SRCS+=("$line"); done < .source
[ -s .blocklist ] || { echo "STOP: .blocklist is missing." >&2; exit 1; }
BLOCKED="$(tr -d '\n' < .blocklist)"

# 1. Export only the public fields (book notes with publish: true, the up-next list, the canon) to data/.
node export.mjs "${SRCS[@]}"

# 2. Private strings in what would be published
if grep -rIniE "$BLOCKED" data/; then
  echo "STOP: private text found above. Fix it in the vault." >&2; exit 1
fi
if grep -rInE "/Users/|%%|\[\[" data/; then
  echo "STOP: a Mac path, a %% comment %% or a [[link]] got through (above)." >&2; exit 1
fi

# 3. Build, to check it works (GitHub Actions builds again to deploy).
node build.mjs

if [ "${1:-}" = "--dry-run" ]; then echo "Dry run: not pushed. Preview: python3 -m http.server -d public, then open http://localhost:8000/ (BASE= node build.mjs builds for that)."; exit 0; fi
git add -A data
if git diff --cached --quiet; then echo "Nothing new to publish."; exit 0; fi
git commit -q -m "Publish library"
git push -q
echo "Pushed. Live at https://alirghase.github.io/library in about a minute."
