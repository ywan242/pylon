#!/bin/zsh
# Fetches the git that ships inside Pylon into vendor/git, so a Mac without Apple's developer tools
# keeps versions of projects, and agents have git (src/git.js picks it, or the Mac's own).
# It's GitHub Desktop's portable build (github.com/desktop/dugite-native), a version named here and
# checked by its sum, with only git in it: its .NET helper, LFS and servers are left out.
#   zsh scripts/get-git.sh [<folder>]      (scripts/release.sh runs it into the release)
set -euo pipefail
ROOT=${0:A:h:h}
TO=${1:-$ROOT/vendor/git}
TAG=v2.56.1-1
NAME=dugite-native-v2.56.1-43cd244-macOS-arm64.tar.gz
SUM=50d3cc0c2370304a137f52083912607b458fd05b2e1fed323379a8d264b5582a
[[ -f $TO/VERSION && $(<$TO/VERSION) == $TAG ]] && exit 0

TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
if [[ -n ${PYLON_GIT_TGZ:-} ]]; then cp "$PYLON_GIT_TGZ" "$TMP/git.tgz"
else curl -fsSL "https://github.com/desktop/dugite-native/releases/download/$TAG/$NAME" -o "$TMP/git.tgz"; fi
[[ $(shasum -a 256 "$TMP/git.tgz" | cut -d' ' -f1) == $SUM ]] || { echo "The git download isn't the one expected." >&2; exit 1; }
mkdir "$TMP/x"; tar -xzf "$TMP/git.tgz" -C "$TMP/x"
C="$TMP/x/libexec/git-core"
find "$C" \( -name '*.dll' -o -name '*.dylib' -o -name '*.json' -o -name '*.pdb' \) -delete
for f in createdump git-lfs git-credential-manager git-daemon git-http-backend git-http-push git-imap-send git-shell scalar; do rm -f "$C/$f"; done
rm -rf "$TMP/x/bin" "$TMP/x/share/bash-completion"
# Links to what was left out go too.
find "$C" -type l ! -exec test -e {} \; -delete
# How it's started: told where its parts are, as it can be anywhere.
mkdir "$TMP/x/cmd"
cp "$ROOT/scripts/git-start.sh" "$TMP/x/cmd/git"
chmod +x "$TMP/x/cmd/git"
print -r -- "Git $TAG, built by the dugite-native project. Git is free software under the GNU General Public
License, version 2: https://www.gnu.org/licenses/old-licenses/gpl-2.0.html
Its source, and how it's built: https://github.com/desktop/dugite-native/tree/$TAG
and https://github.com/git/git" > "$TMP/x/NOTICE"
print -r -- $TAG > "$TMP/x/VERSION"
"$TMP/x/cmd/git" --version >/dev/null || { echo "That git doesn't run here." >&2; exit 1; }
rm -rf "$TO"; mkdir -p "${TO:h}"; mv "$TMP/x" "$TO"
