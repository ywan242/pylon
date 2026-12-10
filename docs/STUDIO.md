# Studio: 3D models agents build, and renders that look finished

A proposed design, December 2026. Not built yet. It comes from a prototype (a brick holiday tree,
a showcase renderer, a glass sphere) built and tuned over a dozen rounds of render, look and fix.

Studio is a Pylon app for 3D. An agent builds a model as code (or imports one), dresses it with
materials, and shows it under a **Setting**: the lighting, background, ground, glow, camera and
finish around it. The agent looks at its own renders from many angles and keeps fixing the model
or the Setting until it looks right.

**The person only says what they want.** "A brick holiday tree with warm lights", "this mug in
brushed steel", "make the star glass". They can add a picture or a model file. The agent makes the
model, picks the best materials and Setting for it, and keeps rendering and fixing until it looks
right. The person sees the object, spins it, and asks for changes. They never pick materials, tune
lights or watch the agent's rounds; that's the agent's own process.

## What it's for

- **Products:** a mug, a speaker, a lamp; built from shapes or imported, shown like a catalog shot.
- **Mini worlds and rooms:** a diorama, a bedroom, a shop front.
- **Figures:** characters and toys.
- **Bricks:** models built from bricks and plates, like a holiday tree or a lighthouse.
- **Hero shots and motion:** a still for a landing page, or a short loop such as a glass sphere
  catching a moving light, saved as a video.
- **Matching a look:** "make it look like this picture": the agent changes the Setting (and the
  model if needed) until the render matches.

## Parts

| Part | What it is | Where it lives |
| --- | --- | --- |
| **Project** | one thing being made: its model, its Setting, its views and shots | `data/projects/<id>/` |
| **Model** | code that builds the object with a kit, or an imported file | `model.js`, or `assets/` + `model.json` |
| **Kit** | building blocks the model's code calls: bricks, shapes, parts | bundled with the app |
| **Material** | how a surface looks: plastic, oak, brushed steel, linen, glass | a library bundled with the app; overrides in the model |
| **Setting** | everything around the model | `data/settings/<name>.json` (built-in ones read-only) |
| **View** | a saved camera: angle, height, lens, framing | `views.json` in the project |
| **Shot** | a picture or video made from a view | `data/projects/<id>/shots/` |
| **Change** | a request on one part: where it points (part name and a point on the model), what was asked, its thread | `changes.json` |
| **Version** | the object after each change, so Undo can go back | `versions/<n>/` |
| **Round** | one pass of the agent's render, look and fix; its own notes, not shown | `rounds/<n>.json` + pictures |

The model never says how it's lit, and a Setting never says what's in it. So any model works under
any Setting.

### The model is code

A model is a short JavaScript file that calls a kit. Code is what agents write best: each fix is a
small edit, and the model rebuilds in about a tenth of a second.

```js
export function build(k) {
  k.cylinder(0, 0, 0, 9.6, 1.5, 'red');                      // a round base
  const tip = k.branch(0, 14, 0, angle, 5, 2, 0.5, 'green');  // a drooping branch with a sloped tip
  k.bauble(tip.x, tip.y, tip.z, 0.6, 'gold', { metal: true });
  k.bulb(x, y, z, angle, 'transYellow');                      // glows, and lights what's near it
  part.material('wood/oak', { tint: '#8a5a3a', scale: 2 });
  part.decal('label.png', { side: 'front' });
}
```

- **Units are real.** The brick kit's unit is one stud (8 mm), with heights in plates. Real
  proportions kept the prototype in scale and gave the agent words for its fixes.
- **Kits at first:** bricks (bricks, plates, tiles, studs, branches, leaves, bulbs, baubles, canes,
  snowflakes, bows, stars), and shapes (boxes, cylinders, spheres, lathes, tubes, and cutting and
  joining solids with manifold-3d, which made the figure and the mug).
- **Parts say what they are, not how bright:** glowing, metal, glass. The Setting decides how
  strongly each shows.
- **Imports:** glTF/GLB first (most 3D files come as it), then LDraw for brick models. An imported
  model keeps its own textures; the agent can still swap materials by part name.

### Materials

The app ships a library; models pick by name and can adjust. Models bring their own pictures
(a label, a print, a poster).

- **Library:** plastics (brick, matte, soft-touch, see-through, pearl), metals (brushed, polished,
  brass, gold, chrome), woods, fabrics, stone and concrete, glass and water, paints and glazes,
  ground (grass, sand, snow). Starter textures from CC0 libraries (ambientCG, Poly Haven).
- **Adjusting:** tint, scale, rotation, gloss, wear. Small overrides, not copies.
- **Named and versioned,** so improving the library improves every model that uses it.
- **Later:** a photo of a surface becomes a repeating material.

### The Setting

| Group | What it holds |
| --- | --- |
| Lighting | studio panels (top, key, fill, rims, bounce) with brightness and tint; ambient strength; the main light's direction, brightness, color and shadow softness |
| Background | a gradient (center, edge), light beams, bokeh dots; or a picture or panorama |
| Ground | the soft shadow and the contact shadow; a floor reflection (strength, blur, fade); an optional floor or stage |
| Glow | how bright glowing parts are; bloom; light spill from glowing parts (reach, strength, color) |
| Hidden lights | lights only glass and reflections see, such as a strip behind a glass sphere |
| Camera | lens, height, framing, depth of field; spin and zoom limits; a slow auto-turn |
| Finish | exposure, tone curve, contrast, saturation, vignette, warmth |
| Motion | for videos: what moves (the camera orbits, a light sweeps, the model turns), how far, how long, looping |

Built in: **Studio white**, **Warm glow**, **Dark studio**, then Daylight, Night, Showroom and
**Glass on black**. A person or agent saves a changed one under a new name.

```json
{
  "name": "Warm glow",
  "lighting": { "ambient": 0.65, "panels": { "top": 4, "key": [6, "#ffd2a0"], "rim": [3.2, "#ffc890"] },
                "keyLight": { "intensity": 3, "from": [3, 5, -1.5], "color": "#ffd6a8", "softness": 14 } },
  "background": { "center": "#8a8590", "edge": "#4a4650", "beams": [0.45, "#ffd9a8"], "bokeh": [0.45, "#ffc987"] },
  "ground": { "shadow": 0.22, "contact": 0.75, "reflection": { "strength": 0.4, "blur": 0.5 } },
  "glow": { "intensity": 3, "bloom": [0.55, 0.15], "spill": [1.8, 2.4, "#ffb85c"] },
  "camera": { "fov": 20, "elevation": 0.17, "framing": 0.8, "dof": 1 },
  "finish": { "exposure": 1, "contrast": 1.1, "saturation": 1.12, "vignette": 0.35 }
}
```

## The loop: render, look, fix

This is what makes models good. The prototype went from a squat stack of plates to a finished-
looking tree in twelve rounds, and the loop caught bugs no one asked about.

1. **Render.** The page renders the project and saves pictures: the main view, and a **contact
   sheet** of 12 angles (four sides at three heights, the top row close up). One angle hides
   problems: the sheet found a star that was a thin blade from the side, and glare that only
   showed close up.
2. **Look.** The agent compares the pictures with the ask (and a reference picture if there is
   one) and writes what's wrong, biggest first.
3. **Fix.** It decides whether each problem is the **model** (shape, parts, colors) or the
   **Setting** (light, glow, finish), and edits that file. Mixing them up wastes rounds.
4. **Measure when eyes disagree.** The page can give the average color of a region and switch
   effects off one at a time. In the prototype this found that bloom, not the new light, was
   washing the tree out, after several rounds of guessing.
5. **Log the round** (pictures, what was seen, what changed) in its own notes, so a later fix can
   build on it.

The agent stops when it looks right, not after a fixed count, and saves a new version. If the
person gave a picture, the agent compares its renders with it; if not, it judges against the ask.

### Lessons from the prototype

- **Bloom only on what glows.** Bloom on the whole picture made glossy plastic flare from some
  angles. A second pass with everything else black fixed it.
- **Many lights need a cap.** Eighty bulbs' glow merged into a yellow haze; dimmer bulbs and a
  tighter bloom fixed it. Light spill from glowing parts is capped per pixel for the same reason.
- **Real point lights don't scale.** Dozens of bulbs each lighting their neighbors is done with a
  cheap shader step (spill), not real lights.
- **Less gloss reads as more color.** A strong clear coat reflected the bright studio and turned
  every color pastel.
- **Glass needs something to see.** Glass bends only solid objects in the scene, not the studio
  lighting, so effects like the glass sphere need hidden lights behind it.
- **Materials are shared by color,** so marking one red part metal made every red part metal. The
  kit needs a material per role, not per color.
- **Check geometry, not only pictures.** Inside-out normals made studs render as dark dots.
- **Screenshots and zooms differ in color.** Compare like with like, or measure.

## Pages

Mockup: the Studio mockups design canvas (home, an object, beside a task).

General requests ("make it bigger", "try a darker Setting") go in the task's conversation, like
any other ask. The object page is for changes to **one part**, and works like Designs:

**Home:** a box to describe an object (and add a picture or a model file), and the objects made so
far as their latest pictures. One being worked on says what the agent is doing.

**An object:** the 3D view fills the page; drag to spin, scroll to zoom. A floating toolbar at the
bottom has **Ask for a change (C)** and the **Setting** button (its swatch and name). The Setting
button opens the list of Settings, each with a swatch and one line ("Warm key light, light beams,
glow on"); picking one re-renders at once. The agent picks the first one for the object. Tuning a
Setting's values (softer shadows, a bluer background) is asked in the task; the agent edits it and
saves it under a new name. Ask for a change:
click a part of the object (it outlines as you hover), a box opens under it ("On the star", "What
should change?", Ask), and the change runs on its own, as in Designs. A pin stays on that part,
and follows it as the object turns, with a ring turning around the part while it's being changed;
a finished change leaves no mark. Clicking a pin opens its thread (what was asked, the agent's
reply, Stop, Undo). **Changes** in the header lists them all. Export and Share at the top.

**Beside a task (480 px):** the same view and toolbar. Pins bring their cards in the task into
view, and each change is one line in the task, as with Designs.

## What agents do

`pyl studio …`, on top of editing the files directly:

| Function | Does | |
| --- | --- | --- |
| `list` | projects, with what the agent is doing and the last shot | read |
| `new --brief "…" [--picture @pic.png]` | makes a project from a brief, a picture, or both | change |
| `render <project> [--view front] [--sheet] [--setting "Warm glow"] [--size 1600]` | renders and saves pictures; gives their paths | read |
| `measure <project> --region x,y,w,h [--without bloom]` | average color of a region, with effects on or off | read |
| `setting <project> --use "Warm glow"` / `setting save "Name"` | picks or saves a Setting | change |
| `import <project> --file @model.glb` | brings in a model | change |
| `video <project> [--motion orbit] [--seconds 6]` | records a video | read |
| `export <project> --as glb\|png` | writes the model or a still | read |
| `check <project>` | geometry checks and measured render problems, as JSON | read |
| `compare <project> [--round n]` | the person's picture and a render side by side, for the agent to judge | read |
| `round log <project> --saw "…" --changed "…"` | records a round in the agent's notes | change |
| `changes <project> [<n>]` | the changes asked on parts: which part, what was asked, status | read |
| `reply <project> <n> "…" [--ask]` | answers a change; `--ask` waits on the person | change |
| `save <project> --note "…"` | saves a version when a change is done; Undo goes back to it | change |

Every command answers in JSON with file paths, so an agent can read pictures back and act on
numbers, not only on looks.

`checkData` checks that model.js builds, that a Setting's values are in range, and that every
material name exists, so a bad edit is reported before anyone sees a broken page.

## How rendering works in Pylon

Functions can't draw (they have no GPU), so the page renders. `render`, `measure` and `video` ask
Pylon to open the app's page hidden (as `pyl apps shot` does), tell it what to draw, and wait for
the pictures it saves. A function runs a job on its page and gets the answer
(`ctx.page.run('render', args)`), with the page answering through `pylon.jobs.on('render', fn)`
(docs/APPS.md). Other heavy apps can use it too.

`needs`: `wasm` (manifold-3d, Draco and meshopt decoders), `workers`. Videos use the browser's
MediaRecorder; no ffmpeg.

## Quality ceiling

Live WebGL gets close to a studio photo: soft shadows, glossy plastic, glowing parts, depth of
field, color grading. It can't do full bounce light (light reflecting softly off every surface).
For a final still that needs it, a later **Final render** step can trace light for a few seconds
per picture. The prototype's WebGPU path tracer was too slow at 10–40 s a frame and was dropped;
revisit when a faster one exists, or use an AI polish pass on the still.

## First version (built)

In the catalog as `studio` (pylon-apps/apps/studio):

- objects with model.js, the brick kit and the shape kit (`k.part(name, { material })` names parts);
- twenty materials (plastic, metal, paint, ceramic, glass, wood, fabric, paper, rubber, stone,
  light) and three Settings: Studio white, Warm glow, Dark studio; saved Settings in `settings/`;
- `new`, `render` (one view, or a 4 × 3 sheet), `check`, `measure`, `materials`, `settings`,
  `setting`, `export` (GLB or PNG) and `remove`; every render runs in a hidden copy of the page;
- home (describe an object, add a picture, the objects with a ring while one is being made) and
  the object page: spin and zoom, the Setting menu, Export, and Ask for a change on a part. The
  ring follows the part as the object turns;
- textures: a part wears a picture the agent makes with `pyl image make` (grain, stone, weave, a
  printed label or pattern), `{ texture: 'textures/walnut.png', tile }`, laid on from three sides
  in model space so any shape works, or `wrap: 'uv'` for a print around a lathe. Tested: asked on
  the mug's Coaster ("real walnut with visible grain") and its Mug ("a band of blue botanical
  leaves"), two agents at once made a walnut picture and a leaf band and wrapped them on;
- the framework additions: `ctx.page.run` and `pylon.jobs`, `ctx.dataDir`, `agent.ask`'s `ring`,
  page errors in `pyl apps logs`, and a command's first argument given without its name.

Checked in a test copy of Pylon: from "A ceramic coffee mug with a speckled matte glaze, on a
walnut coaster" an agent wrote the model, chose ceramic/matte and wood/walnut, rendered and
looked, in about a minute; asking on the tree's Base ("dark walnut instead of red and white")
changed just that part, with the ring on it until done.

**Later:** compare and the round log; Undo on the object page; glTF and LDraw import; decals;
motion and video; Glass on black and hidden lights; matching a reference picture closely; Final
render; sharing an object.

## Open questions

- **When it's good enough.** The agent judges by eye, with `measure` for color and brightness. A
  round limit (say 20) stops it from running forever.
- **Name.** Studio (`pyl studio`) is the working name.
- **Where the kit lives.** Bundled with the app (simple), or a library agents can extend per
  project (more flexible, harder to check)?
- **Brick models and existing sets.** Kits make generic bricks; the app shouldn't recreate
  specific commercial sets.
