// @ts-check
import { readLayout, findArea, closeArea, splitArea, allAreas } from './layout.js';
/** @typedef {import('./layout.js').Area} Area */
/** @typedef {import('./layout.js').Layout} Layout */
/** @typedef {import('./layout.js').EditorTab} EditorTab */
/** Upgrade legacy areas in place. The active editor aliases retain the v1 integration API.
 * @param {Area} area */
export function ensureTabs(area) {
    if (!area.tabs) {
        area.tabs = [{ id: `${area.id}-tab`, editor: area.editor, states: area.states }];
        area.activeTab = area.tabs[0].id;
    }
    const active = area.tabs.find(tab => tab.id === area.activeTab);
    if (!active) throw new Error('Missing active tab.');
    area.editor = active.editor; area.states = active.states;
    return area.tabs;
}
/** @param {Layout} layout */
export function tabLayout(layout) {
    const next = readLayout(layout);
    for (const area of allAreas(next)) ensureTabs(area);
    return next;
}
/** @param {Layout} layout @param {string} areaId @param {string} tabId */
export function activateTab(layout, areaId, tabId) {
    const next = tabLayout(layout), area = findArea(next, areaId);
    if (!area.tabs?.some(tab => tab.id === tabId)) throw new Error('Unknown tab.');
    area.activeTab = tabId; ensureTabs(area); return next;
}
/** @param {Layout} layout @param {string} areaId @param {string} editor
 * @param {Record<string, import('./layout.js').Json>} [states] @param {string} [title] */
export function addTab(layout, areaId, editor, states = {}, title) {
    const next = tabLayout(layout), area = findArea(next, areaId), tabs = ensureTabs(area);
    if (tabs.length >= 100) throw new Error('An area supports up to 100 tabs.');
    const tab = { id: `tab-${crypto.randomUUID()}`, editor, states: structuredClone(states), ...(title ? { title } : {}) };
    tabs.push(tab); area.activeTab = tab.id; ensureTabs(area); return next;
}
/** @param {Layout} layout @param {string} areaId @param {string} tabId */
export function closeTab(layout, areaId, tabId) {
    const next = tabLayout(layout), area = findArea(next, areaId), tabs = ensureTabs(area);
    const index = tabs.findIndex(tab => tab.id === tabId);
    if (index < 0) throw new Error('Unknown tab.');
    if (tabs.length === 1) {
        if (next.floating?.some(other => other.id === areaId)) {
            next.floating = next.floating.filter(other => other.id !== areaId);
            if (next.maximized === areaId) next.maximized = null;
            return readLayout(next);
        }
        if (next.areas.length === 1 && next.floating !== undefined) {
            next.areas = []; if (next.maximized === areaId) next.maximized = null; return readLayout(next);
        }
        if (next.areas.length === 1) throw new Error('Keep at least one editor tab open.');
        return closeArea(next, areaId);
    }
    tabs.splice(index, 1);
    if (area.activeTab === tabId) area.activeTab = tabs[Math.min(index, tabs.length - 1)].id;
    ensureTabs(area); return next;
}
/** Move one editor instance, preserving all its local editor states. Edge drops create an area.
 * @param {Layout} layout @param {string} sourceId @param {string} tabId @param {string} targetId
 * @param {{beforeTab?: string, side?: import('./layout.js').Side, minimum?: number}} [options] */
export function moveTab(layout, sourceId, tabId, targetId, options = {}) {
    let next = tabLayout(layout);
    const source = findArea(next, sourceId), sourceTabs = ensureTabs(source);
    const index = sourceTabs.findIndex(tab => tab.id === tabId);
    if (index < 0) throw new Error('Unknown tab.');
    if (sourceId === targetId && options.beforeTab === tabId) return next;
    if (sourceId === targetId && options.side && sourceTabs.length === 1) return next;
    let target = findArea(next, targetId);
    if (options.side) {
        const axis = ['left', 'right'].includes(options.side) ? 'x' : 'y';
        next = splitArea(next, targetId, axis, 0.5, options.minimum ?? 0.04);
        const original = findArea(next, targetId), created = next.areas[next.areas.length - 1];
        // splitArea keeps the original group in the first rectangle. Select a destination
        // and give the remaining rectangle the target's original content on left/top drops.
        if (['left', 'top'].includes(options.side)) {
            const content = { editor: original.editor, states: original.states, tabs: original.tabs, activeTab: original.activeTab };
            Object.assign(created, structuredClone(content)); target = original;
            if (sourceId === targetId) {
                // The source group now occupies the other rectangle.
                sourceId = created.id;
            }
        } else target = created;
        target.tabs = []; target.activeTab = undefined;
    }
    const currentSource = findArea(next, sourceId), tabs = ensureTabs(currentSource);
    const movingIndex = tabs.findIndex(tab => tab.id === tabId);
    const [tab] = tabs.splice(movingIndex, 1);
    if (currentSource.activeTab === tabId && tabs.length) currentSource.activeTab = tabs[Math.min(movingIndex, tabs.length - 1)].id;
    if (tabs.length) ensureTabs(currentSource);
    const targetTabs = target.tabs ?? ensureTabs(target);
    if (targetTabs.length >= 100) throw new Error('An area supports up to 100 tabs.');
    if (targetTabs.some(other => other.id === tab.id)) tab.id = `tab-${crypto.randomUUID()}`;
    const before = targetTabs.findIndex(other => other.id === options.beforeTab);
    targetTabs.splice(before < 0 ? targetTabs.length : before, 0, tab);
    target.activeTab = tab.id; ensureTabs(target);
    if (!tabs.length && currentSource !== target) {
        if (next.floating?.some(area => area.id === currentSource.id)) next.floating = next.floating.filter(area => area.id !== currentSource.id);
        else if (next.areas.length === 1) next.areas = [];
        else next = closeArea(next, currentSource.id);
        if (next.maximized === currentSource.id) next.maximized = null;
    }
    return readLayout(next);
}
