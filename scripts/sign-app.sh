#!/bin/zsh
# Signs the Pylon.app made by make-app.sh with this Mac's Apple Developer certificate ("Developer ID
# Application"), so macOS lets it send notifications. It stays the same app: its name, identifier, icon,
# data, and the source it runs, so updates come as before.
#
#   scripts/sign-app.sh swap     → makes the signed app, checks it, and puts it in place when you next
#                                  quit Pylon (within an hour), then opens it
#   scripts/sign-app.sh make     → only makes and checks it
#   scripts/sign-app.sh undo     → closes Pylon, puts the app from before back, and opens it
#   scripts/sign-app.sh status   → which one is in place, and what the last swap did
#
# Run it in your own terminal: the certificate is in your Keychain, and macOS asks before it's used.
#
# - Its link to the source led out of the app, which a signature doesn't allow (codesign --strict:
#   "invalid destination for symbolic link"). Now Resources/app leads to a folder in the app, whose
#   start.js runs the source. It stays a link: by that Pylon knows it runs from its source, and doesn't
#   replace itself with a released build (src/updater.js, src/place.js).
# - Not the hardened runtime, which only Apple's notary asks for: under it, macOS would refuse what this app
#   may do now (the camera for a website, Apple events from an agent's command).
# - The key to the vault is in the Keychain, for the app that made it. macOS asks once whether the signed one
#   may use it: that's asked before anything is swapped, and without a yes nothing is. After a no,
#   Chromium makes no new key (only when there is none), and Pylon writes nothing it can't seal.
# - The app from before is kept, in a hidden folder beside it. If the signed one isn't up in 90 seconds, it's put back.
# - It waits for a quit, not for an update's restart: an update that isn't up at its second start is taken back
#   (src/boot.js), and putting the old app back would be that second start.
# After make-app.sh (a new Electron) the app is signed for this Mac only again: run this once more.
#
# For a try on another app: PYLON_APP=<its path>, PYLON_KEY_NAME=<its name in the Keychain>,
# PYLON_SIGN_ID=<another identity; - signs for this Mac only>.
set -euo pipefail

APP=${PYLON_APP:-$HOME/Applications/Pylon.app}
APP=${APP:A}
KEY_NAME=${PYLON_KEY_NAME:-Browser} # (app.setName in src/main.js)
NAME=${APP:t:r}
KEEP="${APP:h}/.$NAME signed" # beside it: the same disk, so a swap is two renames
NEW="$KEEP/new/$NAME.app" OLD="$KEEP/before/$NAME.app" LOG="$KEEP/log.txt"
HOURS=1 UP_SECONDS=${PYLON_UP_SECONDS:-90}
LSREG=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister

die() { echo "$1" >&2; exit 1; }
note() { print -r -- "$(date '+%Y-%m-%d %H:%M:%S') $1" >> "$LOG"; }
exe() { plutil -extract CFBundleExecutable raw -o - "$1/Contents/Info.plist"; }
team() { codesign -dv --verbose=2 "$1" 2>&1 | sed -n 's/^TeamIdentifier=//p'; }
build() { codesign -dv --verbose=4 "$1" 2>&1 | sed -n 's/^CDHash=//p'; }
# (Read whole, then compared: grep -q leaves at its first match, codesign fails on the closed pipe, and pipefail makes that a no.)
devid() { local s=$(codesign -dv --verbose=2 "$1" 2>&1); [[ $s == *$'\n'"Authority=Developer ID Application"* ]]; }

# (Ended just between a swap's two renames, there's no app but the one kept: undo puts it back.)
if [[ -d $APP ]]; then EXE=$(exe "$APP")
elif [[ -d $OLD && ${1:-} == (undo|--back|status) ]]; then EXE=$(exe "$OLD")
elif [[ -d $OLD ]]; then die "No app at $APP, but the one from before is kept. To put it back: zsh ${ZSH_ARGZERO:A} undo"
else die "No app at $APP. Make it first: npm run app"; fi

make() {
  local id=${PYLON_SIGN_ID:-} src stamp=--timestamp
  if [[ -z $id ]]; then
    # By its number: two certificates may have the same name.
    id=$(security find-identity -v -p codesigning | awk '/"Developer ID Application: / && !n++ { print $2 }')
    [[ -n $id ]] || die 'There is no "Developer ID Application" certificate in your Keychain. Nothing was changed.'
  fi
  [[ $id == - ]] && stamp=--timestamp=none
  # The source it runs: where its link leads, or, signed before, what its start.js says.
  local r="$APP/Contents/Resources"
  [[ -L $r/app ]] || die "$APP doesn't run from its source: a released Pylon is signed already. Nothing was changed."
  if [[ -f $r/source/root.json ]]; then src=$(plutil -extract root raw -o - "$r/source/root.json"); else src=${r:A}/app; src=${src:A}; fi
  [[ -f $src/package.json && $src != *[\"\\]* ]] || die "No source at $src. Nothing was changed."

  echo "Making the signed app…"
  rm -rf "$KEEP/new"; mkdir -p "$KEEP/new"; chmod 700 "$KEEP"
  build "$APP" > "$KEEP/from"
  ditto "$APP" "$NEW"
  r="$NEW/Contents/Resources"
  rm -rf "$r/app" "$r/source"; mkdir "$r/source"; ln -s source "$r/app"
  # (its name and version as the source's: Electron, src/place.js read them here)
  printf '{ "name": "%s", "version": "%s", "main": "start.js" }\n' "$(plutil -extract name raw -o - "$src/package.json")" "$(plutil -extract version raw -o - "$src/package.json")" > "$r/source/package.json"
  printf '{ "root": "%s", "key": "%s", "keep": "%s" }\n' "$src" "$KEY_NAME" "$KEEP" > "$r/source/root.json"
  # Google's answer to "Continue with Google" comes as a link of its client's own, which an app made before hasn't (as in make-app.sh).
  local google=$(plutil -extract googleClient raw -o - "$src/package.json" 2>/dev/null || true)
  [[ ! $google =~ '^[a-z0-9-]+[.]apps[.]googleusercontent[.]com$' ]] || plutil -replace CFBundleURLTypes -json "[{\"CFBundleURLName\":\"Google sign-in\",\"CFBundleTypeRole\":\"Editor\",\"CFBundleURLSchemes\":[\"com.googleusercontent.apps.${google%%.*}\"]}]" "$NEW/Contents/Info.plist"
  cat > "$r/source/start.js" <<'JS'
'use strict';
// Runs Pylon from its source (root.json), as the link that was here did. Made by scripts/sign-app.sh.
const { app } = require('electron');
const fs = require('fs');
const path = require('path');
const { root, key, keep } = require('./root.json');
const asked = process.env.PYLON_KEY_CHECK;
if (asked) {
  // May this app use the key to the vault? Only yes or no: nothing is opened with it.
  delete process.env.PYLON_KEY_CHECK;
  app.setName(key);
  app.setPath('userData', asked + '.data');
  app.setActivationPolicy('accessory');
  app.whenReady().then(() => {
    let ok = false;
    try { ok = require('electron').safeStorage.isEncryptionAvailable(); } catch (e) { /* no */ }
    fs.writeFileSync(asked, ok ? 'yes' : 'no');
    app.exit(0);
  });
} else {
  const me = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  app.setVersion(me.version);
  app.setAppPath(root);
  require(path.join(root, me.main));
  // Just swapped in: says when it's been up a while with a window open, or the app from before is put back.
  const starting = path.join(keep, 'starting');
  if (fs.existsSync(starting)) app.whenReady().then(() => {
    const since = Date.now();
    const t = setInterval(() => {
      if (Date.now() - since < 8000 || !require('electron').BaseWindow.getAllWindows().length) return;
      clearInterval(t);
      try { fs.renameSync(starting, path.join(keep, 'up')); } catch (e) { /* no one waits */ }
    }, 1000);
  });
}
JS
  # From the inside out: loose code, then the helpers and frameworks, then the app.
  echo "Signing it. If macOS asks for your Keychain for codesign: Always Allow."
  sign() { codesign --force --sign "$id" $stamp "$1" 2> "$KEEP/codesign.txt" || { cat "$KEEP/codesign.txt" >&2; rm -rf "$KEEP/new"; die "Couldn't sign ${1#$KEEP/new/}. Nothing was changed."; }; }
  local f
  find "$NEW/Contents" -type f \( -name '*.dylib' -o -name '*.node' -o -perm +111 \) -print0 | while IFS= read -r -d '' f; do
    [[ $f == "$NEW/Contents/MacOS/"* ]] || [[ $(file -b "$f") != *Mach-O* ]] || sign "$f"
  done
  find "$NEW/Contents" -depth \( -name '*.framework' -o -name '*.app' \) -print0 | while IFS= read -r -d '' f; do sign "$f"; done
  sign "$NEW"
  rm -f "$KEEP/codesign.txt"
  codesign --verify --deep --strict "$NEW" || { rm -rf "$KEEP/new"; die "The signature doesn't hold. Nothing was changed."; }
  [[ $id == - ]] || devid "$NEW" || { rm -rf "$KEEP/new"; die "It isn't signed with a Developer ID. Nothing was changed."; }
  [[ $(plutil -extract CFBundleIdentifier raw -o - "$NEW/Contents/Info.plist") == $(plutil -extract CFBundleIdentifier raw -o - "$APP/Contents/Info.plist") ]] || die "Its identifier changed. Nothing was swapped."
  echo "Signed (team $(team "$NEW")), and the signature holds."
}

# The key's question, while Pylon is still open and nothing has changed.
key_check() {
  local out="$KEEP/key" pid i
  rm -rf "$out" "$out.data"
  echo "macOS may ask whether $NAME may use \"$KEY_NAME Safe Storage\", the key to your sign-ins. Your Mac's password, then Always Allow."
  env -u ELECTRON_RUN_AS_NODE PYLON_KEY_CHECK="$out" "$NEW/Contents/MacOS/$EXE" >/dev/null 2>&1 & pid=$!
  for ((i = 0; i < 3000; i++)); do [[ -s $out ]] && break; kill -0 $pid 2>/dev/null || break; sleep 0.1; done
  sleep 0.3; kill $pid 2>/dev/null || true; wait $pid 2>/dev/null || true
  local said=$(cat "$out" 2>/dev/null || true)
  rm -rf "$out" "$out.data"
  [[ $said == yes ]] && { echo "It may use the key."; return 0; }
  [[ $said == no ]] && die "It may not use the key, so nothing was changed. Run this again to be asked again."
  die "The signed app didn't start for the question about the key, so nothing was changed."
}

# The app's own process: not its helpers, nor what it runs with its own program (a script, by its path).
running() { ps -axo pid=,command= | awk -v e="$APP/Contents/MacOS/$EXE" '{ p = $1; sub(/^ *[0-9]+ /, ""); if (index($0, e) == 1) { r = substr($0, length(e) + 1); if (r == "" || (r ~ /^ / && r !~ /^ (-r |-e |\/|--check|--permission|--max-old|--type=)/)) print p } }'; }
# Electron's helper that opens the app again once it has closed (after an update).
reopener() { ps -axo pid=,command= | awk -v e="$APP/Contents/" '{ p = $1; sub(/^ *[0-9]+ /, ""); if (index($0, e) == 1 && index($0, " --type=relauncher ")) print p }'; }

# $1 in place, what was there to $2. Two renames; the second failing takes the first back.
put() {
  local had="" ok=1
  mkdir -p "${2:h}"; rm -rf "$2"
  trap '' TERM HUP INT # (not ended between the two)
  if [[ -d $APP ]]; then mv "$APP" "$2" && had=1 || ok=""; fi
  [[ -z $ok ]] || mv "$1" "$APP" || { ok=""; [[ -z $had ]] || mv "$2" "$APP"; }
  trap - TERM HUP INT
  [[ -n $ok ]] || return 1
  "$LSREG" -u "$2" >/dev/null 2>&1 || true
  "$LSREG" -f "$APP" >/dev/null 2>&1 || true
}

# Waits until Pylon has been quit: closed, with nothing about to open it again (an update), for two seconds.
until_closed() {
  local end=$((SECONDS + HOURS * 3600)) quiet=0
  while (( SECONDS < end )); do
    if [[ -z $(running) && -z $(reopener) ]]; then (( ++quiet > 10 )) && return 0; else quiet=0; fi
    sleep 0.2
  done
  return 1
}
# (`open` hands on what this terminal has set, and Pylon isn't to begin with an agent's or a terminal's settings)
start() { env -i HOME="$HOME" USER="${USER:-}" LOGNAME="${LOGNAME:-}" SHELL="${SHELL:-/bin/zsh}" TMPDIR="${TMPDIR:-/tmp}" PATH="$PATH" open "$APP"; }

wait_swap() {
  : > "$LOG"; rm -f "$KEEP/up" "$KEEP/starting"
  note "Waiting for $NAME to be quit."
  until_closed || { note "$NAME wasn't quit within the hour: nothing was changed."; return 0; }
  [[ $(build "$APP") == "$(cat "$KEEP/from" 2>/dev/null)" ]] || { note "$NAME.app was made anew meanwhile: nothing was changed. Run this again."; start || true; return 0; }
  touch "$KEEP/starting"
  put "$NEW" "$OLD" || { rm -f "$KEEP/starting"; note "Couldn't swap: the app from before is in its place."; start || true; return 0; }
  note "Swapped. Opening the signed one."
  start || note "macOS didn't open it."
  local i p
  for ((i = 0; i < UP_SECONDS * 5; i++)); do [[ -e $KEEP/up ]] && { rm -f "$KEEP/up"; note "Up: the signed $NAME is in use."; return 0; }; sleep 0.2; done
  note "It wasn't up in $UP_SECONDS seconds: putting the app from before back."
  rm -f "$KEEP/starting"
  for p in $(running); do kill $p 2>/dev/null || true; done
  for ((i = 0; i < 50; i++)); do [[ -n $(running) ]] || break; sleep 0.2; done
  for p in $(running); do kill -9 $p 2>/dev/null || true; done
  put "$OLD" "$KEEP/failed/$NAME.app" && note "The app from before is back." || note "Couldn't put it back. It's at $OLD."
  start || true
}

wait_undo() {
  : > "$LOG"
  local p i
  for p in $(running); do kill $p 2>/dev/null || true; done # (Electron quits as from its menu)
  for ((i = 0; i < 300; i++)); do [[ -n $(running) ]] || break; sleep 0.1; done
  [[ -z $(running) ]] || { note "$NAME didn't close, so nothing was changed. Quit it and run this again."; return 0; }
  put "$OLD" "$NEW" && note "The app from before is back." || note "Couldn't put it back: nothing was changed."
  start || true
}

# One waits at a time: one from before stops.
stop_waiting() {
  local p=$(cat "$KEEP/waiting" 2>/dev/null || true)
  [[ -n $p ]] && ps -axo pid=,command= | awk -v p="$p" '$1 == p && /sign-app\.sh --/ { f = 1 } END { exit !f }' && kill $p 2>/dev/null || true
  rm -f "$KEEP/waiting"
}

# On its own, away from this terminal: that may be Pylon's, and closes with it.
alone() { PYLON_APP="$APP" PYLON_KEY_NAME="$KEY_NAME" /usr/bin/perl -MPOSIX -e 'exit if fork; POSIX::setsid(); exec @ARGV' /bin/zsh "${ZSH_ARGZERO:A}" "$1" </dev/null >/dev/null 2>&1; }

case ${1:-} in
  make) stop_waiting; make ;;
  swap)
    ! devid "$APP" || die "It's signed with a Developer ID already."
    stop_waiting; make; key_check; alone --wait
    echo "Ready. Quit $NAME within the hour (Command-Q): the signed one goes in and opens by itself."
    echo "To go back later: zsh ${ZSH_ARGZERO:A} undo" ;;
  undo)
    [[ -d $OLD ]] || die "There's no app from before to go back to."
    [[ ! -d $APP || -f $APP/Contents/Resources/source/start.js ]] || die "The app in place isn't one this made, so there's nothing to take back."
    stop_waiting
    echo "$NAME closes, and the app from before opens."; alone --back ;;
  status)
    if [[ ! -d $APP ]]; then echo "There's no app at $APP. To put the one from before back: zsh ${ZSH_ARGZERO:A} undo"
    elif devid "$APP"; then echo "$APP is signed with a Developer ID (team $(team "$APP"))."; else echo "$APP is signed for this Mac only."; fi
    [[ -d $OLD ]] && echo "The app from before is kept."
    [[ ! -s $LOG ]] || cat "$LOG" ;;
  --wait) echo $$ > "$KEEP/waiting"; wait_swap; rm -f "$KEEP/waiting" ;;
  --back) echo $$ > "$KEEP/waiting"; wait_undo; rm -f "$KEEP/waiting" ;;
  *) sed -n '6,11p' "${ZSH_ARGZERO:A}" | sed 's/^# *//'; exit 1 ;;
esac
