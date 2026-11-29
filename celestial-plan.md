# CelestialGroups and the shared scene

1. Introduce version 3 projects with `celestialGroups` and typed `celestialObjects`.
   Preserve old IDs, notes, positions and provenance when migrating version 1/2 systems.
   An old system becomes an empty stellarSystem celestialGroup; do not invent its stars.
2. Store membership once, as `parentGroupId`. Groups can contain bodies or other groups.
   Membership is organizational; coordinate spaces independently define positions and units.
   Grouping, reparenting and ungrouping preserve physical positions. Reject cycles and invalid references.
3. Resolve every object's coordinate space into the shared root scene. Focus changes the editing
   frame and viewing scale, never the set of physical records rendered. Group display can expand
   descendants or show one/multiple chosen primary bodies. Missing primaries fall back to a group marker.
4. Keep physical properties on bodies, in explicit units, with null for unknown. Provide uniform
   screen markers, physical radii, and an adjustable logarithmic blend between them. Tiny physical
   bodies retain schematic footprint imprints; schematic size never changes physical position.
5. Expose plain controls for placement types, grouping/ungrouping, hierarchy selection, entering
   a group, primary-body choices, display overrides and size modes. Save world facts and per-group
   representation choices; global display settings remain view preferences for this session.
6. Verify migration, nested units, invariant positions after ungroup, multiple primary bodies,
   rendering across focus levels, pickable footprints, physical scaling, undo/redo and JSON round trips.

Grouping does not assert an orbit or gravitational binding. Moving a coordinate-space anchor
moves positions defined relative to it; merely grouping existing neighbors does not rebase them.
Delete removes selected groups and their descendants; Ungroup dissolves the container and preserves contents.
All members exist in the shared scene even when a representation choice intentionally hides them.
At galactic scales, nearby planetary imprints can overlap at their true positions; no artificial separation is applied.
