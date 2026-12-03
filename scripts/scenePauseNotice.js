// @ts-check

/** Briefly explain the paused YAML scene at the map where interaction was attempted.
 * Delegation also covers maps opened later in tabs and floating windows.
 * @param {HTMLElement} root
 * @param {import('./yamlDocument.js').YAMLDocument} documentModel
 */
export function createScenePauseNotice(root, documentModel) {
    const events = new AbortController();
    /** @type {Map<HTMLElement, {element:HTMLElement,timer:number}>} */
    const notices = new Map();
    /** @param {HTMLElement} map */
    function hide(map) {
        const notice = notices.get(map);
        if (!notice) return;
        window.clearTimeout(notice.timer); notice.element.remove(); notices.delete(map);
        delete map.dataset.scenePausedNotice;
    }
    function clear() { for (const map of notices.keys()) hide(map); }
    /** @param {Event} event */
    function attemptedInteraction(event) {
        if (!(event.target instanceof Element)) return;
        const map = event.target.closest('.map-view');
        if (!(map instanceof HTMLElement) || !root.contains(map)) return;
        if (event.target.closest('input, textarea, select, [contenteditable]')) return;
        if (!documentModel.hasDraft() || !documentModel.getState().status.startsWith('Scene paused')) return;
        let notice = notices.get(map);
        if (!notice) {
            const element = document.createElement('div');
            element.className = 'map-galaxy-status map-scene-paused';
            element.textContent = 'Scene is Paused'; element.setAttribute('role', 'status');
            map.append(element);
            notice = { element, timer: 0 }; notices.set(map, notice);
            map.dataset.scenePausedNotice = 'true';
        }
        window.clearTimeout(notice.timer);
        notice.timer = window.setTimeout(() => hide(map), 2000);
    }
    // Observe attempts before tools handle them; camera navigation and YAML validation stay unchanged.
    for (const type of ['pointerdown', 'wheel', 'keydown', 'drop']) {
        root.addEventListener(type, attemptedInteraction, { capture: true, passive: true, signal: events.signal });
    }
    const unsubscribe = documentModel.subscribe(() => {
        if (!documentModel.hasDraft() || !documentModel.getState().status.startsWith('Scene paused')) clear();
    });
    return { dispose() { events.abort(); unsubscribe(); clear(); } };
}
