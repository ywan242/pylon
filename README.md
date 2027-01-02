# Pylon

A Mac app that lets coding agents (Claude Code, Codex) use your websites, APIs and servers without
ever seeing a password. Agents run one command, `pyl`; Pylon keeps the sign-ins, sessions and
tokens, and asks you when a person is needed: a sign-in, a code, an approval.

```
$ pyl list
connection             kind state           name
shop-admin             web  ready           Shop admin · https://admin.example.com/
shop-api               api  ready           Shop API · https://api.example.com/v2
prod-web-1             ssh  needs the user  prod-web-1 · deploy@10.0.4.21

$ pyl memo shop-api                     # read first: what to know, functions, pitfalls
$ pyl api shop-api GET /orders?since=yesterday
$ pyl web shop-admin open /orders
$ pyl web shop-admin click "Export"
$ pyl ssh prod-web-1 -- df -h /
```

## Install

```bash
curl -fsSL https://raw.githubusercontent.com/ywan242/pylon/main/install.sh | sh
```

It puts Pylon in `~/Applications` and opens it; from then on it updates itself. Apple silicon
Macs only. Tasks need [Claude Code](https://claude.com/claude-code) or
[Codex](https://github.com/openai/codex), signed in with your own subscription (Settings › Agents).

## What's in it

- **Connections**: a website, an API (token, header, basic auth or an AWS key) or an SSH host. You
  sign in once, in Pylon; agents use the session. A connection's **memo** holds what agents learnt
  about it (where things are, ways that worked, pitfalls), so the next task starts from there.
- **Tasks**: ask for something and an agent does it, with the page it works in beside the
  conversation. You sign in or approve there when it needs you. Tasks can also run on a schedule or
  when something happens.
- **Apps** built in, which agents use like any connection: **Files** (your documents, sorted and
  searchable), **Notes**, **Calendar** and **Sheets**.
- **The vault**: passwords, tokens, SSH keys and passkeys, encrypted with a key in your Keychain.
  Agents can put a secret in (you approve it) but never read one out.

## Approval

Each task has a mode, picked under its box: **Auto** (goes ahead), **Ask before risky steps**
(delete, pay, refund, send, sudo, changes on production servers) or **Ask before changes**
(anything that clicks, writes or sends). Settings › Approval has the mode new agents start in. A
connection can ask before more, never less. Sign-ins are always yours; the vault, adding or
removing a connection and triggers always ask. While a question waits, the command waits.

## Using `pyl` from your own agent

Settings › Command line puts `pyl` on your PATH and has a paragraph to paste into `CLAUDE.md` or
`AGENTS.md`. `pyl help` is a short map of the commands; `pyl <area> help` (`pyl web help`, `pyl run help`…) has the details. `PYL_AGENT` names the agent in approvals and the log.

## Safety

- Pylon's local server listens on `127.0.0.1` only, needs a token, and turns away requests from
  web pages.
- Tasks run Claude Code in macOS's sandbox: commands can't read Pylon's data (the vault, cookies,
  settings), write only in the task's folder, the connection folders and temp, and reach Pylon only
  through `pyl`'s own socket. Codex runs in its sandbox.
- Tokens are added to requests and blanked out of responses; website sessions are cookies in
  Pylon's own browser profile; SSH goes over a control socket only you can open.
- Every `pyl` command is logged (Settings › Activity), with who ran it.
- Once a day Pylon sends a report of counts and failures: no names, contents or addresses. See it, or
  turn it off, under Settings › Privacy.

## Develop

```bash
npm install
npm start                                   # or: npm run dev (adds a /dev endpoint for testing)
PYLON_DATA_DIR=/tmp/pyl-test npm run dev   # a second Pylon with its own data
npm run check                               # every script reads, and no name in them is missing
npm run app                                 # ~/Applications/Pylon.app, running this checkout
scripts/sign-app.sh swap                    # signed with your Developer ID, so macOS shows its notifications
```

**Releasing**: bump `version` in `package.json`, commit and push, then `scripts/release.sh --publish`.
It builds `Pylon-mac-arm64.tar.xz` from the committed code and publishes it as a GitHub release,
which `install.sh` and installed copies pick up. The app isn't signed by Apple: downloaded with
`curl` it isn't held back by macOS, and `install.sh` signs it for the Mac it's installed on.
Touch ID passkeys kept by macOS need a paid Apple Developer profile in `.signing/` (see
`scripts/make-app.sh`); without one Pylon keeps its own passkeys in the vault.

Layout: `src/` is the app (`main.js` starts it, its pieces `*-main.js` do the work: [docs/MAIN.md](docs/MAIN.md); `pylon.js` every `pyl` command,
`connections.js` connections and memos, the apps in `files.js`, `notes.js`, `calendar.js`,
`sheets.js`), `ui/` its pages, `bin/pyl` the command line. Pages beside a task follow
[docs/PANEL.md](docs/PANEL.md).
