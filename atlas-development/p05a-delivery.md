# P05a delivery — galaxy channel semantics and CPU reference

Follow-up: [P05b](p05b-delivery.md) now connects this contract to persisted v3
recipes, workers and raw GPU fields. The stage boundary described below records
what P05a delivered; P05c is the current entry point.

Completed December 4, 2026. P05 is in progress; **P05b is next**. This increment
implements the CPU/reference contract required before changing the production
producer or GPU layout. It adds no editor controls, renderer modes or project
migration. Existing galaxies continue to use their existing material and evaluator.

## Implemented boundary

[`libraries/galaxy/channels.js`](../libraries/galaxy/channels.js) validates a
versioned channel model and creates immutable CPU evaluators over existing galaxy
definitions. Its version is independent of galaxy recipe v1/v2 and project v5.
The shared canonical equations, transforms, seeded modulation, curves and ordered
operators remain in [`operators.js`](../libraries/galaxy/operators.js). The
production `sampleChannels` entry point retains compatibility behavior.

| Model mode | Source/composition meaning | Units returned by the CPU evaluator |
| --- | --- | --- |
| `legacy` | Original clamped stellar occupancy, emissivity coupling, channel operators and ordered root stamps; no bindings or calibration | Legacy occupancy/emission/dust proxies |
| `normalized` | Explicit independent source weights; additive, nonnegative fields without an upper unit clamp | Relative strength for each channel |
| `calibrated` | The same independent fields, multiplied once by explicitly authored per-channel calibration | Stellar luminosity density `W/ly^3`, scalar broadband emission coefficient `W/(sr*ly^3)`, grey extinction coefficient `1/ly` |

“Normalized” means an authored reference strength, not an assertion that every sum
lies in 0–1. Two overlapping sources of strength 2 produce strength 4 in the new
modes. Compatibility stellar occupancy still saturates at 1. Physical units are
only declared when the user supplies calibration; legacy numbers are never
relabelled as measured density. This is not mass density, a spectral model or an
inference of age, temperature, metallicity or population from ink color.

All coefficients must be finite and nonnegative. Zero is allowed. Runtime
overflow fails explicitly. Models reject unknown fields/versions, unknown or
duplicate component references, missing weights and implicit unit overrides.
Every component, including a disabled or subtractive component, must have exactly
one binding in a new-mode model. IDs remain local to the owning galaxy.

## Independent sources and evaluation order

Each binding maps an existing shape to three dimensionless weights. A gas source
can use `{stellar: 0, emission: 1, dust: 0}`; a dust lane can use
`{stellar: 0, emission: 0, dust: 1}`. Neither manufactures stellar occupancy.
A shape may contribute to several channels deliberately.

New modes evaluate in this order:

1. Transform into the owning field group and apply that group's spatial warps.
2. Evaluate enabled component geometry, its texture/detail and component/curve
   warps using the existing canonical equations and footprint filtering.
3. Multiply that shape's signed contribution by its channel weights. Apply its
   component/curve-local channel operations in authored order.
4. Sum components and child groups into their parent. Floor channel values at
   zero at group composition, then apply that group's ordered channel operations.
5. Apply existing root brush stamps to the stellar field in their saved order.
6. In calibrated mode, multiply the completed fields by their calibration once.

New-mode add/noise/carve/stamps floor at zero without an upper clamp. Signed
component strengths permit subtraction within their evaluation group; a group
cannot send a negative coefficient to its parent. Subtraction across parent or
sibling scopes must be authored as an operation in the appropriate shared scope.
Spatial warps retain their existing owner-wide geometry meaning, rather than
becoming an extinction effect because their record carries a channel name.
Curve profiles retain their within-curve maximum, not a sum of overlapping chords.

Compatibility takes its original path, including its original no-operators fast
path, emission coupling and per-step stellar clamps. New modes reject a nonzero
legacy `emissivity` multiplier, requiring an explicit conversion to bindings.
This avoids hidden emission on every stellar source.

Calibration factors convert one unit of source strength to the units in the table.
They also scale local sculpt adjustments in that channel. Individual source
weights can provide different relative coefficients. Geometry scale changes
extent; it does not conserve integrated mass/luminosity automatically.

## Spatial composition and material dependencies

`createChannelEvaluator(recipe, model)` validates and snapshots its inputs once;
`sample(position, footprint)` accepts recipe-local coordinates. Getter snapshots
cannot mutate the running evaluator. `createChannelScene(mode, sources)` is a
small world-space numerical oracle, using positions and footprints in light years.
It applies recipe rotation and `fieldUnitLy * instanceScale` exactly once.
Equal component IDs in different galaxies remain independent.

`composeChannelSamples` combines channels **at a spatial sample before material
mapping**. Legacy stellar sums clamp to 1; normalized/calibrated sums do not.
Different semantic modes cannot be mixed silently. Calibration may differ between
sources because their completed coefficients share the declared physical units.
Finite-precision addition may differ by roundoff with source ordering.

`channelRequirements` describes, without selecting or implementing a renderer:

| Material request | Required channels/reducer | Restrictions |
| --- | --- | --- |
| `legacy-pigment` | Three existing columns plus stellar peak | Legacy semantics only; current production behavior |
| `column` | One explicitly selected channel integrated along the ray | No sample-order claim; physical/new-mode ray lengths use ly |
| `peak` | Maximum of one selected channel | No length integration; moments alone cannot provide the peak |
| `ordered-transport` | Calibrated emission and dust at each ordered sample | Requires front-to-back samples; far column moments are insufficient |

The CPU oracle uses JavaScript numbers (float64); requirements declare float32 as
the baseline field storage precision, without allocating that storage. New modes use
ly for future column/transport integration. A calibrated dust column is optical
depth; emission integrates to `W/(sr*ly^2)`; stellar luminosity-density columns
integrate to `W/ly^2`. Peak outputs retain their input units. Legacy integration
keeps its existing frame normalization. Stellar luminosity density is not secretly
converted to emission: isotropic `j = luminosityDensity / (4*pi)` would be an
explicit material/transport conversion. RGB or spectral coefficients need an
additional declared representation, rather than reusing these three scalar lanes.

## Example for development

This is a library contract example, **not YAML to paste into the current editor**:

```js
import {createChannelEvaluator} from '../libraries/galaxy/channels.js';

// `recipe` has ordinary geometry components with local IDs 'gas' and 'dust'.
const evaluator = createChannelEvaluator(recipe, {
    version: 1,
    mode: 'calibrated',
    bindings: [
        {componentId: 'gas', weights: {stellar: 0, emission: 1, dust: 0}},
        {componentId: 'dust', weights: {stellar: 0, emission: 0, dust: 1}}
    ],
    calibration: {stellar: 0, emission: 2, dust: 0.001}
});
const sample = evaluator.sample([0, 0, 0]);
const requirements = evaluator.requirements({kind: 'ordered-transport'});
```

## Verification and remaining delivery

All **330 unit tests** pass, including 12 new contract cases. They cover legacy
parity over 4,800 probes, frozen numeric values from commit `077e49a`, independent
gas/dust, additive strengths above 1, subtraction/sculpt order, nested transforms,
component-local painting, folded curves, seeded footprint filtering, calibration,
physical-unit equivalence, overlapping source composition, immutable snapshots,
material requirements, malformed inputs and overflow.

Strict TypeScript 5.9.3 checks pass for the galaxy library and application/fixture
graphs. The real-backend resize browser regression passes. The new evaluator is
CPU reference machinery: this is not evidence of new-channel GPU parity or new
materials. No GPU lanes, workers, framebuffers, dependencies or image archives were
added. The temporary compiler cache and browser profiles were removed.

P05b must connect the validated contract to persisted recipes, support bounds,
old/new invalidation, producer/page keys and far summaries in one coherent change;
measure storage/evaluation costs and validate new-channel CPU/GPU parity. New
fields must not be accepted into a project only to be dropped or clamped by its
renderer. Population/color bindings and explicit local masks remain P05b work.

P05c must expose existing shapes as reference-backed scene children per plan 8.0,
with shared selection, Add ownership, live YAML/forms and interaction-library
controllers. Its preview/cancel/undo/save/open acceptance remains pending. P06
implements actual new materials and ordered transport, including interior views.
