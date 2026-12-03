// @ts-check
import { findArea, readLayout, closeArea, splitArea } from './layout.js';
import { ensureTabs, tabLayout, closeTab } from './tabs.js';
/** @typedef {import('./layout.js').Layout} Layout */
/** @typedef {import('./layout.js').Rect} Rect */
/** @typedef {import('./layout.js').Area} Area */

/** Remove an area, filling its tiled space when needed. An explicitly floating-enabled
 * workspace may be empty so applications can close their last editor and reopen later.
 * @param {Layout} layout @param {string} id */
export function removeWindow(layout, id) {
    const next = structuredClone(layout);
    findArea(next, id);
    if (next.maximized === id) next.maximized = null;
    if (next.floating?.some(area => area.id === id)) next.floating = next.floating.filter(area => area.id !== id);
    else if (next.areas.length === 1) { next.areas = []; next.floating ??= []; }
    else return closeArea(next, id);
    return readLayout(next);
}
/** @param {Rect} bounds @returns {Rect} */
export function floatingBounds(bounds) {
    if (![bounds.x, bounds.y, bounds.width, bounds.height].every(Number.isFinite) || bounds.width <= 0 || bounds.height <= 0) throw new Error('Floating bounds must be finite and positive.');
    const width = Math.min(1, bounds.width), height = Math.min(1, bounds.height);
    return { x: Math.max(0, Math.min(1 - width, bounds.x)), y: Math.max(0, Math.min(1 - height, bounds.y)), width, height };
}
/** Detach a whole area/tab group, keeping its identity and local state.
 * @param {Layout} layout @param {string} id @param {Rect} bounds @param {boolean} [pinned] */
export function floatWindow(layout, id, bounds, pinned = false) {
    const area = structuredClone(findArea(layout, id)); ensureTabs(area);
    const next = removeWindow(layout, id);
    next.floating ??= [];
    next.floating.push({ ...area, ...floatingBounds(bounds), pinned });
    return readLayout(next);
}
/** Detach one editor, retaining its identity and content descriptor.
 * @param {Layout} layout @param {string} areaId @param {string} tabId @param {Rect} bounds */
export function floatTab(layout, areaId, tabId, bounds) {
    let next = tabLayout(layout);
    const source = findArea(next, areaId), tabs = ensureTabs(source);
    const tab = tabs.find(tab => tab.id === tabId);
    if (!tab) throw new Error('Unknown tab.');
    if (tabs.length === 1) return floatWindow(next, areaId, bounds, next.floating?.find(area => area.id === areaId)?.pinned ?? false);
    const copy = structuredClone(tab);
    next = closeTab(next, areaId, tabId); next.floating ??= [];
    next.floating.push({ id: `area-${crypto.randomUUID()}`, editor: copy.editor, states: copy.states,
        tabs: [copy], activeTab: copy.id, pinned: false, ...floatingBounds(bounds) });
    return readLayout(next);
}
/** Attach a complete floating tab group to a header, a tiled edge, or an empty workspace.
 * @param {Layout} layout @param {string} id @param {string | undefined} targetId
 * @param {import('./layout.js').Side} [side] @param {number} [minimum] */
export function dockWindow(layout, id, targetId, side, minimum = 0.04) {
    let next = tabLayout(layout);
    const source = next.floating?.find(area => area.id === id);
    if (!source) throw new Error('Only a floating window can be docked.');
    if (id === targetId) throw new Error('Choose a different docking target.');
    let target = targetId ? findArea(next, targetId) : undefined;
    if (!target) {
        if (next.areas.length) throw new Error('Choose a docking target.');
        const { pinned, ...area } = source;
        next.areas.push({ ...area, x: 0, y: 0, width: 1, height: 1 });
    } else if (side) {
        if (!next.areas.some(area => area.id === targetId)) throw new Error('Split docking requires a tiled target.');
        const content = { editor: target.editor, states: target.states, tabs: target.tabs, activeTab: target.activeTab };
        next = splitArea(next, target.id, side === 'left' || side === 'right' ? 'x' : 'y', 0.5, minimum);
        const original = findArea(next, target.id), created = next.areas[next.areas.length - 1];
        const destination = side === 'left' || side === 'top' ? original : created;
        const remaining = destination === original ? created : original;
        Object.assign(remaining, structuredClone(content));
        Object.assign(destination, { editor: source.editor, states: source.states, tabs: source.tabs, activeTab: source.activeTab });
    } else {
        const tabs = ensureTabs(target);
        if (tabs.length + ensureTabs(source).length > 100) throw new Error('An area supports up to 100 tabs.');
        for (const tab of ensureTabs(source)) {
            if (tabs.some(other => other.id === tab.id)) {
                const wasActive = tab.id === source.activeTab;
                tab.id = `tab-${crypto.randomUUID()}`;
                if (wasActive) source.activeTab = tab.id;
            }
            tabs.push(tab);
        }
        target.activeTab = source.activeTab; ensureTabs(target);
    }
    next.floating = (next.floating ?? []).filter(area => area.id !== id);
    if (next.maximized === id) next.maximized = null;
    return readLayout(next);
}
/** @param {Layout} layout */
export function stackingOrder(layout) {
    return [...(layout.floating ?? []).filter(area => !area.pinned), ...(layout.floating ?? []).filter(area => area.pinned)];
}
