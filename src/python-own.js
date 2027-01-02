'use strict';
// How Pylon starts a script in Python with a connection open to it (a tile, a watch, a mail function, pyl run): what follows
// python3 on the command line. In the packages folder of the user (pip install --user) Python runs by itself, before any
// script, a usercustomize.py and what a .pth there says: an agent that may write there would run with that connection.
// So that folder is off (-s), and put at the end of sys.path by hand, where only what the script imports itself is run.
// The script notices nothing else: its arguments, its name, __main__, its own folder first. Two things differ: a package
// that's found through a .pth (pip install -e) isn't there, and one that Python itself has too is Python's.
// In a virtual environment it's there only where Python itself would have it: one made with --system-site-packages.
// (A Python the script starts is its own doing, and begins as ever.)
const BEGIN = `
def begin():
    import os, site, sys
    del sys.argv[0]
    f = sys.argv[0]
    if sys.path and sys.path[0] == '':
        sys.path[0] = os.path.dirname(os.path.realpath(f))
    if sys.base_prefix in site.PREFIXES:
        own = site.getusersitepackages()
        if own and os.path.isdir(own) and own not in sys.path:
            sys.path.append(own)
    f = os.path.abspath(f)
    g = sys.modules['__main__'].__dict__
    del g['begin']
    g.update(__file__=f, __cached__=None, __loader__=sys.modules['_frozen_importlib_external'].SourceFileLoader('__main__', f))
    with open(f, 'rb') as h:
        text = h.read()
    exec(compile(text, f, 'exec', dont_inherit=True), g)
begin()
`.trim();
const own = (file, args) => ['-s', '-c', BEGIN, file, ...(args || [])];
module.exports = { own };
