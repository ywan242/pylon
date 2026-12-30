#!/bin/zsh
# Builds Pylon for others to install, and with --publish puts it on GitHub as a release.
#
#   scripts/release.sh                 → dist/Pylon-mac-arm64.tar.xz (to try it first)
#   scripts/release.sh --publish       → also a GitHub release v<version>, the one install.sh
#                                        and Pylon's own updater fetch
#
# Bump "version" in package.json first: Pylon updates itself only to a higher version.
# The app is the committed code (git HEAD), not what's lying around in this folder.
#
# Signed by Apple, when this Mac has a "Developer ID Application" certificate in its keychain and
# the notary's sign-in saved once as "pylon-notary":
#   xcrun notarytool store-credentials pylon-notary --apple-id <you> --team-id <team>
# Then the app is signed and notarized, and there's dist/Pylon.dmg to download from a website.
# Without them it isn't: install.sh signs it on the Mac it's installed on (see install.sh).
# PYLON_DEVID=<identity> picks the certificate; PYLON_NOTARY=<profile> another saved sign-in.
set -euo pipefail

ROOT=${0:A:h:h}
cd "$ROOT"
VERSION=$(plutil -extract version raw -o - package.json)
TAG="v$VERSION"
ASSET=Pylon-mac-arm64.tar.xz
PUBLISH=${1:-}

[[ -z $(git status --porcelain) ]] || { echo "Commit first: a release is built from what's committed." >&2; exit 1; }
# The repository it goes to is origin's: gh won't choose where there's another remote beside it.
export GH_REPO=$(git remote get-url origin | sed -E 's#^.*github\.com[:/]##; s#\.git$##')
if [[ $PUBLISH == --publish ]]; then
  command -v gh >/dev/null || { echo "Needs the GitHub CLI: brew install gh, then gh auth login." >&2; exit 1; }
  if gh release view "$TAG" >/dev/null 2>&1; then echo "$TAG is already released. Bump the version in package.json." >&2; exit 1; fi
  [[ -z $(git log origin/main..HEAD 2>/dev/null) ]] || { echo "Push first: the release is tagged on what's on GitHub." >&2; exit 1; }
fi

STAGE=$(mktemp -d)
trap 'rm -rf "$STAGE"' EXIT
# What the app needs to run: its code and its production packages (no Electron: the app is one).
git archive HEAD src ui bin lib assets templates docs package.json package-lock.json | tar -x -C "$STAGE"
(cd "$STAGE" && npm ci --omit=dev --omit=optional --ignore-scripts --no-audit --no-fund --loglevel=error)
# Debugging maps and type files aren't needed to run (about 40 MB).
find "$STAGE/node_modules" \( -name '*.map' -o -name '*.d.ts' -o -name '*.d.mts' \) -type f -delete
# Pylon serves PDF.js's viewer build only (see /pdfjs/ in main.js), not its Node or type builds.
rm -rf "$STAGE/node_modules/pdfjs-dist/"{legacy,types,image_decoders}

# Git, for a Mac without Apple's developer tools (src/git.js).
zsh scripts/get-git.sh "$STAGE/vendor/git"

mkdir -p dist
rm -rf dist/Pylon.app "dist/$ASSET" dist/Pylon.dmg
DEVID=${PYLON_DEVID:-$(security find-identity -v -p codesigning 2>/dev/null | sed -n 's/.*"\(Developer ID Application: .*\)"/\1/p' | head -1)}
NOTARY=${PYLON_NOTARY:-pylon-notary}
if [[ -n $DEVID ]]; then
  echo "Signing with $DEVID"
  PYLON_APP_SRC="$STAGE" PYLON_DEVID="$DEVID" zsh scripts/make-app.sh "$ROOT/dist" >/dev/null
  # Apple's check: usually minutes. The ticket is stapled on, so it opens without the internet too.
  notarize() {
    xcrun notarytool submit "$1" --keychain-profile "$NOTARY" --wait --timeout 2h | tee "$STAGE/notary.txt"
    grep -q 'status: Accepted' "$STAGE/notary.txt" || { echo "Apple didn't accept it: xcrun notarytool log <id> --keychain-profile $NOTARY says why." >&2; exit 1; }
  }
  ditto -c -k --keepParent dist/Pylon.app "$STAGE/Pylon.zip"
  notarize "$STAGE/Pylon.zip"
  xcrun stapler staple dist/Pylon.app
  # The download for people: a disk image with the app; a double-click there installs it.
  # Its window says what to do (assets/dmg). dmgbuild lays it out without the Finder, so nothing opens while it works.
  python3 -m venv "$STAGE/py" && "$STAGE/py/bin/pip" install -q --disable-pip-version-check dmgbuild==2.0.0
  "$STAGE/py/bin/dmgbuild" -s assets/dmg/settings.py -D here="$ROOT/assets/dmg" -D app="$ROOT/dist/Pylon.app" Pylon dist/Pylon.dmg >/dev/null
  codesign --force --sign "$DEVID" --timestamp dist/Pylon.dmg
  notarize dist/Pylon.dmg
  xcrun stapler staple dist/Pylon.dmg
else
  echo "No Developer ID certificate in the keychain: built unsigned (install.sh signs it on each Mac)."
  PYLON_APP_SRC="$STAGE" PYLON_ADHOC=1 zsh scripts/make-app.sh "$ROOT/dist" >/dev/null
fi
# xz: about 90 MB against 160 MB zipped (most of it is Electron, which every Electron app carries).
COPYFILE_DISABLE=1 XZ_OPT="-9 -T0" tar --no-xattrs -C dist -cJf "dist/$ASSET" Pylon.app
echo "Built dist/$ASSET ($(du -h "dist/$ASSET" | cut -f1), Pylon $VERSION)"

if [[ $PUBLISH == --publish ]]; then
  gh release create "$TAG" --target "$(git rev-parse HEAD)" "dist/$ASSET" $([[ -f dist/Pylon.dmg ]] && echo dist/Pylon.dmg) --title "Pylon $VERSION" --notes "Install or update:

\`\`\`
curl -fsSL https://raw.githubusercontent.com/ywan242/pylon/main/install.sh | sh
\`\`\`

Pylon already installed updates itself."
  echo "Released $TAG"
fi
