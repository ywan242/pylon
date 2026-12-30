#!/bin/zsh
# Builds Pylon for a Linux server (docs/SERVER-SETUP.md): dist/Pylon-linux-<x64|arm64>.tar.xz, from the committed code.
#
#   scripts/build-server.sh [x64|arm64]     (x64 by default)
#
# Runs on the Mac: Pylon's packages are only JavaScript, and Electron's build for Linux comes from its maker, checked
# against the checksums in its npm package. FAST=1 packs quicker and bigger, for a test.
set -euo pipefail
ROOT=${0:A:h:h}
cd "$ROOT"
ARCH=${1:-x64}
STAGE=$(mktemp -d)
trap 'rm -rf "$STAGE"' EXIT
mkdir "$STAGE/app" "$STAGE/npm"
APP="$STAGE/app"
git archive HEAD src ui bin lib assets templates docs server package.json package-lock.json | tar -x -C "$APP"
(cd "$APP" && npm ci --omit=dev --omit=optional --ignore-scripts --no-audit --no-fund --loglevel=error)
find "$APP/node_modules" \( -name '*.map' -o -name '*.d.ts' -o -name '*.d.mts' \) -type f -delete
rm -rf "$APP/node_modules/pdfjs-dist/"{legacy,types,image_decoders}
# A package with a program of its own for one kind of machine would be the Mac's, and not start there.
[[ -z $(find "$APP/node_modules" -name '*.node' -print -quit) ]] || { echo "A package has compiled parts: they'd be the Mac's." >&2; exit 1; }

V=$(plutil -extract devDependencies.electron raw -o - package.json)
ZIP="electron-v$V-linux-$ARCH.zip"
CACHE=${PYLON_BUILD_CACHE:-$HOME/Library/Caches/Pylon-build}
mkdir -p "$CACHE" dist
(cd "$STAGE/npm" && npm pack --silent "electron@$V" >/dev/null && tar -xzf "electron-$V.tgz" package/checksums.json)
SUM=$(plutil -extract "${ZIP//./\\.}" raw -o - "$STAGE/npm/package/checksums.json")
good() { [[ -f "$CACHE/$ZIP" && $(shasum -a 256 "$CACHE/$ZIP" | cut -d' ' -f1) == $SUM ]]; }
good || curl -fL --retry 3 --progress-bar "https://github.com/electron/electron/releases/download/v$V/$ZIP" -o "$CACHE/$ZIP"
good || { echo "Electron: the download isn't the one its maker has." >&2; exit 1; }
mkdir -p "$APP/node_modules/electron/dist"
unzip -q "$CACHE/$ZIP" -d "$APP/node_modules/electron/dist"

OUT="dist/Pylon-linux-$ARCH.tar.xz"
LEVEL=9; [[ -n ${FAST:-} ]] && LEVEL=0
COPYFILE_DISABLE=1 tar --no-xattrs --options "xz:compression-level=$LEVEL,xz:threads=0" -C "$APP" -cJf "$OUT" .
echo "Built $OUT ($(du -h "$OUT" | cut -f1 | tr -d ' '), Pylon $(plutil -extract version raw -o - package.json))"
