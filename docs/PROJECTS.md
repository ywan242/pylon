# Projects

A project is a place, not someone: its Resources, its versions and the agents working on it. It has
no conversation and nothing answers in its name. The user talks to agents, as everywhere.

## Where it is

`~/Pylon/<workspace>/Projects/<Name>/`
- `Resources/`: what the user and the agents keep for it: briefs, logos, texts, prices.
- `Code/`: what they're building. Pylon saves it as a version when an agent's turn changed it.

`projects.json` in Pylon's data folder lists them ({ id, ws, name, dir, created, archived }), and the
versions' own data is there too, out of the agents' reach (src/projects.js). An agent is on a project
through its task's `project`; the agents under it are on it with it (projectOf in src/main.js).

## Who can read it

The agents on it. Any other agent, in the same workspace too, is refused, as with another workspace's
folder. Agents reach their peers, their lead and those under them (near in src/pylon.js).

## Files: one way to all of them

`pyl files` shows the project's `Resources/` first, then the workspace's `Shared/`; when both have an
answer, the project's holds. Agents are told each turn what's new in either, what others changed in
Code, and who is at work now. Drafts stay in the agent's own folder. Secrets are never files.

## Versions

`pyl versions`, and the project's page. Each says who made it and what for (the first words of the
answer). Going back saves what's there first and adds a version, so nothing is lost. It waits until
nobody else is working on the project. Git does it (src/git.js: the Mac's, or the one in Pylon);
files like .env are left out.

## On screen

- Left panel: a box icon and a name, its agents under it. Drag an agent onto it to put it on the
  project, files onto it to add them.
- The page (ui/pages/project.html): Resources, Versions, Agents.
- Archiving takes its agents with it; Settings › Archived brings both back.

## Not yet

- Each agent its own copy of Code, joined by Pylon. Now two agents may change Code at once: they're
  told who else is at work, nothing more.
- Finding files by what they mean.
