#!/usr/bin/env bash
# Baut die gepatchte Integration aus einem Release des Originals.
#
#   scripts/build.sh <tag-des-originals> <arbeitsordner>
#
# Ergebnis im Arbeitsordner:
#   upstream/      Original am Tag, Patches eingespielt, Version gesetzt
#   homedarts.zip  Inhalt von custom_components/homedarts, wie HACS es erwartet
#   VERSION        z. B. 2.5.1.1 (Version des Originals + Revision aus patches/REVISION)
#
# Passt ein Patch nicht mehr, bricht `git am -3` ab und das Skript endet mit Fehler.
set -euo pipefail

ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
TAG="${1:?Tag des Originals fehlt, z. B. v2.5.1}"
WORK="${2:?Arbeitsordner fehlt}"
UPSTREAM_URL="${UPSTREAM_URL:-https://github.com/Dennis-Otto/homedarts-for-autodarts.git}"

REVISION="$(tr -d '[:space:]' < "$ROOT/patches/REVISION")"
VERSION="${TAG#v}.${REVISION}"

rm -rf "$WORK/upstream" "$WORK/homedarts.zip" "$WORK/VERSION"
mkdir -p "$WORK"
# Ohne Blobs klonen: git am -3 holt nur, was es für den Drei-Wege-Abgleich braucht.
git -c advice.detachedHead=false clone --quiet --filter=blob:none --branch "$TAG" "$UPSTREAM_URL" "$WORK/upstream"

cd "$WORK/upstream"
export GIT_AUTHOR_NAME="homedarts-x01-10" GIT_AUTHOR_EMAIL="build@localhost"
export GIT_COMMITTER_NAME="$GIT_AUTHOR_NAME" GIT_COMMITTER_EMAIL="$GIT_AUTHOR_EMAIL"
git am --quiet -3 "$ROOT"/patches/*.patch

manifest="custom_components/homedarts/manifest.json"
python3 - "$manifest" "$VERSION" <<'PY'
import json, sys
path, version = sys.argv[1:]
with open(path, encoding="utf-8") as file:
    manifest = json.load(file)
manifest["version"] = version
with open(path, "w", encoding="utf-8") as file:
    json.dump(manifest, file, indent=2, ensure_ascii=False)
    file.write("\n")
PY
git commit --quiet -am "Version $VERSION"

# Nur versionierte Dateien, wie das Original sein Release-Zip baut.
git archive --format=zip --output="$WORK/homedarts.zip" "HEAD:custom_components/homedarts"
echo "$VERSION" > "$WORK/VERSION"
echo "Gebaut: $VERSION aus $TAG"
