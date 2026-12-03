// @ts-check
import { createSharedState } from './sharedState.js';

/** Same-origin browser adapter. Use a stable project ID as the namespace: only windows
 * opening that project share values. Each key is persisted separately so unrelated edits
 * in different windows cannot overwrite one another. Layout and local editor state are
 * deliberately excluded. Call dispose when the owning page is finished.
 * @param {string} namespace
 */
export function createBrowserSharedState(namespace) {
    const prefix = `${namespace}/`;
    /** @type {Record<string, import('./layout.js').Json>} */
    const initial = {};
    for (let index = 0; index < localStorage.length; index++) {
        const key = localStorage.key(index);
        if (!key?.startsWith(prefix)) continue;
        try { initial[key.slice(prefix.length)] = JSON.parse(localStorage.getItem(key) ?? 'null'); }
        catch { /* Ignore malformed saved values; editors will seed their defaults. */ }
    }
    const store = createSharedState(initial);
    let receiving = false;
    const unsubscribe = store.subscribe(key => {
        if (!receiving) localStorage.setItem(prefix + key, JSON.stringify(store.get(key, null)));
    });
    /** @param {StorageEvent} event */
    function receive(event) {
        if (event.storageArea !== localStorage || !event.key?.startsWith(prefix)) return;
        // Read the latest stored value, since several queued events may refer to older edits.
        const value = localStorage.getItem(event.key);
        if (value === null) return;
        let next;
        try { next = JSON.parse(value); } catch { return; }
        receiving = true;
        try { store.set(event.key.slice(prefix.length), next); }
        finally { receiving = false; }
    }
    window.addEventListener('storage', receive);
    return {
        ...store,
        /** Persist defaults as well, so a newly opened view reads the same seed.
         * @param {string} key @param {import('./layout.js').Json} fallback */
        get(key, fallback) {
            const value = store.get(key, fallback);
            if (localStorage.getItem(prefix + key) === null) localStorage.setItem(prefix + key, JSON.stringify(value));
            return value;
        },
        dispose() { unsubscribe(); window.removeEventListener('storage', receive); }
    };
}
