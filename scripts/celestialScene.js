// @ts-check
import { isSpatialEntity } from "./entityPlacement.js";
import { convertDistance } from "./units.js";
import { densityOf } from "./densityOwnership.js";
/** @typedef {import('./projectData.js').Project} Project */
/** @typedef {import('./projectData.js').Position} Position */

/** Organizational membership never participates in these coordinate calculations.
 * Only coordinate-space anchors determine where a body/group physically is.
 * @param {Project} project
 */
export function createCoordinateResolver(project) {
    const entities = new Map([...project.celestialGroups, ...project.celestialObjects].map(entity => [entity.id, entity]));
    const spaces = new Map(project.spaces.map(space => [space.id, space]));
    const root = spaces.get("galaxy");
    if (!root) throw new Error("Missing root coordinate space.");
    const rootUnit = root.unit;
    /** @type {Map<string, Position>} */
    const positions = new Map();
    const visiting = new Set();

    /** @param {string} id @returns {Position} */
    function positionOf(id) {
        const cached = positions.get(id);
        if (cached) return { ...cached };
        const entity = entities.get(id);
        if (!entity) throw new Error(`Unknown celestial entity: ${id}`);
        if (visiting.has(id)) throw new Error("Cyclic coordinate-space anchors.");
        visiting.add(id);
        const position = toWorld(entity.position, entity.spaceId);
        positions.set(id, position);
        visiting.delete(id);
        return { ...position };
    }

    /** @param {Position} position @param {string} spaceId @returns {Position} */
    function toWorld(position, spaceId) {
        const space = spaces.get(spaceId);
        if (!space) throw new Error("Unknown coordinate space.");
        const origin = space.parentGroupId ? positionOf(space.parentGroupId) : { x: 0, y: 0, z: 0 };
        return {
            x: origin.x + convertDistance(position.x, space.unit, rootUnit),
            y: origin.y + convertDistance(position.y, space.unit, rootUnit),
            z: origin.z + convertDistance(position.z, space.unit, rootUnit)
        };
    }

    /** @param {Position} position @param {string} spaceId @returns {Position} */
    function fromWorld(position, spaceId) {
        const space = spaces.get(spaceId);
        if (!space) throw new Error("Unknown coordinate space.");
        const origin = space.parentGroupId ? positionOf(space.parentGroupId) : { x: 0, y: 0, z: 0 };
        return {
            x: convertDistance(position.x - origin.x, rootUnit, space.unit),
            y: convertDistance(position.y - origin.y, rootUnit, space.unit),
            z: convertDistance(position.z - origin.z, rootUnit, space.unit)
        };
    }

    return { positionOf, toWorld, fromWorld, rootUnit };
}

/** @param {Project} project @param {string} groupId */
export function getDescendantIds(project, groupId) {
    const entities = [...project.celestialGroups, ...project.celestialObjects];
    const ids = new Set();
    const pending = [groupId];
    while (pending.length) {
        const parent = pending.pop();
        for (const entity of entities) {
            if (entity.parentGroupId === parent && !ids.has(entity.id)) {
                ids.add(entity.id);
                pending.push(entity.id);
            }
        }
    }
    return ids;
}

/** Representation is independent of focus and does not alter saved records.
 * @param {Project} project @param {'expanded' | 'primary'} defaultMode
 */
export function getRenderEntries(project, defaultMode) {
    const entities = [...project.celestialGroups, ...project.celestialObjects];
    /** @type {{entity: import('./projectData.js').CelestialEntity, selectionId: string}[]} */
    const entries = [];

    const placed = (/** @type {import('./projectData.js').CelestialEntity} */ entity) => entity.placed !== false;
    /** @param {import('./projectData.js').CelestialEntity} entity */
    function visit(entity) {
        if (!placed(entity) || !isSpatialEntity(entity)) return;
        if (entity.kind === "celestialObject") {
            entries.push({ entity, selectionId: entity.id });
            for (const child of entities.filter(child => child.parentGroupId === entity.id)) visit(child);
            return;
        }
        const children = entities.filter(child => child.parentGroupId === entity.id && placed(child) && isSpatialEntity(child));
        const mode = entity.displayMode === "inherit" ? defaultMode : entity.displayMode;
        // A field owner's center remains selectable even when it contains scene children.
        if (entity.type === 'galaxy' || densityOf(entity)) {
            entries.push({entity,selectionId:entity.id});
            if (mode === 'expanded') for (const child of children) visit(child);
            return;
        }
        if (mode === "expanded" && children.length) {
            for (const child of children) visit(child);
            return;
        }
        const descendants = getDescendantIds(project, entity.id);
        const bodies = project.celestialObjects.filter(body => descendants.has(body.id) && placed(body) && isSpatialEntity(body));
        const primary = bodies.filter(body => entity.primaryObjectIds.includes(body.id));
        if (primary.length) {
            for (const body of primary) entries.push({ entity: body, selectionId: entity.id });
        } else {
            // Collapsed groups use their own symbol unless primary bodies were explicitly chosen.
            entries.push({ entity, selectionId: entity.id });
        }
    }

    for (const entity of entities.filter(entity => entity.parentGroupId === null)) visit(entity);
    return entries;
}

/** A child with local coordinates still waits for its unplaced ancestors.
 * @param {Project} project @param {string} id
 */
export function isEntityPlaced(project, id) {
    const entities = new Map([...project.celestialGroups, ...project.celestialObjects].map(entity => [entity.id, entity]));
    let entity = entities.get(id);
    while (entity) {
        if (entity.placed === false) return false;
        entity = entity.parentGroupId ? entities.get(entity.parentGroupId) : undefined;
    }
    return entities.has(id);
}
