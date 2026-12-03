// @ts-check
import { allAreas, readLayout } from './layout.js';
import { ensureTabs, tabLayout } from './tabs.js';
import { dockWindow, floatingBounds } from './floating.js';
/** @typedef {import('./layout.js').Json} Json */
/** @typedef {{areaId: string, tabId: string}} EditorHandle */
/** @typedef {{editor: string, placement?: 'tab'|'split'|'floating', targetAreaId?: string,
 * side?: import('./layout.js').Side, state?: Json, content?: Json, title?: string,
 * key?: string, reuse?: boolean, pinned?: boolean, bounds?: import('./layout.js').Rect,
 * position?: import('./position.js').FloatingPlacement['position'], size?: {width:number,height:number}}} OpenEditorRequest */

/** Pure open operation. Bounds here are normalized; the DOM API accepts pixels.
 * Keys are explicit identities; unkeyed calls create independent views by default.
 * @param {import('./layout.js').Layout} layout @param {OpenEditorRequest} request @param {number} [minimum]
 * @returns {{layout: import('./layout.js').Layout, handle: EditorHandle, reused: boolean}} */
export function openEditor(layout, request, minimum = 0.04) {
    let next = tabLayout(layout);
    if (!request || typeof request.editor !== 'string') throw new Error('An editor type is required.');
    const placement = request.placement ?? 'tab';
    if (!['tab', 'split', 'floating'].includes(placement)) throw new Error('Unknown editor placement.');
    if (request.side && !['left', 'right', 'top', 'bottom'].includes(request.side)) throw new Error('Unknown split side.');
    if (request.reuse !== false && (request.key !== undefined || request.content !== undefined || request.reuse)) {
        for (const area of allAreas(next)) {
            const tab = ensureTabs(area).find(tab => tab.editor === request.editor && (request.key !== undefined ? tab.key === request.key : JSON.stringify(tab.content) === JSON.stringify(request.content)));
            if (!tab) continue;
            area.activeTab = tab.id; ensureTabs(area);
            if (next.areas.some(tile => tile.id === area.id) && next.maximized !== area.id) next.maximized = null;
            return { layout: next, handle: { areaId: area.id, tabId: tab.id }, reused: true };
        }
    }
    const id = `area-${crypto.randomUUID()}`, tabId = `tab-${crypto.randomUUID()}`;
    const tab = { id: tabId, editor: request.editor, states: { [request.editor]: request.state ?? null },
        ...(request.title !== undefined ? { title: request.title } : {}),
        ...(request.content !== undefined ? { content: structuredClone(request.content) } : {}),
        ...(request.key !== undefined ? { key: request.key } : {}) };
    next.floating ??= [];
    next.floating.push({ id, editor: tab.editor, states: tab.states, tabs: [tab], activeTab: tabId,
        ...floatingBounds(request.bounds ?? { x: 0.12, y: 0.12, width: 0.45, height: 0.5 }), pinned: request.pinned ?? false });
    if (placement !== 'floating') {
        const targetId = request.targetAreaId ?? next.areas[0]?.id ?? (placement === 'tab' ? next.floating.find(area => area.id !== id)?.id : undefined);
        next = dockWindow(next, id, targetId, placement === 'split' && targetId ? request.side ?? 'right' : undefined, minimum);
    }
    const destination = allAreas(next).find(area => area.tabs?.some(tab => tab.id === tabId));
    if (!destination) throw new Error('Could not open editor.');
    if (placement !== 'floating' && next.maximized && next.maximized !== destination.id) next.maximized = null;
    return { layout: readLayout(next), handle: { areaId: destination.id, tabId }, reused: false };
}
