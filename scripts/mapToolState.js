// @ts-check
/** @typedef {'interact' | 'move'} MapTool */
/** One active tool across every map window. @param {() => void} cancelTools */
export function createMapToolState(cancelTools) {
    /** @type {MapTool} */
    let active = 'interact';
    /** @type {Set<() => void>} */
    const listeners = new Set();
    return {
        get: () => active,
        /** @param {MapTool} tool */
        set(tool) {
            if (tool === active) return;
            cancelTools(); active = tool;
            for (const listener of listeners) listener();
        },
        /** @param {() => void} listener */
        subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; }
    };
}
