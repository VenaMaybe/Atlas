// @ts-check
import { emptyProject, validateProject, readPosition, CUSTOM_AXES, GALACTIC_SPACE_ID } from "./projectData.js";
import { isDistanceUnit } from "./units.js";
export { GALACTIC_SPACE_ID } from "./projectData.js";
/** @typedef {import('./projectData.js').Position} Position */
/** @typedef {import('./projectData.js').CoordinateSpace} CoordinateSpace */
/** @typedef {import('./projectData.js').StarSystem} StarSystem */
/**
 * @typedef {object} WorldChange
 * @property {'system-added' | 'system-updated' | 'system-removed' | 'space-added' | 'project-updated' | 'project-replaced'} type
 * @property {StarSystem} [system]
 * @property {CoordinateSpace} [space]
 */

/** Plain world data. No meshes, DOM, selection or history stored here. */
export function createWorldStore() {
    let project = emptyProject();
    /** @type {Set<(change: WorldChange) => void>} */
    const listeners = new Set();
    /** @param {WorldChange} change */
    function notify(change) {
        for (const listener of listeners) {
            listener(structuredClone(change));
        }
    }
    /** Atomic replacement: invalid data cannot partially modify the store. @param {unknown} value */
    function replaceProject(value) {
        const validated = validateProject(value);
        project = validated;
        notify({ type: "project-replaced" });
    }

    /** Restore history or merge an import without recreating unchanged visuals.
     * Validate first, then publish changes against the complete new state.
     * @param {unknown} value
     */
    function restoreSnapshot(value) {
        const next = validateProject(value);
        const previous = project;
        project = next;

        const metadataChanged = JSON.stringify([previous.project, previous.spaces, previous.sources]) !==
            JSON.stringify([next.project, next.spaces, next.sources]);
        if (metadataChanged) notify({ type: "project-updated" });

        const oldSystems = new Map(previous.systems.map(system => [system.id, system]));
        const newSystems = new Map(next.systems.map(system => [system.id, system]));
        for (const system of previous.systems) {
            if (!newSystems.has(system.id)) notify({ type: "system-removed", system });
        }
        for (const system of next.systems) {
            const old = oldSystems.get(system.id);
            if (!old) notify({ type: "system-added", system });
            else if (JSON.stringify(old) !== JSON.stringify(system)) {
                notify({ type: "system-updated", system });
            }
        }
    }

    /** @param {{title: string, description: string}} details */
    function updateProjectDetails(details) {
        if (!details.title.trim()) throw new Error("Project title must not be empty.");
        project.project = { title: details.title.trim(), description: details.description };
        notify({ type: "project-updated" });
    }
    /** @param {string} id @returns {CoordinateSpace | null} */
    function getSpace(id) {
        return structuredClone(project.spaces.find(space => space.id === id) ?? null);
    }
    /** @param {string} id @returns {StarSystem | null} */
    function getSystem(id) {
        return structuredClone(project.systems.find(system => system.id === id) ?? null);
    }
    /** @param {string} [spaceId] */
    function getSystems(spaceId) {
        return structuredClone(project.systems.filter(system => spaceId === undefined || system.spaceId === spaceId));
    }
    /** @param {string} name @param {string} unit @param {string | null} [parentSystemId] */
    function addSpace(name, unit, parentSystemId = null) {
        if (!isDistanceUnit(unit)) throw new Error("Unsupported distance unit.");
        if (parentSystemId !== null && !getSystem(parentSystemId)) throw new Error("The parent system does not exist.");
        /** @type {CoordinateSpace} */
        const space = { id: crypto.randomUUID(), name, unit, parentSystemId, frame: "custom",
            origin: "Local origin", axes: CUSTOM_AXES, epoch: null };
        project.spaces.push(space);
        notify({ type: "space-added", space });
        return structuredClone(space);
    }
    /** @param {string} name @param {Position} position @param {string} [spaceId] */
    function addSystem(name, position, spaceId = GALACTIC_SPACE_ID) {
        if (!getSpace(spaceId)) throw new Error("Unknown coordinate space.");
        const system = { id: crypto.randomUUID(), name, spaceId, position: readPosition(position), notes: "", source: null };
        project.systems.push(system);
        notify({ type: "system-added", system });
        return structuredClone(system);
    }
    /** Source measurements are immutable through the inspector. @param {string} id
     * @param {{name?: string, notes?: string, position?: Position}} changes */
    function updateSystem(id, changes) {
        const index = project.systems.findIndex(s => s.id === id);
        if (index < 0) throw new Error("Unknown star system.");
        const previous = project.systems[index];
        const system = { ...previous, name: changes.name ?? previous.name, notes: changes.notes ?? previous.notes,
            position: changes.position ? readPosition(changes.position) : previous.position };
        project.systems[index] = system;
        notify({ type: "system-updated", system });
        return structuredClone(system);
    }
    /** @param {string} id */
    function removeSystem(id) {
        const system = project.systems.find(s => s.id === id);
        if (!system) return false;
        if (project.spaces.some(s => s.parentSystemId === id)) throw new Error("A system with an internal coordinate space cannot be removed yet.");
        project.systems = project.systems.filter(s => s.id !== id);
        notify({ type: "system-removed", system });
        return true;
    }
    /** @param {(change: WorldChange) => void} listener */
    function subscribe(listener) {
        listeners.add(listener);
        return () => { listeners.delete(listener); };
    }

    function getSnapshot() {
        return structuredClone(project);
    }

    return {
        addSpace, getSpace, addSystem, getSystem, getSystems, updateSystem, removeSystem,
        updateProjectDetails, subscribe, getSnapshot, replaceProject, restoreSnapshot
    };
}
/** @typedef {ReturnType<typeof createWorldStore>} WorldStore */
