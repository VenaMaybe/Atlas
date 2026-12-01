# Galaxy atlas material study

Run the usual map2 server and open <http://localhost:8000/test/galaxy-atlas/>.
The main map's window headers also have a **Galaxy lab** link. No build step or extra dependencies.

This explores the second supplied proposal: galaxies as three-dimensional populations,
drawn as cartographic pigment. The point markers are six named example systems; there
is no decorative star cloud. All four cameras look at the same editable density field.

## Try it

1. Compare Top, Front, Right and the perspective view. Left drag orbits perspective;
   left or middle drag pans orthographic views. Wheel zooms. Space resets that camera.
2. Change arm width, winding, thickness, seed or galaxy tilt. The volume has real depth;
   tilt rotates it independently of the coordinate grid.
3. Compare Watercolor wash, Density contours and Tonal bands. Change pigment, paper
   and contour intensity separately from the shape.
4. Enable the cutaway and slide Section height through the galaxy. The section is in
   galaxy-local coordinates and follows its tilt.
5. Select Add pigment or Carve void. Drag in a Top orthographic view to paint at the
   section height. Every other camera updates. Undo stroke removes the whole last drag.
6. Double-click a named system (or activate its marker with the keyboard) to explore a
   regional view. Zoom closer: the wash recedes without spawning fictional point stars.
7. Split, join or maximize windows using the workspace library. Camera settings are
   independent; density, painting and appearance are shared.
8. Save study downloads readable JSON containing structure, appearance and brush marks.
   Open study restores it. The layout and study also survive reload in their own browser
   storage key, `starmap.galaxy-material-study.v1`.

## How it fits together

| File | Responsibility |
| --- | --- |
| `density.js` | Pure seeded 3D field: spiral/ring/elliptical structure, bulge, warped disk, noise and brush edits. |
| `volume.js` | 3D texture and unlit ray-marched pigment shader; no images or lighting. |
| `study.js` | Shared model, stroke undo, notifications and validated study JSON. |
| `viewports.js` | Independent cameras, shared renderer, semantic zoom, labels and brush picking. |
| `panel.js` | Plain themed controls for the model and material. |
| `main.js` | Workspace assembly, file actions and isolated local persistence. |
| `study.css`, `index.html` | Test-page shell; workspace styling comes from our library. |

The rendering follows the [3D texture building blocks in Three.js](https://threejs.org/docs/pages/Data3DTexture.html)
and its [volume rendering example](https://threejs.org/examples/webgl_volume_cloud.html).
Here the shader integrates density as pigment absorption. It uses no cloud lighting.
Unprojected near/far points produce rays for either lens, including cameras within the volume.
Noise and painting live in galaxy coordinates; only the fine paper grain is screen-space.

One offscreen WebGL renderer serves all windows; each window receives a canvas copy.
Windows redraw on changes rather than running the ray marcher while idle. Splitting
does not create extra WebGL contexts. Cameras and navigation reuse map2's helpers and
header controls; the workspace library itself has no galaxy-specific changes.

## Scope and limits

- The field is 128 × 48 × 128 voxels over a 100 × 24 × 100 kly box. It is a material
  experiment, not a resolved map of local stellar structure. Enlarging a voxel cannot
  reveal more astronomical detail.
- Disk thickness is twice the vertical Gaussian standard deviation, rather than a hard
  boundary. The soft density fades beyond it. The central bulge and warp add height.
- Contours trace the **maximum density projected along each ray**, not extracted 3D
  isosurfaces. Tonal bands quantize accumulated pigment. Both are view-dependent
  interpretations of the same fixed field.
- Semantic zoom currently fades the wash by world span: full above 18 kly, absent
  below 400 ly. The scale names are illustrative. Named systems remain separate.
- Painting has a spherical falloff and stamps along the galaxy-local X/Z section.
  Drawing freely in depth, arm splines, component editing and multiple galaxies are later work.
- The six systems are illustrative view landmarks, not saved celestial entities.
  Labels hide overlapping names in side views but retain their markers.
- Study JSON is separate from map2 project JSON. No world-store, YAML schema or
  existing project data was changed. Use the main map for authored scene editing.
- WebGL2 is required. Quality selects 64/112/176 ray samples. Very large windows and
  repeated four-view updates cost GPU time; this has no adaptive resolution yet.

## Next steps after judging the material

1. Settle the visual balance: opacity, edge pooling, contours, paper and legible labels.
2. Replace the single formula with editable components: core, disk, arm curves and voids.
   Preserve structure independently from the material.
3. Store a galaxy component alongside authored celestial entities, using the existing
   project units and group transform. Keep procedural density separate from real objects.
4. Add region-level density/detail and scale-aware sampling; retain deterministic edits
   across chunks. This is needed before the experiment can support arbitrary world scales.

## Checks

From map2:

```text
node --test tests/galaxyStudy.test.js
node tests/galaxyStudy.browser.mjs
```

The browser check uses Chrome and a temporary local server/profile. It tests actual
shader output, four cameras, orbit/pan, pigment, cutaways, pointer painting/undo,
regional/local views, an inside-volume camera, splitting and isolated persistence.
