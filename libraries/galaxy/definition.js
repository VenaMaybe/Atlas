// @ts-check
import { defaultStructure } from './density.js';
import { readField, fieldFromStructure } from './field.js';
import { readOperators } from './operators.js';
import { readChannelModel } from './channelModel.js';

/** Project validation capacity, independent of resident renderer pages. Placed and
 * unplaced groups count. This is not a simultaneous full-detail rendering promise. */
export const maxGalaxies = 100000;
export const legacySamplerCapacity = 8;
export const worldFieldUnitLy = 50000;
/** @typedef {{version:1|2|3, fieldUnitLy:number, rotation:[number,number,number], field:import('./field.js').Field,
 * groups?:import('./operators.js').FieldGroup[],operators?:import('./operators.js').Operator[],emissivity?:number,channels?:import('./channelModel.js').ChannelModel}} GalaxyDefinition */
/** Generic field recipe; the historical name is retained for lab/study compatibility.
 * @typedef {GalaxyDefinition} DensityDefinition */

/** A deterministic recipe, with component identities local to its owning group.
 * @returns {GalaxyDefinition} */
export function templateGalaxy() {
    return { version: 1, fieldUnitLy: worldFieldUnitLy, rotation: [0, 0, 0], field: fieldFromStructure(defaultStructure) };
}
/** An empty, additive field for any owning group, with no implicit galaxy content.
 * @param {number} [fieldUnitLy] @returns {DensityDefinition} */
export function emptyDensityDefinition(fieldUnitLy=1){return readGalaxyDefinition({version:3,fieldUnitLy,rotation:[0,0,0],groups:[],operators:[],
    channels:{version:1,mode:'normalized',bindings:[]},
    field:{version:1,seed:1,irregularity:0,detail:{strength:0,octaves:3},edits:[],components:[]}});}

/** Validate and normalize astronomical data; GPU resources never enter project JSON.
 * @param {unknown} value @returns {GalaxyDefinition} */
export function readGalaxyDefinition(value) {
    const data = /** @type {GalaxyDefinition} */ (value);
    if (!data || ![1,2,3].includes(data.version) || !Number.isFinite(data.fieldUnitLy) || data.fieldUnitLy <= 0 ||
        !Array.isArray(data.rotation) || data.rotation.length !== 3 || !data.rotation.every(Number.isFinite)) {
        throw Error('Invalid galaxy definition: positive physical field-unit length and finite XYZ rotation are required.');
    }
    const field = readField(data.field);
    if(data.version!==3&&data.channels!==undefined)throw Error('Channel bindings require galaxy recipe version 3.');
    const channels=data.version===3?readChannelModel(data.channels,field):null;
    if(channels&&channels.mode!=='legacy'&&(data.emissivity??0)!==0)throw Error('Explicit channel bindings cannot also use legacy emissivity.');
    const extension=data.version>=2||data.operators!==undefined||data.groups!==undefined||data.emissivity!==undefined?readOperators(data,field):null;
    if(data.version!==3&&extension?.operators.some(o=>o.kind==='mask'))throw Error('Local masks require galaxy recipe version 3.');
    return { version: channels?3:extension?2:1, fieldUnitLy: data.fieldUnitLy, rotation: [...data.rotation],...(channels?{channels}:{}),
        ...(extension??{}),field: {
        version: 1, seed: field.seed, irregularity: field.irregularity,
        detail: { strength: field.detail.strength, octaves: field.detail.octaves },
        edits: field.edits.map(({ x, y, z, radius, amount }) => ({ x, y, z, radius, amount })),
        components: field.components.map(c => ({ id: c.id, name: c.name, kind: c.kind, enabled: c.enabled,
            density: c.density, center: [...c.center], rotation: [...c.rotation], scale: [...c.scale],
            parameters: [...c.parameters], textured: c.textured,
            ...(c.radius===undefined?{}:{radius:c.radius}),
            ...(/** @type {import('./field.js').Component & {groupId?:string}} */(c).groupId===undefined?{}:{groupId:/** @type {import('./field.js').Component & {groupId?:string}} */(c).groupId}),
            ...(c.envelope === undefined ? {} : { envelope: c.envelope }),
            ...(c.curve === undefined ? {} : { curve: { closed: c.curve.closed,
                points: c.curve.points.map(p => ({ position: [...p.position], width: p.width, thickness: p.thickness, strength: p.strength })) } }) }))
    } };
}
