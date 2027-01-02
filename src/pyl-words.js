'use strict';
// Every word pyl itself takes as a command (its other spellings too), so no app can take one as its
// own: pyl would run Pylon's command, never the app's. npm run check compares this list with the
// commands in src/pylon.js, so a new one can't be left out.
module.exports = new Set(`
  help list ls about guide version versions ping
  memo add connect remove rm web api ssh setup limit vault
  run run-start run-end call call-start
  ask show screen look browse image images sound tools skill skills crew
  agents tasks hooks hook watch on trigger triggers check-edits
  project projects product products changes workspaces access devices move remote email pylon
  app apps note notes file files sheet sheets calendar cal design designs dashboard dashboards
  video videos card cards cloud
`.trim().split(/\s+/));
