// @ts-check
import { emptyProject, validateProject, readPosition, unknownProperties, CUSTOM_AXES, GALACTIC_SPACE_ID } from "./projectData.js";
import { createCoordinateResolver, getDescendantIds } from "./celestialScene.js";
import { isDistanceUnit } from "./units.js";
import { templateGalaxy } from '../libraries/galaxy/definition.js';
export { GALACTIC_SPACE_ID } from "./projectData.js";
/** @typedef {import('./projectData.js').Position} Position */
/** @typedef {import('./projectData.js').CoordinateSpace} CoordinateSpace */
/** @typedef {import('./projectData.js').CelestialEntity} CelestialEntity */
/** @typedef {import('./projectData.js').CelestialGroup} CelestialGroup */
/** @typedef {import('./projectData.js').CelestialObject} CelestialObject */
/** @typedef {{type: 'entity-added' | 'entity-updated' | 'entity-removed' | 'project-updated' | 'project-replaced' | 'atlas-updated', entity?: CelestialEntity}} WorldChange */
/** @typedef {{placed?: boolean, tags?: string[], name?: string, notes?: string, position?: Position, type?: string, parentGroupId?: string | null, properties?: import('./projectData.js').PhysicalProperties, primaryObjectIds?: string[], displayMode?: import('./projectData.js').GroupDisplay, galaxy?: import('../libraries/galaxy/definition.js').GalaxyDefinition, density?: import('../libraries/galaxy/definition.js').GalaxyDefinition, densityTarget?:string|null}} EntityChanges */

/** Plain world records. Group membership and coordinate anchors are separate relationships. */
export function createWorldStore() {
    let project = emptyProject();
    const revisions = { world: 0, atlas: 0 };
    /** @type {Set<(change: WorldChange) => void>} */
    const listeners = new Set();

    /** @param {WorldChange} change */
    function notify(change) {
        for (const listener of listeners) listener(structuredClone(change));
    }

    /** Atomic replacement is reserved for opening a different project. @param {unknown} value */
    function replaceProject(value) {
        project = validateProject(value);
        revisions.world++; revisions.atlas++;
        notify({ type: "project-replaced" });
    }

    /** Publish changes after the entire new world is validated and committed. @param {unknown} value */
    function restoreSnapshot(value) {
        const next = validateProject(value);
        const previous = project;
        project = next;
        const atlasChanged=JSON.stringify(previous.atlas) !== JSON.stringify(next.atlas);
        if (atlasChanged) revisions.atlas++;
        if (JSON.stringify({...previous,atlas:null}) !== JSON.stringify({...next,atlas:null})) revisions.world++;
        if (atlasChanged) notify({type:'atlas-updated'});
        if (JSON.stringify([previous.project, previous.spaces, previous.sources, previous.sceneYAML, previous.sceneBindings]) !==
            JSON.stringify([next.project, next.spaces, next.sources, next.sceneYAML, next.sceneBindings])) notify({ type: "project-updated" });
        const oldEntities = new Map([...previous.celestialGroups, ...previous.celestialObjects].map(entity => [entity.id, entity]));
        const newEntities = new Map([...next.celestialGroups, ...next.celestialObjects].map(entity => [entity.id, entity]));
        for (const entity of oldEntities.values()) {
            if (!newEntities.has(entity.id)) notify({ type: "entity-removed", entity });
        }
        for (const entity of newEntities.values()) {
            const old = oldEntities.get(entity.id);
            if (!old) notify({ type: "entity-added", entity });
            else if (JSON.stringify(old) !== JSON.stringify(entity)) notify({ type: "entity-updated", entity });
        }
    }

    /** @param {{title: string, description: string}} details */
    function updateProjectDetails(details) {
        const next = getSnapshot();
        next.project = { title: details.title.trim(), description: details.description };
        restoreSnapshot(next);
    }

    /** Atlas edits share validated snapshots and history with scene edits.
     * @param {import('../libraries/atlas/styles.js').Atlas} atlas */
    function updateAtlas(atlas) { const next=getSnapshot();next.atlas=structuredClone(atlas);restoreSnapshot(next); }

    /** @param {string} id */
    function getSpace(id) { return structuredClone(project.spaces.find(space => space.id === id) ?? null); }
    /** @param {string} id @returns {CelestialEntity | null} */
    function getEntity(id) { return structuredClone([...project.celestialGroups, ...project.celestialObjects].find(entity => entity.id === id) ?? null); }
    function getEntities() { return structuredClone([...project.celestialGroups, ...project.celestialObjects]); }
    /** @param {string} [spaceId] */
    function getCelestialGroups(spaceId) {
        return structuredClone(project.celestialGroups.filter(group => spaceId === undefined || group.spaceId === spaceId));
    }
    function getCelestialObjects() { return structuredClone(project.celestialObjects); }
    /** @param {string | null} parentGroupId */
    function getChildren(parentGroupId) { return getEntities().filter(entity => entity.parentGroupId === parentGroupId); }

    /** @param {string} name @param {string} unit @param {string | null} [parentGroupId] */
    function addSpace(name, unit, parentGroupId = null) {
        if (!isDistanceUnit(unit)) throw new Error("Unsupported distance unit.");
        const next = getSnapshot();
        const space = { id: crypto.randomUUID(), name, unit, parentGroupId, frame: /** @type {const} */ ("custom"),
            origin: parentGroupId ? getEntity(parentGroupId)?.name ?? "Local origin" : "Shared origin", axes: CUSTOM_AXES, epoch: null };
        next.spaces.push(space);
        restoreSnapshot(next);
        return structuredClone(space);
    }

    /** @param {string} name @param {Position} position @param {string} [spaceId]
     * @param {string | null} [parentGroupId] @param {import('./projectData.js').GroupType} [type]
     */
    function addCelestialGroup(name, position, spaceId = GALACTIC_SPACE_ID, parentGroupId = null, type = "stellarSystem") {
        const next = getSnapshot();
        /** @type {CelestialGroup} */
        const group = { id: crypto.randomUUID(), kind: "celestialGroup", name, notes: "", source: null,
            position: readPosition(position), spaceId, parentGroupId, type, primaryObjectIds: [], displayMode: "inherit",
            ...(type === 'galaxy' ? { galaxy: templateGalaxy() } : {}) };
        next.celestialGroups.push(group);
        restoreSnapshot(next);
        return structuredClone(group);
    }

    /** @param {string} name @param {import('./projectData.js').ObjectType} type @param {Position} position
     * @param {string} [spaceId] @param {string | null} [parentGroupId]
     */
    function addCelestialObject(name, type, position, spaceId = GALACTIC_SPACE_ID, parentGroupId = null) {
        const next = getSnapshot();
        /** @type {CelestialObject} */
        const body = { id: crypto.randomUUID(), kind: "celestialObject", name, type, notes: "", source: null,
            position: readPosition(position), spaceId, parentGroupId, properties: unknownProperties() };
        next.celestialObjects.push(body);
        restoreSnapshot(next);
        return structuredClone(body);
    }

    /** @param {string} id @param {EntityChanges} changes */
    function updateEntity(id, changes) {
        const next = getSnapshot();
        const records = [...next.celestialGroups, ...next.celestialObjects];
        const entity = records.find(record => record.id === id);
        if (!entity) throw new Error("Unknown celestial entity.");
        Object.assign(entity, changes);
        // Classification is independent of field ownership. Keep existing contributors.
        if (entity.kind === 'celestialGroup' && changes.type !== undefined) {
            if (entity.type !== 'galaxy' && entity.galaxy) {entity.density=entity.galaxy;delete entity.galaxy;}
            else if(entity.type==='galaxy'&&!entity.density)entity.galaxy ??= templateGalaxy();
        }
        if (changes.primaryObjectIds !== undefined) {
            const descendants = getDescendantIds(next, id);
            if (entity.kind !== "celestialGroup" || changes.primaryObjectIds.some(primaryId =>
                !descendants.has(primaryId) || !next.celestialObjects.some(body => body.id === primaryId))) {
                throw new Error("A primary object must be a descendant body of its celestialGroup.");
            }
        }
        prunePrimaries(next);
        restoreSnapshot(next);
        return getEntity(id);
    }

    /** Select only the outermost items when both a group and its descendants are selected.
     * @param {string[]} ids @param {import('./projectData.js').Project} [snapshot]
     */
    function topLevelIds(ids, snapshot = project) {
        const selected = new Set(ids);
        const entities = [...snapshot.celestialGroups, ...snapshot.celestialObjects];
        return [...selected].filter(id => {
            const entity = entities.find(entity => entity.id === id);
            if (!entity) throw new Error("Unknown selected entity.");
            let parent = entity.parentGroupId;
            while (parent) {
                if (selected.has(parent)) return false;
                parent = [...snapshot.celestialGroups, ...snapshot.celestialObjects].find(group => group.id === parent)?.parentGroupId ?? null;
            }
            return true;
        });
    }

    /** Group existing records without rebasing or moving any member. @param {string[]} ids */
    function groupEntities(ids) {
        const members = topLevelIds(ids);
        if (!members.length) throw new Error("Select objects or celestialGroups to group.");
        const next = getSnapshot();
        const resolver = createCoordinateResolver(next);
        const records = [...next.celestialGroups, ...next.celestialObjects];
        const entities = records.filter(entity => members.includes(entity.id));
        const positions = entities.map(entity => resolver.positionOf(entity.id));
        const center = { x: 0, y: 0, z: 0 };
        for (const position of positions) {
            center.x += position.x / positions.length;
            center.y += position.y / positions.length;
            center.z += position.z / positions.length;
        }
        const parents = new Set(entities.map(entity => entity.parentGroupId));
        const parentGroupId = parents.size === 1 ? entities[0].parentGroupId : null;
        /** @type {CelestialGroup} */
        const group = { id: crypto.randomUUID(), kind: "celestialGroup", name: "New celestialGroup", notes: "", source: null,
            spaceId: GALACTIC_SPACE_ID, position: center, parentGroupId, type: "custom", primaryObjectIds: [], displayMode: "inherit" };
        next.celestialGroups.push(group);
        const localSpace = { ...next.spaces.find(space => space.id === GALACTIC_SPACE_ID),
            id: crypto.randomUUID(), name: `${group.name} local space`, parentGroupId: group.id };
        next.spaces.push(/** @type {CoordinateSpace} */ (localSpace));
        for (const entity of entities) {
            const world = resolver.positionOf(entity.id);
            entity.parentGroupId = group.id;
            entity.spaceId = localSpace.id;
            entity.position = { x: world.x - center.x, y: world.y - center.y, z: world.z - center.z };
        }
        prunePrimaries(next);
        restoreSnapshot(next);
        return structuredClone(group);
    }

    /** Dissolve one container, preserving children and rebasing any space anchored to it.
     * @param {import('./projectData.js').Project} next @param {string} id
     */
    function dissolveGroup(next, id) {
        const group = next.celestialGroups.find(group => group.id === id);
        if (!group) throw new Error("Select a celestialGroup to ungroup.");
        if(next.celestialObjects.some(o=>o.densityTarget===id))throw Error("Retarget operations on this group before ungrouping it.");
        const resolver = createCoordinateResolver(next);
        const ownedSpaces = new Set(next.spaces.filter(space => space.parentGroupId === id).map(space => space.id));
        for (const entity of [...next.celestialGroups, ...next.celestialObjects]) {
            if (entity.parentGroupId === id) entity.parentGroupId = group.parentGroupId;
            if (ownedSpaces.has(entity.spaceId)) {
                entity.position = resolver.fromWorld(resolver.positionOf(entity.id), group.spaceId);
                entity.spaceId = group.spaceId;
            }
        }
        next.spaces = next.spaces.filter(space => !ownedSpaces.has(space.id));
        next.celestialGroups = next.celestialGroups.filter(record => record.id !== id);
    }

    /** @param {string[]} ids */
    function ungroupCelestialGroups(ids) {
        const next = getSnapshot();
        const members = getEntities().filter(entity => ids.includes(entity.parentGroupId ?? "")).map(entity => entity.id);
        for (const id of ids) dissolveGroup(next, id);
        prunePrimaries(next);
        restoreSnapshot(next);
        return members.filter(id => getEntity(id));
    }

    /** Delete groups with their membership descendants. Other anchored records are rebased safely.
     * @param {string[]} ids
     */
    function removeEntities(ids) {
        const next = getSnapshot();
        const removed = new Set(topLevelIds(ids));
        // Targeted operations are deleted with their target, never widened to scene scope.
        let grew=true;while(grew){grew=false;for(const body of next.celestialObjects)if(body.densityTarget&&removed.has(body.densityTarget)&&!removed.has(body.id)){removed.add(body.id);grew=true;}}
        for (const id of [...removed]) {
            if (getEntity(id)) {
                for (const child of getDescendantIds(next, id)) removed.add(child);
            }
        }
        const resolver = createCoordinateResolver(next);
        const removedSpaces = new Set(next.spaces.filter(space => space.parentGroupId && removed.has(space.parentGroupId)).map(space => space.id));
        for (const entity of [...next.celestialGroups, ...next.celestialObjects]) {
            if (!removed.has(entity.id) && removedSpaces.has(entity.spaceId)) {
                entity.position = resolver.positionOf(entity.id);
                entity.spaceId = GALACTIC_SPACE_ID;
            }
        }
        for(const body of next.celestialObjects)if(body.densityTarget&&removed.has(body.densityTarget))removed.add(body.id);
        next.spaces = next.spaces.filter(space => !removedSpaces.has(space.id));
        next.celestialGroups = next.celestialGroups.filter(group => !removed.has(group.id));
        next.celestialObjects = next.celestialObjects.filter(body => !removed.has(body.id));
        prunePrimaries(next);
        restoreSnapshot(next);
        return removed.size;
    }

    /** @param {import('./projectData.js').Project} next */
    function prunePrimaries(next) {
        const ids=new Set([...next.celestialGroups,...next.celestialObjects].map(entity=>entity.id));
        next.atlas.entityOverrides=next.atlas.entityOverrides.filter(entry=>ids.has(entry.entityId));
        for (const group of next.celestialGroups) {
            const descendants = getDescendantIds(next, group.id);
            group.primaryObjectIds = group.primaryObjectIds.filter(id => descendants.has(id) && next.celestialObjects.some(body => body.id === id));
        }
    }

    /** @param {(change: WorldChange) => void} listener */
    function subscribe(listener) {
        listeners.add(listener);
        return () => { listeners.delete(listener); };
    }
    function getSnapshot() { return structuredClone(project); }

    return { getSpace, getEntity, getEntities, getCelestialGroups, getCelestialObjects, getChildren,
        addSpace, addCelestialGroup, addCelestialObject, updateEntity, groupEntities, ungroupCelestialGroups,
        removeEntities, updateProjectDetails, updateAtlas, replaceProject, restoreSnapshot, getSnapshot, subscribe,
        getRevisions:()=>({...revisions}) };
}
/** @typedef {ReturnType<typeof createWorldStore>} WorldStore */
