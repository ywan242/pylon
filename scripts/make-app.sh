#!/bin/zsh
# Builds Pylon.app: an icon to click in Finder, Launchpad or the Dock.
# It is the Electron that ships with this repo, renamed and given the icon, whose app folder
# points back here. So it always runs this checkout's code: after a `git pull` there's nothing
# to rebuild. Run it again after Electron is upgraded, or if the repo moves.
#
#   npm run app                 → ~/Applications/Pylon.app
#   scripts/make-app.sh /Applications
#
# Passkeys (Touch ID): with a provisioning profile at .signing/Pylon.provisionprofile (from a
# paid Apple Developer account; see README) and its certificate in your keychain, the app is
# signed with your team and the keychain permission Electron needs for Touch ID passkeys.
# Without one it is signed for this Mac only, and sites that ask for a passkey are told no.
set -euo pipefail

ROOT=${0:A:h:h}
DEST_DIR=${1:-$HOME/Applications}
APP="$DEST_DIR/Pylon.app"
SRC="$ROOT/node_modules/electron/dist/Electron.app"
ELECTRON="$SRC/Contents/MacOS/Electron"

[[ -x $ELECTRON ]] || { echo "Electron isn't installed here. Run: npm install" >&2; exit 1; }
mkdir -p "$DEST_DIR"

TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

# The icon, from assets/icon.svg, at every size macOS asks for. PYLON_ICNS=<an .icns made
# before>: that one instead, where Electron can't start to draw it (an agent's sandbox).
if [[ -n ${PYLON_ICNS:-} ]]; then
  [[ -s $PYLON_ICNS ]] || { echo "No icon at $PYLON_ICNS." >&2; exit 1; }
  cp "$PYLON_ICNS" "$TMP/icon.icns"
else
  "$ELECTRON" "$ROOT/scripts/render-icon.js" "$TMP/icon.png" >/dev/null 2>&1
  [[ -s $TMP/icon.png ]] || { echo "Couldn't draw the icon (Electron didn't start?). PYLON_ICNS=<an .icns> uses one made before." >&2; exit 1; }
  mkdir "$TMP/icon.iconset"
  for s in 16 32 128 256 512; do
    sips -z $s $s "$TMP/icon.png" --out "$TMP/icon.iconset/icon_${s}x${s}.png" >/dev/null
    sips -z $((s * 2)) $((s * 2)) "$TMP/icon.png" --out "$TMP/icon.iconset/icon_${s}x${s}@2x.png" >/dev/null
  done
  iconutil -c icns "$TMP/icon.iconset" -o "$TMP/icon.icns"
fi

# The app: a copy of Electron.app, renamed, with this repo as its app.
AGAIN=""; [[ ! -f $APP/Contents/Resources/source/start.js || -n ${PYLON_APP_SRC:-} ]] || AGAIN=1 # signed by sign-app.sh: said at the end
rm -rf "$APP"
ditto "$SRC" "$APP"
R="$APP/Contents/Resources"
rm -f "$R/default_app.asar"
# A release (scripts/release.sh) copies a staged app folder in; otherwise it points back here.
if [[ -n ${PYLON_APP_SRC:-} ]]; then
  ditto "$PYLON_APP_SRC" "$R/app"
  # Chromium's gendered translations (a few of its own menus' words): not needed, and 165 folders.
  find "$APP/Contents" -type d \( -name '*_FEMININE.lproj' -o -name '*_MASCULINE.lproj' -o -name '*_NEUTER.lproj' \) -prune -exec rm -rf {} +
else ln -s "$ROOT" "$R/app"; fi
cp "$TMP/icon.icns" "$R/electron.icns"
P="$APP/Contents/Info.plist"
plutil -replace CFBundleName -string Pylon "$P"
plutil -replace CFBundleDisplayName -string Pylon "$P"
plutil -replace CFBundleIconFile -string electron.icns "$P"
VERSION=$(plutil -extract version raw -o - "$ROOT/package.json" 2>/dev/null || echo 0.0.0)
plutil -replace CFBundleShortVersionString -string "$VERSION" "$P"
plutil -replace CFBundleVersion -string "$VERSION" "$P"
# Google's answer to "Continue with Google" is a link of its client's own scheme: the client's ID, backwards (src/google-id.js).
GOOGLE=$(plutil -extract googleClient raw -o - "$ROOT/package.json" 2>/dev/null || true)
if [[ -n $GOOGLE ]]; then
  [[ $GOOGLE =~ '^[a-z0-9-]+[.]apps[.]googleusercontent[.]com$' ]] || { echo "googleClient in package.json isn't a Google client ID." >&2; exit 1; }
  plutil -replace CFBundleURLTypes -json "[{\"CFBundleURLName\":\"Google sign-in\",\"CFBundleTypeRole\":\"Editor\",\"CFBundleURLSchemes\":[\"com.googleusercontent.apps.${GOOGLE%%.*}\"]}]" "$P"
fi
# Its program is called Pylon, not Electron, so macOS names it right (the Keychain asking
# "Pylon wants to use…", Activity Monitor), and an "Always Allow" given to it isn't confused
# with any other Electron app. Electron finds its helpers by the program's name, so they're
# renamed to match.
mv "$APP/Contents/MacOS/Electron" "$APP/Contents/MacOS/Pylon"
plutil -replace CFBundleExecutable -string Pylon "$P"
for kind in "" " (GPU)" " (Plugin)" " (Renderer)"; do
  OLD="Electron Helper$kind" NEW="Pylon Helper$kind"
  H="$APP/Contents/Frameworks/$NEW.app"
  mv "$APP/Contents/Frameworks/$OLD.app" "$H"
  mv "$H/Contents/MacOS/$OLD" "$H/Contents/MacOS/$NEW"
  plutil -replace CFBundleExecutable -string "$NEW" "$H/Contents/Info.plist"
  plutil -replace CFBundleName -string "$NEW" "$H/Contents/Info.plist"
  plutil -replace CFBundleDisplayName -string "$NEW" "$H/Contents/Info.plist" 2>/dev/null || true
done

# Signing. With a profile: your team's identity, the profile inside the app, and the keychain
# group for passkeys. Otherwise ad hoc (changing the bundle breaks Electron's own signature, and
# macOS on Apple Silicon won't run it unsigned).
PROFILE=${PYLON_PROFILE:-$ROOT/.signing/Pylon.provisionprofile}
[[ -n ${PYLON_ADHOC:-} || -n ${PYLON_DEVID:-} ]] && PROFILE=/nonexistent # a release: signed on the Mac it's installed on, or with Developer ID below
SIGNED=""
# A release for others (scripts/release.sh): PYLON_DEVID=<a "Developer ID Application" identity in
# the keychain>. Everything with code in it is signed from the inside out, with the hardened runtime
# notarization asks for, and what Electron needs under it (its JavaScript engine writes code as it
# runs; the microphone, for Talk to Pylon). PYLON_DEVID=- tries the same walk signed for this Mac only.
if [[ -n ${PYLON_DEVID:-} ]]; then
  plutil -replace CFBundleIdentifier -string "${PYLON_BUNDLE_ID:-dev.pylonapp.pylon}" "$P"
  plutil -replace NSMicrophoneUsageDescription -string "Pylon listens while you talk to it, and only then." "$P"
  cat > "$TMP/devid.entitlements" <<'ENT'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>com.apple.security.cs.allow-jit</key><true/>
  <key>com.apple.security.cs.allow-unsigned-executable-memory</key><true/>
  <key>com.apple.security.cs.disable-library-validation</key><true/>
  <key>com.apple.security.device.audio-input</key><true/>
</dict></plist>
ENT
  TS=--timestamp; [[ $PYLON_DEVID == - ]] && TS=--timestamp=none
  sign() { codesign --force --sign "$PYLON_DEVID" $TS --options runtime --entitlements "$TMP/devid.entitlements" "$1" || { echo "Couldn't sign $1." >&2; exit 1; }; }
  # A link to nothing (a package's command whose package isn't in the app) breaks the signature.
  find "$R/app/" -type l ! -exec test -e {} \; -delete 2>/dev/null || true
  # Loose code first (native modules, dylibs, helpers' programs), deepest first; then the bundles.
  find "$APP/Contents" -type f \( -name '*.dylib' -o -name '*.node' -o -perm +111 \) -print0 | while IFS= read -r -d '' f; do
    file -b "$f" | grep -q Mach-O && sign "$f"
  done
  find "$APP/Contents" -depth \( -name '*.framework' -o -name '*.app' \) -print0 | while IFS= read -r -d '' b; do sign "$b"; done
  sign "$APP"
  codesign --verify --deep --strict "$APP" || { echo "The signature doesn't hold." >&2; exit 1; }
  SIGNED="Developer ID ($PYLON_DEVID), hardened"
fi
if [[ -f $PROFILE ]]; then
  security cms -D -i "$PROFILE" > "$TMP/profile.plist" 2>/dev/null || { echo "Can't read $PROFILE." >&2; exit 1; }
  pval() { plutil -extract "$1" raw -o - "$TMP/profile.plist" 2>/dev/null || true; }
  TEAM=$(pval 'TeamIdentifier.0')
  APPID=$(pval 'Entitlements.com\.apple\.application-identifier')
  [[ -n $APPID ]] || APPID=$(pval 'Entitlements.application-identifier')
  EXPIRES=$(pval ExpirationDate)
  BUNDLE=${APPID#$TEAM.}
  if [[ -z $TEAM || -z $APPID || $BUNDLE == *'*'* ]]; then
    echo "The profile needs an explicit app ID (like $TEAM.com.you.pylon), not a wildcard." >&2; exit 1
  fi
  if [[ -n $EXPIRES ]] && (( $(date -j -u -f '%Y-%m-%dT%H:%M:%SZ' "$EXPIRES" +%s 2>/dev/null || echo 0) <= $(date +%s) )); then
    echo "The profile expired on $EXPIRES. Download a new one; until then the app is built without passkeys." >&2
  else
    # The certificate the profile names, if it is in the keychain.
    ID=""
    for i in 0 1 2 3 4 5 6 7 8 9; do
      plutil -extract "DeveloperCertificates.$i" raw -o - "$TMP/profile.plist" > "$TMP/cert.b64" 2>/dev/null || break
      SHA=$(base64 -D -i "$TMP/cert.b64" | shasum -a 1 | cut -d' ' -f1 | tr a-f A-F)
      if security find-identity -v -p codesigning | grep -q "$SHA"; then ID=$SHA; break; fi
    done
    if [[ -z $ID ]]; then
      echo "None of the profile's certificates is in your keychain; building without passkeys." >&2
    else
      GROUP="$TEAM.$BUNDLE.webauthn"
      plutil -replace CFBundleIdentifier -string "$BUNDLE" "$P"
      cp "$PROFILE" "$APP/Contents/embedded.provisionprofile"
      printf '{ "keychainAccessGroup": "%s" }\n' "$GROUP" > "$R/webauthn.json"
      {
        echo '<?xml version="1.0" encoding="UTF-8"?>'
        echo '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">'
        echo '<plist version="1.0"><dict>'
        echo "  <key>com.apple.application-identifier</key><string>$APPID</string>"
        echo "  <key>com.apple.developer.team-identifier</key><string>$TEAM</string>"
        echo "  <key>keychain-access-groups</key><array><string>$GROUP</string></array>"
        echo '</dict></plist>'
      } > "$TMP/app.entitlements"
      for h in "$APP"/Contents/Frameworks/*.app "$APP"/Contents/Frameworks/*.framework; do
        codesign --force --sign "$ID" --timestamp=none "$h" 2>/dev/null
      done
      codesign --force --sign "$ID" --timestamp=none --entitlements "$TMP/app.entitlements" "$APP" 2>/dev/null
      SIGNED="$TEAM ($BUNDLE), with passkeys; the profile expires $EXPIRES"
    fi
  fi
fi
if [[ -z $SIGNED ]]; then
  plutil -replace CFBundleIdentifier -string local.pylon.app "$P"
  codesign --force --deep --sign - "$APP" 2>/dev/null
fi

# Tell Finder and the Dock about the new icon.
touch "$APP"
/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$APP" >/dev/null 2>&1 || true

echo "Built $APP"
if [[ -n $SIGNED ]]; then echo "Signed by team $SIGNED."; else echo "Signed for this Mac only, without passkeys."; fi
echo "Open it from Finder or Spotlight (\"Pylon\"). To keep it in the Dock: right-click its icon › Options › Keep in Dock."
[[ -z $AGAIN ]] || echo "The one before was signed so it could send notifications. For this one: scripts/sign-app.sh swap"
