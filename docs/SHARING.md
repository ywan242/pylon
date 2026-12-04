# Sharing

One mechanism for every app. An app says what it can share and how to read and write one of its
things; Pylon does the rest: the Share card, the link and its key, the relay, the card the other
person accepts, who's here, the "· Alex's" marks, and keeping every copy the same.

## An app's part

```js
share.register('sheets', {
  label: 'Sheet',                                  // what one is called
  title: (ws, item) => 'Q4 budget',
  exists: (ws, item) => true,
  read: async (ws, item) => ({ key: value, … }),   // the thing as named values
  write: async (ws, item, values, by) => {},       // make it so; by: "Ben · Codex"
  create: async (ws, title, values, by) => item,   // a new one, for whoever accepts
});
// …and when one of its things changes here:
share.changed('sheets', ws, item, by);
```

Sheets' values are each sheet's layout and each cell; Notes' is its text. Pick values so two
people's changes rarely touch the same one: when they do, the later change wins on both sides.

An app that shares also honours `share.lockOf(app, ws, item)` (shared with you to view) and shows
`share.badge(app, ws, item)` in its list. Its page opens the card with `sharePop(button, app, ref)`.

## How it works

- A link is `<relay>/s/<id>#<key>[.<write>]`. The key never leaves the `#` part, so the relay only
  ever sees sealed (AES-256-GCM) changes. A view link has no write token, and the relay refuses its
  changes.
- Each side keeps a full copy and a log position; changes made offline wait and go when it's back.
- Opening a link in Pylon (or `pylon://share?u=…` from another browser, or Settings → Sharing →
  Paste link) shows one card: Add, or Not now.

## The relay

`relay/server.js`: plain Node, no packages. `PORT=8787 RELAY_DIR=/var/lib/pylon-relay node
relay/server.js`, behind HTTPS. Set its address in Settings → Sharing (or `PYLON_RELAY` for a test
copy).
