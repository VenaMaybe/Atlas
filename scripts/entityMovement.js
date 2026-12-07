// @ts-check
import { createCoordinateResolver, getDescendantIds, isEntityPlaced } from './celestialScene.js';
import { placementBehavior } from './entityPlacement.js';
import { convertDistance } from './units.js';
import {parseGalaxyTarget,rootGalaxyTargets,galaxyTargetPosition,setGalaxyTargetPosition} from './galaxyTargets.js';

/** Plan one translation in root scene units without changing records or hierarchy.
 * @param {import('./projectData.js').Project} project
 * @param {string[]} ids
 */
export function createEntityMovePlan(project, ids) {
    const refs=rootGalaxyTargets(project,ids.filter(id=>parseGalaxyTarget(id))),world=ids.filter(id=>!parseGalaxyTarget(id));
    if(!ids.some(id=>parseGalaxyTarget(id)))return createWorldMovePlan(project,ids);
    for(const id of ids.filter(id=>parseGalaxyTarget(id)))galaxyTargetPosition(project,id);
    const worldPlan=world.length?createWorldMovePlan(project,world):null,positions=new Map(refs.map(id=>[id,galaxyTargetPosition(project,id)]));
    return {positions(/** @type {import('./projectData.js').Position} */delta){const next=new Map(worldPlan?.positions(delta));for(const [id,p] of positions)next.set(id,{x:p.x+delta.x,y:p.y+delta.y,z:p.z+delta.z});return next;},
        translate(/** @type {import('./projectData.js').Position} */delta){if(![delta.x,delta.y,delta.z].every(Number.isFinite))throw Error('Move distance must be finite.');const next=worldPlan?.translate(delta)??structuredClone(project);for(const [id,p] of positions)setGalaxyTargetPosition(next,id,{x:p.x+delta.x,y:p.y+delta.y,z:p.z+delta.z});return next;}};
}
/** @param {import('./projectData.js').Project} project @param {string[]} ids */
function createWorldMovePlan(project,ids){
    const records = [...project.celestialGroups, ...project.celestialObjects];
    const entities = new Map(records.map(entity => [entity.id, entity]));
    const selected = new Set(ids);
    const roots = [...selected].filter(id => {
        const entity = entities.get(id);
        if (!entity) throw new Error('Unknown selected object.');
        let parent = entity.parentGroupId;
        while (parent) {
            if (selected.has(parent)) return false;
            parent = entities.get(parent)?.parentGroupId ?? null;
        }
        return true;
    });
    if (!roots.length) throw new Error('Select an object to move.');
    const affected = new Set(roots);
    for (const id of roots) {
        const entity = /** @type {import('./projectData.js').CelestialEntity} */ (entities.get(id));
        if (!isEntityPlaced(project, id)) throw new Error('Place this object before moving it.');
        if (placementBehavior(entity) !== 'manual') throw new Error('This object inherits its position. Move its parent or remove its Main/attached tag first.');
        for (const child of getDescendantIds(project, id)) affected.add(child);
    }
    const spaces = new Map(project.spaces.map(space => [space.id, space]));
    // Coordinate-space dependents follow their anchor even outside its membership tree.
    let changed = true;
    while (changed) {
        changed = false;
        for (const entity of records) {
            const anchor = spaces.get(entity.spaceId)?.parentGroupId;
            if (anchor && affected.has(anchor) && !affected.has(entity.id)) {
                affected.add(entity.id); changed = true;
            }
        }
    }
    const resolver = createCoordinateResolver(project);
    const placed = records.filter(entity => affected.has(entity.id) && isEntityPlaced(project, entity.id));
    const positions = new Map(placed.map(entity => [entity.id, resolver.positionOf(entity.id)]));
    return {
        /** Preview only: every affected body moves by the same physical delta.
         * @param {import('./projectData.js').Position} delta */
        positions(delta) {
            return new Map([...positions].map(([id, position]) => [id,
                { x: position.x + delta.x, y: position.y + delta.y, z: position.z + delta.z }]));
        },
        /** Apply local deltas only where the coordinate anchor is not already moving.
         * @param {import('./projectData.js').Position} delta */
        translate(delta) {
            if (![delta.x, delta.y, delta.z].every(Number.isFinite)) throw new Error('Move distance must be finite.');
            const next = structuredClone(project);
            for (const entity of [...next.celestialGroups, ...next.celestialObjects]) {
                if (!positions.has(entity.id)) continue;
                const space = spaces.get(entity.spaceId);
                if (!space) throw new Error('Missing coordinate space.');
                if (space.parentGroupId && affected.has(space.parentGroupId)) continue;
                // Add the converted delta directly, preserving tiny local coordinates.
                entity.position = {
                    x: entity.position.x + convertDistance(delta.x, resolver.rootUnit, space.unit),
                    y: entity.position.y + convertDistance(delta.y, resolver.rootUnit, space.unit),
                    z: entity.position.z + convertDistance(delta.z, resolver.rootUnit, space.unit)
                };
            }
            return next;
        }
    };
}
