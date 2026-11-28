// @ts-check

/**
 * Editor state, separate from world facts. Selection IDs are copied on read/notification.
 * Other tools and a future inspector can share this state without owning selection input.
 */
export function createSelectionState() {
    /** @type {Set<string>} */
    let selected = new Set();
    /** @type {Set<(ids: string[]) => void>} */
    const listeners = new Set();

    /** @param {Iterable<string>} ids */
    function setIds(ids) {
        const next = new Set(ids);
        if (next.size === selected.size && [...next].every(id => selected.has(id))) return;
        selected = next;
        for (const listener of listeners) listener([...selected]);
    }

    /** @param {(ids: string[]) => void} listener */
    function subscribe(listener) {
        listeners.add(listener);
        return () => { listeners.delete(listener); };
    }

    return { getIds: () => [...selected], setIds, clear: () => setIds([]), subscribe };
}

/** @typedef {ReturnType<typeof createSelectionState>} SelectionState */
