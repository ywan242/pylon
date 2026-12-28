# The window Pylon.dmg opens in, for dmgbuild (scripts/release.sh). Drawn by Design: "Opening Pylon.dmg".
# One way to install: a double-click, which puts Pylon in Applications (src/place.js). No Applications folder to drag it to beside it.
import os
here = defines['here']
files = [defines['app']]
format = 'ULFO'
filesystem = 'HFS+'
background = os.path.join(here, 'background.tiff')
window_rect = ((200, 160), (480, 320 + 28))  # 28: its title bar
default_view = 'icon-view'
show_toolbar = show_sidebar = show_pathbar = show_status_bar = show_tab_view = False
arrange_by = None
icon_size = 128
text_size = 13
label_pos = 'bottom'
icon_locations = {'Pylon.app': (240, 172)}
