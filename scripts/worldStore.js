// @ts-check

/** Plain data only: no Three.js objects or DOM dependencies. */
/** @typedef {{x: number, y: number, z: number}} Position */
/**
 * A coordinate space defines containment and units, independently of camera focus.
 * @typedef {object} CoordinateSpace
 * @property {string} id
 * @property {string} name
 * @property {string} unit Distance unit, e.g. "ly" or "au".
 * @property {string | null} parentSystemId Null for the galaxy; a system ID for an internal space.
 */
/**
 * Position belongs to spaceId; Y is height. Neighbors do not own one another.
 * @typedef {object} StarSystem
 * @property {string} id
 * @property {string} name
 * @property {string} spaceId
 * @property {Position} position
 */
/**
 * @typedef {object} WorldChange
 * @property {"system-added" | "system-updated" | "system-removed" | "space-added"} type
 * @property {StarSystem} [system]
 * @property {CoordinateSpace} [space]
 */

export const GALACTIC_SPACE_ID = "galaxy";

/** @param {Position} position */
function copyPosition(position) {
    if (![position.x, position.y, position.z].every(Number.isFinite)) {
        throw new Error("Position coordinates must be finite numbers.");
    }
    return { x: position.x, y: position.y, z: position.z };
}

/**
 * In-memory world. Returned records are copies; edit through store methods.
 * subscribe() connects visuals and future persistence to committed edits.
 */
export function createWorldStore() {
    /** @type {Map<string, StarSystem>} */
    const systems = new Map();
    /** @type {Map<string, CoordinateSpace>} */
    const spaces = new Map([[GALACTIC_SPACE_ID, {
        id: GALACTIC_SPACE_ID, name: "Galactic space", unit: "ly", parentSystemId: null
    }]]);
    /** @type {Set<(change: WorldChange) => void>} */
    const listeners = new Set();

    /** @param {WorldChange} change */
    function notify(change) {
        for (const listener of listeners) listener(structuredClone(change));
    }

    /**
     * Create a coordinate space. Future body records can reference a system's local space.
     * This does not turn neighboring systems into children of the editing origin.
     * @param {string} name
     * @param {string} unit
     * @param {string | null} [parentSystemId]
     * @returns {CoordinateSpace}
     */
    function addSpace(name, unit, parentSystemId = null) {
        if (parentSystemId !== null && !systems.has(parentSystemId)) {
            throw new Error("The parent system does not exist.");
        }
        const space = { id: crypto.randomUUID(), name, unit, parentSystemId };
        spaces.set(space.id, space);
        notify({ type: "space-added", space });
        return structuredClone(space);
    }

    /** @param {string} id @returns {CoordinateSpace | null} */
    function getSpace(id) {
        const space = spaces.get(id);
        return space ? structuredClone(space) : null;
    }

    /** @param {string} name @param {Position} position @param {string} [spaceId] @returns {StarSystem} */
    function addSystem(name, position, spaceId = GALACTIC_SPACE_ID) {
        if (!spaces.has(spaceId)) throw new Error("Unknown coordinate space.");
        const system = { id: crypto.randomUUID(), name, spaceId, position: copyPosition(position) };
        systems.set(system.id, system);
        notify({ type: "system-added", system });
        return structuredClone(system);
    }

    /** @param {string} id @returns {StarSystem | null} */
    function getSystem(id) {
        const system = systems.get(id);
        return system ? structuredClone(system) : null;
    }

    /** @param {string} [spaceId] @returns {StarSystem[]} */
    function getSystems(spaceId) {
        return structuredClone([...systems.values()].filter(system =>
            spaceId === undefined || system.spaceId === spaceId));
    }

    /**
     * Edit saved facts; subscribers receive the resulting record.
     * @param {string} id
     * @param {{name?: string, position?: Position}} changes
     * @returns {StarSystem}
     */
    function updateSystem(id, changes) {
        const existing = systems.get(id);
        if (!existing) throw new Error("Unknown star system.");
        const system = {
            ...existing,
            name: changes.name ?? existing.name,
            position: changes.position ? copyPosition(changes.position) : existing.position
        };
        systems.set(id, system);
        notify({ type: "system-updated", system });
        return structuredClone(system);
    }

    /** @param {string} id @returns {boolean} */
    function removeSystem(id) {
        const system = systems.get(id);
        if (!system) return false;
        if ([...spaces.values()].some(space => space.parentSystemId === id)) {
            throw new Error("A system with an internal coordinate space cannot be removed yet.");
        }
        systems.delete(id);
        notify({ type: "system-removed", system });
        return true;
    }

    /** @param {(change: WorldChange) => void} listener */
    function subscribe(listener) {
        listeners.add(listener);
        return () => { listeners.delete(listener); };
    }

    /** Serializable boundary for a future save-file/backend adapter. No automatic saving yet. */
    function getSnapshot() {
        return structuredClone({ version: 1, spaces: [...spaces.values()], systems: [...systems.values()] });
    }

    return { addSpace, getSpace, addSystem, getSystem, getSystems, updateSystem, removeSystem, subscribe, getSnapshot };
}

/** @typedef {ReturnType<typeof createWorldStore>} WorldStore */
