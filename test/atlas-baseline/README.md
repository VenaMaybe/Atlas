# Atlas baseline fixture — P00a

This fixture runs the **real main map** with its existing shared renderer, world store, YAML document, history, galaxy backend, workspace and interaction controllers. It supplies acceptance data for the [atlas development plan](../../atlas-development/plan.md); it does not implement the later atlas styles.

From `map2`, start the usual static server:

```sh
python -m http.server 8000
```

Open [the fixture launcher](http://localhost:8000/test/atlas-baseline/). No build step is required; existing `node_modules` must be installed. The page creates a separate live-project and layout namespace before importing the application. It leaves the ordinary project's document, session ID and layout alone. Its temporary storage is removed on normal page teardown; browser back/forward-cache suspension retains the session for restoration, and crashes may leave temporary records. The automated teardown check disables that browser cache. This fixture is disposable; use Save Project to download any experiments you want to retain.

The launcher inherits the existing UI/atlas theme preference. It explicitly applies a bounded smoke profile: 120,000 shared volume pixels, 32 ray steps, 128 density blocks, maximum LOD 4, error 3 pixels, and one in-flight frame. These are fixture settings, not a fidelity limit or an application default. For repeatable screenshots and later measurements, use a fresh browser profile and record any changes. The automated browser check always uses a fresh temporary profile. It leaves screenshot/diagnostic artifacts in a new OS temporary directory and prints that directory; it does not overwrite historical benchmark artifacts.

## Fixture contract

`fixture.js` exports a pure `createAtlasFixture()` factory, seed `20261203`, revision `atlas-p00a-v1`. Calls return independent objects. Increase the revision when changing positions, names, physical data, recipe or metadata so later measurements can identify the exact workload.

| Coverage | Current fixture |
| --- | --- |
| Star distribution | 36 sparse stars and 240 stars in a compact dense field |
| Additional objects | One high-importance landmark star, region label, planet, moon and minor body; 281 objects total |
| Names | Greek designations, superscript, Latin accents, CJK fallback, catalog IDs and a long worldbuilding name |
| Physical inputs | Deterministic varied star radii, luminosities and temperatures; other measurements remain unknown |
| Galaxies | Two overlapping synthetic galaxies with distinct seeds, positions, scales and orientations |
| Existing channels | Primary galaxy v2 recipe with independent dust/emission additions and base emissivity; companion retains v1 semantics |
| Label acceptance intent | Separate class, importance and content metadata for every object/group; landmark initially selected |
| Future geometry | Endpoint references for a route; planar, spherical and volumetric region intents |
| Workspace | Four map views: top, front, right, and a perspective view |

Label importance/content and route/region intents are **metadata only**. They stay outside project JSON because the current project schema does not implement them. Actual tags and names use the existing schema. The existing label engine does not yet consume the metadata. Dust/emission channels are real recipe data, but their present compositing does not provide ordered foreground/background extinction. Synthetic luminosity is not an apparent magnitude or an observed catalog measurement.

## Reproducible cameras

`cameras.js` exports named root-space poses (ly), named paths and a pure normalized-time sampler. Camera is the lower-right perspective view; the other three views retain their overview poses.

| Pose | Acceptance purpose |
| --- | --- |
| `exterior` | Oblique galaxy overlap and overall scene |
| `edge` | Thin disk viewed near its plane |
| `interior` | Observer at `[8000,100,0]`, looking toward the galaxy center through the authored dust region |
| `inside-cross` | Same observer looking across the disk |
| `outward` | Same observer looking away from the center |
| `dense` | Compact catalog field and label competition |
| `sparse` | Sparse names and designation typography |

Paths are `approach` (12 seconds), `inside-turn` (8 seconds), and `label-density` (10 seconds). Duration is scheduling metadata; sampling uses `t` in `[0,1]`. Segments interpolate position/target linearly with equal normalized duration. The inside turn includes an intermediate direction so interpolation never collapses camera position onto the look target.

Use the Camera selector, or choose Path and release the Time slider to stage a path sample. Staging recreates the four editors using the existing workspace API. **It is not a continuous camera controller or an animation performance test.** P00b must drive existing live camera/controller objects for motion timing and exclude editor reconstruction. Navigation, selection, movement and placement continue to use [`libraries/interaction`](../../libraries/interaction/README.md), through the main map's adapters; the launcher has no competing input controller.

For experiments in this page's browser console:

```js
const fixture = await (await import('/test/atlas-baseline/browser.js')).ready;
fixture.setPose('interior');
fixture.setPath('inside-turn', 0.5);
fixture.app.galaxyScene.stats();
```

## Checks and execution record

Run from `map2`:

```sh
npm test
node tests/atlasFixture.browser.mjs
npx --yes --package typescript@5.9.3 tsc --project test/atlas-baseline/jsconfig.json
```

PowerShell installations that block `npm.ps1` can use `npm.cmd` / `npx.cmd`. The type check uses strict JS/JSDoc and includes DOM iterable declarations. TypeScript is a temporary checker; no dependency or lockfile change is needed. TypeScript 7.0.2 also tried during this increment reports existing import-type/export errors in the main application and galaxy modules; 5.9.3 passes this fixture's full import graph.

December 3, 2026: all 216 main-map unit tests passed, including five new fixture tests. They cover determinism and fresh ownership, project save/open, metadata references and workload coverage, channel evaluation after validation, camera endpoints/nondegeneracy, and four-window layout validity. The real Chrome smoke test passed loading into the main map, session isolation, all seven poses and path staging, four-surface resource ownership, undo, actual galaxy output, storage cleanup and absence of browser/WebGL errors. The fixture screenshot was inspected as a functional check; it still shows current oversized symbols, label rejection and progressive galaxy streaming. Those are useful baseline behaviors, not the finished atlas appearance.

P00b and P00c are complete. See the [recorded baseline and repeatable measurement commands](../../atlas-development/baselines/2026-12-03-p00-final/README.md) and [technical decisions](../../atlas-development/p00-decisions.md). Measurement tooling observes existing live camera/controller objects and restores its wrappers afterward. Raw samples are compressed, screenshots use WebP, and disposable Chrome profiles are automatically removed. No new packages or production input controllers are introduced. The current full unit suite passes 226 tests; the real Chrome fixture check and strict JS/JSDoc checks pass as well.
