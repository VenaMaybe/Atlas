// @ts-check
import { placementBehavior } from './entityPlacement.js';

/** Manual placement candidates in parent-first order. Main and attached entries inherit location.
 * @param {import('./projectData.js').Project} project */
export function getUnplacedItems(project) {
    const entities = [...project.celestialGroups, ...project.celestialObjects];
    /** @type {Map<string|null, import('./projectData.js').CelestialEntity[]>} */
    const children = new Map();
    for (const entity of entities) {
        const siblings = children.get(entity.parentGroupId) ?? [];
        siblings.push(entity); children.set(entity.parentGroupId, siblings);
    }
    /** @type {{entity:import('./projectData.js').CelestialEntity, parent:import('./projectData.js').CelestialEntity|null, path:string, blocked:boolean, blocker:import('./projectData.js').CelestialEntity|null}[]} */
    const items = [];
    /** @param {import('./projectData.js').CelestialEntity|null} parent @param {string[]} path
     * @param {boolean} parentPlaced @param {import('./projectData.js').CelestialEntity|null} blocker */
    function visit(parent, path, parentPlaced, blocker) {
        for (const entity of children.get(parent?.id ?? null) ?? []) {
            const manual = placementBehavior(entity) === 'manual', placed = parentPlaced && entity.placed !== false;
            if (manual && !placed) {
                items.push({ entity, parent, path: path.join(' › '), blocked: !parentPlaced, blocker });
            }
            visit(entity, [...path, entity.name], placed, manual && entity.placed === false ? entity : blocker);
        }
    }
    visit(null, [], true, null);
    return items;
}
