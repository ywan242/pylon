# A machine rented from Pylon Cloud

Somebody orders a Pylon in the cloud, and a plain Ubuntu becomes it by itself. Cloud (the service that rents it out) gives the
machine one line; root runs it at the first start:

    curl … <Cloud>/v1/machine/pylon-root, its sum checked, then: pylon-root join <Cloud> <code>

`join` sets everything up as on any server (SERVER-SETUP.md), and root's daemon (server/daemon, pylon-daemon.service) takes up the
talk with Cloud. It only calls out: no port is open, there's no password, and nobody signs in there. On a server of one's own
there's no /etc/pylon-cloud.json, and the daemon never starts.

- **The code** is good once, for an hour. The daemon trades it for its number with a key made on the machine, and takes it out of
  /etc/pylon-cloud.json. Every call is signed with that key; every order is signed by Cloud, and read only if it's for this
  machine, in time, and on the daemon's own list (`orders` in main.js). None carries a command, an address or a version.
- **What it says** (look.js), each minute and within seconds of a change: numbers and fixed words. Never a name of an agent, a
  project, a file, a site or a device. What's in Pylon's folder is read as Pylon's user.
- **The first link** is sealed to the key the buyer's Pylon made with the order. Cloud passes it on and can't read it. Once a
  device has connected no link goes out again, whoever asks: otherwise Cloud could let itself in.
- **Its name** is the one it was ordered under (`name` in join's answer). Pylon goes by it everywhere (src/own-name.js), as the
  machine itself is called after its address. It's in nothing the machine says to Cloud. One that joined before its name was kept
  has none and goes by its address; on the Mac that ordered it, it has the ordered name all the same.
- `device` starts the fee, so it's true only once one has connected to this very machine.

**One that begins with a kept copy** (`from` in join's answer) says `needs_key` and makes no backup until it has it
(/var/lib/pylon-daemon/waits). The user's Pylon seals the backup's key to this machine; the order `key` carries it. Sealed with it
is the machine's number, so a key meant for another is refused. restore.sh puts the copy in place, in a service of its own, and
the key goes in by its input. Whoever gave the key and isn't one of the Pylon's devices sends a public key along (`to`), and gets
one link, within a day, though devices are known (/opt/pylon/cloud.json tells Pylon, src/on-server.js).

Files: /etc/pylon-cloud.json (Cloud's address), /var/lib/pylon-daemon/state.json (its keys, what it did; root's only),
/opt/pylon/cloud.json (its number and its name, for Pylon). `pylon-root storage` asks Cloud where backups go; the answer holds keys, is good
until the time in it (`until`; an hour at AWS) and is never written to the disk. What it says: journalctl -u pylon-daemon.
