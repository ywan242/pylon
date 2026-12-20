// os and child_process: link.js names a Mac with them; the phone gives its own name.
module.exports = { hostname: () => 'Phone', execFileSync() { throw new Error('Not here'); } };
