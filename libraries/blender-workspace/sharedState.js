// @ts-check
/** @typedef {import('./layout.js').Json} Json */
/** @typedef {ReturnType<typeof createSharedState>} SharedState */

/** Application-owned values, addressed by project/document/object keys rather than area IDs.
 * Editors opt in to individual values. Cameras, scroll positions and layout stay local.
 * Pass the same store to workspaces that edit the same content.
 * @param {Record<string, Json>} [initial]
 */
export function createSharedState(initial = {}) {
    const values = new Map(Object.entries(structuredClone(initial)));
    /** @type {Set<(key: string) => void>} */
    const listeners = new Set();
    return {
        /** Read or seed a value. Seeding never overwrites existing shared content.
         * @param {string} key @param {Json} fallback @returns {Json} */
        get(key, fallback) {
            if (!values.has(key)) values.set(key, structuredClone(fallback));
            return structuredClone(/** @type {Json} */ (values.get(key)));
        },
        /** @param {string} key @param {Json} value */
        set(key, value) {
            const next = structuredClone(value);
            if (JSON.stringify(values.get(key)) === JSON.stringify(next)) return;
            values.set(key, next);
            for (const listener of [...listeners]) listener(key);
        },
        /** Subscribe to all updates; filter by the content keys your editor displays.
         * Call the returned function in the editor's dispose method.
         * @param {(key: string) => void} listener */
        subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
        snapshot() { return Object.fromEntries([...values].map(([key, value]) => [key, structuredClone(value)])); }
    };
}
