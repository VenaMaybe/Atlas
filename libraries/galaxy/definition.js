// @ts-check
import { defaultStructure } from './density.js';
import { readField, fieldFromStructure } from './field.js';

/** The explicit Phase 2 sampler capacity; applies to placed and unplaced groups.
 * Per-galaxy component/curve/stamp limits remain independent. */
export const maxGalaxies = 8;
export const worldFieldUnitLy = 50000;
/** @typedef {{version:1, fieldUnitLy:number, rotation:[number,number,number], field:import('./field.js').Field}} GalaxyDefinition */

/** A deterministic recipe, with component identities local to its owning group.
 * @returns {GalaxyDefinition} */
export function templateGalaxy() {
    return { version: 1, fieldUnitLy: worldFieldUnitLy, rotation: [0, 0, 0], field: fieldFromStructure(defaultStructure) };
}

/** Validate and normalize astronomical data; GPU resources never enter project JSON.
 * @param {unknown} value @returns {GalaxyDefinition} */
export function readGalaxyDefinition(value) {
    const data = /** @type {GalaxyDefinition} */ (value);
    if (!data || data.version !== 1 || !Number.isFinite(data.fieldUnitLy) || data.fieldUnitLy <= 0 ||
        !Array.isArray(data.rotation) || data.rotation.length !== 3 || !data.rotation.every(Number.isFinite)) {
        throw Error('Invalid galaxy definition: positive physical field-unit length and finite XYZ rotation are required.');
    }
    const field = readField(data.field);
    return { version: 1, fieldUnitLy: data.fieldUnitLy, rotation: [...data.rotation], field: {
        version: 1, seed: field.seed, irregularity: field.irregularity,
        detail: { strength: field.detail.strength, octaves: field.detail.octaves },
        edits: field.edits.map(({ x, y, z, radius, amount }) => ({ x, y, z, radius, amount })),
        components: field.components.map(c => ({ id: c.id, name: c.name, kind: c.kind, enabled: c.enabled,
            density: c.density, center: [...c.center], rotation: [...c.rotation], scale: [...c.scale],
            parameters: [...c.parameters], textured: c.textured,
            ...(c.envelope === undefined ? {} : { envelope: c.envelope }),
            ...(c.curve === undefined ? {} : { curve: { closed: c.curve.closed,
                points: c.curve.points.map(p => ({ position: [...p.position], width: p.width, thickness: p.thickness, strength: p.strength })) } }) }))
    } };
}
