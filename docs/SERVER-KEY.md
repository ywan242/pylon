# The key of a Pylon on a server: `src/key-place.js`

A server has no Keychain. systemd keeps the key encrypted (`/etc/credstore.encrypted/vault-key`, with one only root
reads) and gives it to Pylon's service at each start, in `/run/credentials/…`, closed to agents by the sandbox. So Pylon
starts by itself after a restart, and a copy of the data folder alone opens nothing. Without the key Pylon doesn't
start, and its log says why.

    head -c 32 /dev/urandom | systemd-creds encrypt --name=vault-key - /etc/credstore.encrypted/vault-key
    # in the service:  LoadCredentialEncrypted=vault-key

What's sealed begins with which key it was, so another server's is told from a broken file.
Not sealed with it: websites' cookies. Chromium on Linux has no Keychain either and writes them with a password anyone
knows, so they're protected by the folder being closed, and by the disk's encryption.
Whoever is root on the server can get the key, so we could: say so to customers.
