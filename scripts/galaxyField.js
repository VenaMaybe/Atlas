// @ts-check
import { fieldBounds, sampleField, clampDensity } from '../libraries/galaxy/field.js';
import { maxGalaxies } from '../libraries/galaxy/definition.js';
import { sampleChannels, operatorBounds } from '../libraries/galaxy/operators.js';
import { createCoordinateResolver, isEntityPlaced } from './celestialScene.js';
import { convertDistance } from './units.js';
import {channelMode} from '../libraries/galaxy/channelLayout.js';
import {channelUnits} from '../libraries/galaxy/channelModel.js';
import {densityOf} from './densityOwnership.js';
import {composeSceneOperations} from './sceneDensity.js';

/** @typedef {import('./projectData.js').Position} Position */
/** @typedef {{id:string, definition:import('../libraries/galaxy/definition.js').GalaxyDefinition & {sceneSources?:import('../libraries/galaxy/spatial.js').Source[]},
 * position:Position, fieldUnitRoot:number, bounds:{min:number[],max:number[]}}} WorldGalaxy */

/** XYZ Euler transform, matching the canonical component convention.
 * @param {number[]} p @param {number[]} rotation @param {boolean} [inverse] */
export function rotateGalaxy(p, rotation, inverse = false) {
    let [x, y, z] = p;
    const [rx, ry, rz] = rotation;
    /** @param {number} a @param {number} b @param {number} angle */
    const turn = (a, b, angle) => [a * Math.cos(angle) - b * Math.sin(angle), a * Math.sin(angle) + b * Math.cos(angle)];
    if (inverse) { [y,z] = turn(y,z,-rx); [z,x] = turn(z,x,-ry); [x,y] = turn(x,y,-rz); }
    else { [x,y] = turn(x,y,rz); [z,x] = turn(z,x,ry); [y,z] = turn(y,z,rx); }
    return [x,y,z];
}

/** @param {WorldGalaxy} galaxy @param {number[]} p @returns {Position} */
export function galaxyToWorld(galaxy, p) {
    const q = rotateGalaxy(p, galaxy.definition.rotation).map(n => n * galaxy.fieldUnitRoot);
    return { x: galaxy.position.x + q[0], y: galaxy.position.y + q[1], z: galaxy.position.z + q[2] };
}
/** Subtract in double precision before local rotation and float32 GPU upload.
 * @param {WorldGalaxy} galaxy @param {Position} p */
export function worldToGalaxy(galaxy, p) {
    return rotateGalaxy([(p.x-galaxy.position.x)/galaxy.fieldUnitRoot,
        (p.y-galaxy.position.y)/galaxy.fieldUnitRoot, (p.z-galaxy.position.z)/galaxy.fieldUnitRoot], galaxy.definition.rotation, true);
}

/** No scene, renderer or hierarchy filtering; every placed field owner contributes.
 * @param {import('./projectData.js').Project} project
 * @param {Map<string,Position>|null} [previews] @returns {WorldGalaxy[]} */
export function resolveDensityOwners(project, previews = null) {
    const groups = [...project.celestialGroups,...project.celestialObjects.filter(o=>o.densityTarget===undefined&&!o.density?.field.components.some(c=>c.density<0))].filter(g => densityOf(g));
    if (groups.length > maxGalaxies) throw Error(`This version supports up to ${maxGalaxies} density-owning groups; none were discarded.`);
    const resolver = createCoordinateResolver(project);
    return groups.filter(g => isEntityPlaced(project,g.id)).sort((a,b) => a.id.localeCompare(b.id)).map(group => {
        const definition=densityOf(group);if(!definition)throw Error('Missing density definition.');
        const bounds = operatorBounds(definition,fieldBounds(definition.field));
        return { id: group.id, definition, position: previews?.get(group.id) ?? resolver.positionOf(group.id),
            fieldUnitRoot: convertDistance(definition.fieldUnitLy,'ly',resolver.rootUnit), bounds };
    });
}
/** Compile explicit scene operation scopes without making authored wrapper groups.
 * @param {import('./projectData.js').Project} project @param {Map<string,Position>|null} [previews] */
export function resolveGalaxies(project,previews=null){return composeSceneOperations(project,resolveDensityOwners(project,previews),previews);}
/** Generic scene-field API; historical galaxy names remain compatible. */
export const resolveDensityFields=resolveGalaxies;

/** Canonical composition: each recipe retains its clamp/ordered edits, followed by
 * a world sum and clamp BEFORE integration/contours. Ownership order is irrelevant.
 * @param {WorldGalaxy[]} galaxies @param {Position} p @param {number} [footprintRoot] */
export function sampleWorldDensity(galaxies, p, footprintRoot = 0) {
    if(galaxies.some(g=>channelMode(g.definition)!=='legacy'))throw Error('Use sampleWorldChannels with an explicit mode for nonlegacy fields.');
    let sum = 0;
    for (const galaxy of galaxies) sum += sampleChannels(galaxy.definition,
        /** @type {[number,number,number]} */ (worldToGalaxy(galaxy,p)), footprintRoot / galaxy.fieldUnitRoot).stellar;
    return clampDensity(sum);
}

/** Unit-preserving canonical query for mixed scenes. Unlike the scalar legacy
 * convenience API, this query never adds watts or extinction to relative strength.
 * @param {WorldGalaxy[]} galaxies @param {Position} p
 * @param {import('../libraries/galaxy/channelModel.js').ChannelMode} mode @param {number} [footprintRoot] */
export function sampleWorldChannels(galaxies,p,mode,footprintRoot=0){
    channelUnits(mode);if(![p.x,p.y,p.z,footprintRoot].every(Number.isFinite)||footprintRoot<0)throw Error('Finite coordinates and a nonnegative footprint are required.');
    const value={stellar:0,emission:0,dust:0};
    for(const galaxy of galaxies)if(channelMode(galaxy.definition)===mode){const sample=sampleChannels(galaxy.definition,/** @type {[number,number,number]} */(worldToGalaxy(galaxy,p)),footprintRoot/galaxy.fieldUnitRoot);value.stellar+=sample.stellar;value.emission+=sample.emission;value.dust+=sample.dust;}
    if(mode==='legacy')value.stellar=clampDensity(value.stellar);return value;
}

/** Physical support, independent of current grid/camera scale.
 * @param {WorldGalaxy} galaxy */
export function galaxyWorldBounds(galaxy) {
    const min = [Infinity,Infinity,Infinity], max = [-Infinity,-Infinity,-Infinity];
    for (const x of [galaxy.bounds.min[0],galaxy.bounds.max[0]]) for (const y of [galaxy.bounds.min[1],galaxy.bounds.max[1]]) for (const z of [galaxy.bounds.min[2],galaxy.bounds.max[2]]) {
        const p = galaxyToWorld(galaxy,[x,y,z]);
        [p.x,p.y,p.z].forEach((n,i) => { min[i] = Math.min(min[i],n); max[i] = Math.max(max[i],n); });
    }
    return {min,max};
}
