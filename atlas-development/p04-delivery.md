# P04 delivery — label policies and stable layout

P04a–P04c are implemented (December 4, 2026). Next planned stage: P05, galaxy phenomena and authoring. This delivery does not start P11 compositions or P08/P09 path/region labels.

## Resize follow-up

Retained galaxy images now follow the current camera projection while a new
render is queued, instead of stretching to the new window aspect. Newly exposed
edges remain clear until their render arrives. Both perspective and orthographic
views, plus debug overlays, use the correction without increasing the GPU work
budget. This lens correction requires an unchanged camera pose and projection
type; it does not reconstruct parallax during camera movement.

`tests/galaxyResize.browser.mjs` holds the GPU queue pending and verifies circular
image geometry through wide/narrow/tall/short resizes, edge clipping and fresh
render reset. Projection unit tests also cover offset lenses. All 318 unit tests,
the resize browser check, the final-screen label sharpness check and strict
application TypeScript checking pass.

## Using the controls

**Atlas Style → Label filters and placement** controls the current light/dark variant:

- **Label class filter** is a comma-separated allow-list, such as `star, planet, celestialGroup`. Empty means all classes. Group matching uses `celestialGroup`; bodies use their authored type.
- **Label content filter** allows `name, properName, bayer, flamsteed, catalogIds`. Typography's content checkboxes choose which allowed descriptors are drawn. An empty filter allows no ordinary object labels. Missing designations are never invented.
- **Label importance** sets the default priority; larger values place first. Per-object values let landmarks outrank nearby names.
- **Label placement mode**: `auto` finds a clear position, `always` tries clear positions and then permits overlap if necessary, and `hidden` suppresses labels.
- **Reveal selected labels** gives selected names priority and the same explicit overlap fallback. It cannot override a hidden class/content, a hidden name rule or the names layer switch.
- **Label anchor order** lists preferred candidates, e.g. `right, left, top, bottom, top-right, top-left, bottom-right, bottom-left`. Gap, collision padding and stability margin are CSS pixels.
- **Label fade-in** bounds newly placed names' opacity transition (default 100ms). Positions change discretely, avoiding animations that slide names through other labels. Rejected labels disappear immediately.
- **Label leader lines** connects visible name rectangles to their projected objects. **Label collision debug** shows red symbol/authored-text obstacles, green accepted rectangles, orange forced rectangles and rejection reasons.

**Object presentation → Label placement override** edits the selected object's policy, including alternate display text, importance, a preferred anchor and a pinned offset. Select **Pin label offset** and set X/Y in CSS pixels relative to that object's projected world anchor. This changes label presentation only. A preferred anchor takes precedence over retained automatic placement; if blocked, other allowed anchors remain available.

Pins reserve their authored location first and can intentionally overlap obstacles. They stay attached to the object in every camera and survive undo/save/open. They are not fixed canvas/page coordinates. A pin outside a viewport remains hidden, with a `viewport` diagnostic; adjust its offset rather than expecting the engine to move it. Composition-specific pin ownership and direct drag handles remain possible future extensions, not part of this offset-control UI.

Forms and YAML are live views of the existing shared documents. **Inherit label settings** removes the local patch. A YAML `null` leaf resets that property to its library default. Atlas hard class/content restrictions and hidden mode cannot be widened by object overrides.

## Architecture and policies

`libraries/atlas/labels.js` validates bounded, serializable label patches. A style variant stores `labels`; an entity presentation stores `label`. Existing project v5 / atlas v1 records remain valid because these fields are optional. Their absence activates the new automatic eight-candidate policy. Existing typography, structured designations, name expressions and final visibility gates remain in use. Deleting a parent style flattens its effective label policy along with symbols, typography and guides.

`libraries/atlas/labelLayout.js` accepts projected CSS-pixel anchors, measured text rectangles, symbol/authored-text obstacles, policy and stable IDs. The retained solver has a replaceable collision-index interface. Its independent 64px grid deduplicates candidate rectangle tests, clips obstacles to the viewport, and bounds pathological coordinate/cell work. The normal editor imports no research/vendor module.

Placement order is pinned objects, selected objects with reveal enabled, descending importance, then stable IDs. Hard filters and viewport bounds apply to everyone. Ordinary labels reject collisions with markers and earlier labels. Always/selected fallback and pins explicitly report forced overlap. A previous valid anchor is retained; newly appearing/repositioned candidates need the extra stability margin. This is spatial hysteresis, not a time-delayed visibility promise. An authored preferred anchor overrides retention.

`scripts/atlasLabelLayout.js` owns separate retained state, bounded fade-ins and optional SVG diagnostics/leader lines for each map view. Identical projected inputs reuse the previous solution; a stationary view stops running the solver. Removing a view disposes its state/overlay. `celestialLayer.js` owns projection and measured resources; `celestialVisual.js` draws the resulting positions without changing saved world anchors. Selection/picking metrics now include the label's placement/rejection record.

Authored free-text objects remain separately positioned scene objects. Their measured rectangles are obstacles for ordinary names; class/content switches for object names do not hide them. Physical occlusion/attenuation and depth-based typography remain later rendering work. Leader lines currently avoid entering the label's rectangle, but do not route around unrelated objects/other leaders.

## Measurement and choice

`node tests/atlasLabels.browser.mjs` captures real production projections/text metrics for 36 sampled frames: 12 each along the fixture's label-density, interior-turn and pan/zoom paths. Four map views are present at 1500×1000, DPR 1; the fixture uses its bounded 120,000-pixel / 32-step galaxy settings. The replay uses identical importance, obstacles and policy across all methods. It includes jumps between the three paths; transitions are not a continuous-motion frequency estimate.

Recorded on an Intel Core i7-8650U, Windows, Node v26.13.1, with the headless Chrome fixture. Replay CPU times are Node measurements of placement only, excluding projection, glyph rasterization, rendering and signature construction; they are exploratory, not a frame-time guarantee.

| Method | Accepted label-frames | Weighted coverage | Anchor switches | Visibility transitions | Unwanted overlaps | Median / p95 CPU ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Single right anchor / flat scan | 581 | 6.91% | 0 | 402 | 0 | 1.00 / 4.29 |
| Eight anchors / flat scan | 1,171 | 13.93% | 232 | 685 | 0 | 4.36 / 9.41 |
| Retained eight / flat scan | 1,188 | 14.13% | 107 | 649 | 0 | 4.05 / 8.07 |
| Retained eight / independent grid | 1,188 | 14.13% | 107 | 649 | 0 | 3.66 / 14.77 |
| Retained eight / adapted MapLibre grid | 1,188 | 14.13% | 107 | 649 | 0 | 19.42 / 32.12 |

Coverage divides accepted weight by all eligible projected names with nonempty text (8,405 label-frame instances, including offscreen candidates); weight is `1 + max(0, importance)`. These fixture weights are equal. The comparison disables selection and manual pins so unwanted overlap must be zero. The separate live acceptance check covers their explicit forced-overlap behavior.

Retained placement provides the useful improvement: approximately twice the right-only coverage, with fewer switches than unretained eight-anchor placement. The independent and adapted grids match retained-flat placements exactly. The independent grid is the production default because it provides bounded spatial lookup with no vendor dependency and a slightly lower median here. Its p95 is worse than the flat scan in this small replay; no universal grid speedup or scaling crossover is established. The index remains replaceable. The MapLibre adapter shows no benefit on this workload and stays research-only, with its original attribution/license.

## Verification

Text-sharpness follow-up (December 4, 2026): fractional halo padding could give the sprite a fractional display width while its texture had an integer raster width, introducing an extra filtering pass. Object-name textures now retain whole raster extents; placement and scale use each view's actual X/Y drawing-buffer ratios, including fractional Windows scaling and odd-sized split views. Collision bounds follow those displayed extents. Font size, colors, halo and opacity are unchanged. `tests/atlasTextSharpness.browser.mjs` compares actual GPU output with the source glyph texture in top/front/right orthographic and orbit perspective cameras at DPR 1, 1.25 and 2; all twelve cases match pixel-for-pixel.

Final-display follow-up: the glyph test above did not cover browser compositing. Workspace borders can position a view at half-pixel coordinates and give it fractional CSS dimensions; the old display canvas was stretched to those bounds and blurred the complete frame. Surfaces now inset to the physical pixel grid, use matching drawing-buffer dimensions and preserve the already-antialiased frame during CSS compositing. Cameras, labels and leader/debug overlays use the aligned surface dimensions. `tests/atlasSurfaceSharpness.browser.mjs` reproduces the fault at a fractional window origin/size and compares final Chrome screenshots with the source text, alongside raw copied-canvas pixels. Top orthographic and perspective samples match at DPR 1, 1.25, 1.5 and 2; the existing glyph/DPR and label-engine checks also pass. The map surface can leave a subpixel inset, filled with the atlas background; workspace geometry and font settings are unchanged.

- 316 unit tests pass. New cases cover validation/hard-filter precedence, deterministic importance, anchor retention/manual preference, clipping/pins/forced overlap, grid-vs-flat parity over moving dense frames, isolated idle caches and extreme astronomical projections. Parent-style deletion preserves label policy.
- `tests/atlasLabels.browser.mjs`: real workspace controls, pins, overlays, hard filters, clipped pins, idle solver counts, independent cameras, live YAML, undo, JSON and unchanged world records; comparison above.
- `tests/atlasP03.browser.mjs`, `tests/atlasLiveSync.browser.mjs` and `tests/atlasGuides.browser.mjs`: existing glyph/DPR/key, shared document and guide behavior pass.
- Strict TypeScript 5.9.3 checks pass for application and atlas-library graphs. Review screenshots and compiler/Chrome profiles are temporary; no raw frame or screenshot archive is retained.
