// @ts-check
import { createCoordinateResolver, isEntityPlaced } from './celestialScene.js';
import { placementBehavior, isSpatialEntity } from './entityPlacement.js';
import { projectToView } from './screenProjection.js';

/** Resolve visible markers to editable owners without changing their display mode.
 * A group smaller than a pair of pick handles acts as one target in this view.
 * Entering a container opens it for editing, including all of its ancestors.
 * @param {import('./projectData.js').Project} project
 * @param {{entityId:string,selectionId:string,position:import('./projectData.js').Position}[]} entries
 * @param {string|null} focusId
 * @param {import('./views.js').View} view
 * @param {boolean} [movable] Redirect inherited positions only when starting a move.
 */
export function groupPickTargets(project, entries, focusId, view, movable = true) {
    const records = [...project.celestialGroups, ...project.celestialObjects];
    const entities = new Map(records.map(entity => [entity.id, entity]));
    const resolver = createCoordinateResolver(project);
    const open = new Set();
    for (let entity = focusId ? entities.get(focusId) : undefined; entity;
        entity = entity.parentGroupId ? entities.get(entity.parentGroupId) : undefined) open.add(entity.id);
    const children = new Map();
    for (const entity of records) {
        if (!isSpatialEntity(entity) || !isEntityPlaced(project, entity.id)) continue;
        const list = children.get(entity.parentGroupId) ?? [];
        list.push(entity); children.set(entity.parentGroupId, list);
    }
    /** @type {Map<string, {minX:number,minY:number,maxX:number,maxY:number}|null>} */
    const bounds = new Map();
    /** @param {string} id @returns {{minX:number,minY:number,maxX:number,maxY:number}|null} */
    function extent(id) {
        if (bounds.has(id)) return bounds.get(id) ?? null;
        const point = projectToView(resolver.positionOf(id), view);
        let box = point ? { minX: point.x, minY: point.y, maxX: point.x, maxY: point.y } : null;
        for (const child of children.get(id) ?? []) {
            const other = extent(child.id);
            if (!box || !other) { box = null; break; }
            box.minX = Math.min(box.minX, other.minX); box.minY = Math.min(box.minY, other.minY);
            box.maxX = Math.max(box.maxX, other.maxX); box.maxY = Math.max(box.maxY, other.maxY);
        }
        bounds.set(id, box); return box;
    }
    return entries.map(entry => {
        const entity = entities.get(entry.entityId);
        let owner = entities.get(entry.selectionId);
        // Display proxies belonging to an open container expose their real body.
        if (owner && open.has(owner.id)) owner = entity;
        for (let parent = entity?.parentGroupId ? entities.get(entity.parentGroupId) : undefined; parent;
            parent = parent.parentGroupId ? entities.get(parent.parentGroupId) : undefined) {
            if (open.has(parent.id)) break;
            const box = extent(parent.id);
            if (box && Math.hypot(box.maxX - box.minX, box.maxY - box.minY) <= 32) owner = parent;
        }
        // Main/attached entries cannot be translated independently of their anchor.
        while (movable && owner && placementBehavior(owner) !== 'manual') owner = owner.parentGroupId ? entities.get(owner.parentGroupId) : undefined;
        return owner ? [{ id: owner.id, position: { ...entry.position } }] : [];
    }).flat();
}
