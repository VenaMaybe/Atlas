// @ts-check
/** One active tool across linked views.
 * @template {string} T @param {T} initial @param {() => void} cancelTools */
export function createToolState(initial,cancelTools) {
    /** @type {T} */
    let active = initial;
    /** @type {Set<() => void>} */
    const listeners = new Set();
    return {
        get: () => active,
        /** @param {T} tool */
        set(tool) {
            if (tool === active) return;
            cancelTools(); active = tool;
            for (const listener of listeners) listener();
        },
        /** @param {() => void} listener */
        subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; }
    };
}
