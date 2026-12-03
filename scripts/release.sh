#!/bin/zsh
# Builds Pylon for others to install, and with --publish puts it on GitHub as a release.
#
#   scripts/release.sh                 → dist/Pylon-mac-arm64.zip (to try it first)
#   scripts/release.sh --publish       → also a GitHub release v<version>, the one install.sh
#                                        and Pylon's own updater fetch
#
# Bump "version" in package.json first: Pylon updates itself only to a higher version.
# The app is the committed code (git HEAD), not what's lying around in this folder. It isn't
# signed by Apple: install.sh signs it on the Mac it's installed on (see install.sh).
set -euo pipefail

ROOT=${0:A:h:h}
cd "$ROOT"
VERSION=$(plutil -extract version raw -o - package.json)
TAG="v$VERSION"
ASSET=Pylon-mac-arm64.zip
PUBLISH=${1:-}

[[ -z $(git status --porcelain) ]] || { echo "Commit first: a release is built from what's committed." >&2; exit 1; }
if [[ $PUBLISH == --publish ]]; then
  command -v gh >/dev/null || { echo "Needs the GitHub CLI: brew install gh, then gh auth login." >&2; exit 1; }
  if gh release view "$TAG" >/dev/null 2>&1; then echo "$TAG is already released. Bump the version in package.json." >&2; exit 1; fi
  [[ -z $(git log origin/main..HEAD 2>/dev/null) ]] || { echo "Push first: the release is tagged on what's on GitHub." >&2; exit 1; }
fi

STAGE=$(mktemp -d)
trap 'rm -rf "$STAGE"' EXIT
# What the app needs to run: its code and its production packages (no Electron: the app is one).
git archive HEAD src ui bin assets package.json package-lock.json | tar -x -C "$STAGE"
(cd "$STAGE" && npm ci --omit=dev --omit=optional --ignore-scripts --no-audit --no-fund --loglevel=error)
# Debugging maps and type files aren't needed to run (about 40 MB).
find "$STAGE/node_modules" \( -name '*.map' -o -name '*.d.ts' -o -name '*.d.mts' \) -type f -delete

mkdir -p dist
rm -rf dist/Pylon.app "dist/$ASSET"
PYLON_APP_SRC="$STAGE" PYLON_ADHOC=1 zsh scripts/make-app.sh "$ROOT/dist" >/dev/null
ditto -c -k --sequesterRsrc --keepParent dist/Pylon.app "dist/$ASSET"
echo "Built dist/$ASSET ($(du -h "dist/$ASSET" | cut -f1), Pylon $VERSION)"

if [[ $PUBLISH == --publish ]]; then
  gh release create "$TAG" "dist/$ASSET" --title "Pylon $VERSION" --notes "Install or update:

\`\`\`
curl -fsSL https://raw.githubusercontent.com/ywan242/pylon/main/install.sh | sh
\`\`\`

Pylon already installed updates itself."
  echo "Released $TAG"
fi
