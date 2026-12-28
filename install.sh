#!/bin/sh
# Installs Pylon, or updates it:
#
#   curl -fsSL https://raw.githubusercontent.com/ywan242/pylon/main/install.sh | sh
#
# It downloads the latest release, puts Pylon.app in ~/Applications and opens it. Downloaded
# this way (not by a browser), macOS doesn't hold the app back as "from the internet", so it
# opens without Apple's signature; it's signed here, for this Mac, as Apple Silicon requires.
#
#   PYLON_DIR=/Applications   install somewhere else
#   PYLON_BUILD=<file or URL> install that build instead of the latest release
set -eu

REPO=ywan242/pylon
BUILD_URL=${PYLON_BUILD:-https://github.com/$REPO/releases/latest/download/Pylon-mac-arm64.tar.xz}
DEST=${PYLON_DIR:-$HOME/Applications}
APP="$DEST/Pylon.app"

say() { printf '%s\n' "$*"; }
fail() { printf 'Pylon: %s\n' "$*" >&2; exit 1; }

[ "$(uname -s)" = Darwin ] || fail "Pylon runs on macOS only."
[ "$(uname -m)" = arm64 ] || fail "Pylon needs a Mac with Apple silicon (M1 or later)."
# A Pylon built from a checkout (scripts/make-app.sh) runs that checkout: leave it be.
if [ -L "$APP/Contents/Resources/app" ]; then
  fail "$APP runs a checkout of the code ($(readlink "$APP/Contents/Resources/app")). Move it away first, or set PYLON_DIR."
fi

TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
say "Downloading Pylon…"
case $BUILD_URL in
  http*) curl -fL --retry 5 --progress-bar "$BUILD_URL" -o "$TMP/pylon.tar.xz" || fail "Couldn't download $BUILD_URL" ;;
  *) cp "$BUILD_URL" "$TMP/pylon.tar.xz" ;;
esac
mkdir "$TMP/x" && tar -xJf "$TMP/pylon.tar.xz" -C "$TMP/x" || fail "The download isn't a Pylon build."
[ -x "$TMP/x/Pylon.app/Contents/MacOS/Pylon" ] || fail "The download isn't a Pylon build."

# An update the running Pylon downloaded is swapped in as it quits: clear it first, or it could
# put an older Pylon back over this one. (Pylon keeps it in its temp folder, which is $TMPDIR.)
UPDATES=${TMPDIR:-$(getconf DARWIN_USER_TEMP_DIR 2>/dev/null || echo /tmp)}
rm -rf "${UPDATES%/}"/pylon-update-* 2>/dev/null || true

# Pylon open: close it first (it keeps its sign-ins and tasks; a running task picks up again).
if pgrep -f "$APP/Contents/MacOS/Pylon" >/dev/null 2>&1; then
  say "Closing Pylon to update it…"
  osascript -e 'quit app "Pylon"' >/dev/null 2>&1 || true
  i=0; while pgrep -f "$APP/Contents/MacOS/Pylon" >/dev/null 2>&1 && [ $i -lt 20 ]; do sleep 0.5; i=$((i + 1)); done
fi

mkdir -p "$DEST"
rm -rf "$APP"
mv "$TMP/x/Pylon.app" "$APP"
xattr -dr com.apple.quarantine "$APP" 2>/dev/null || true
# Signed by Pylon's maker (Developer ID): kept as it is. Otherwise signed here, for this Mac.
if ! codesign -dv --verbose=2 "$APP" 2>&1 | grep -q '^Authority=Developer ID Application'; then
  codesign --force --deep --sign - "$APP" >/dev/null 2>&1 || fail "Couldn't sign $APP for this Mac."
fi
/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$APP" >/dev/null 2>&1 || true

VERSION=$(plutil -extract CFBundleShortVersionString raw -o - "$APP/Contents/Info.plist" 2>/dev/null || echo "")
say "Installed Pylon $VERSION in $DEST. It updates itself from now on."
[ -n "${PYLON_NO_OPEN:-}" ] || open "$APP"
