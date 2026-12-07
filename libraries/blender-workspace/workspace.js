// @ts-check
import { readLayout, findArea, splitArea, joinAreas, joinBounds, neighborSide, closeArea, swapEditors, dockArea, resizeBoundary, boundaryEdges, topology, right, bottom, allAreas } from './layout.js';
import { dockingTarget, splitFactor } from './gestures.js';
import { createDropdown } from './dropdown.js';
import { createSharedState } from './sharedState.js';
import { ensureTabs, tabLayout, activateTab, addTab, closeTab, moveTab } from './tabs.js';
import { createTabHeader } from './tabHeader.js';
import { floatWindow, floatTab, dockWindow, removeWindow, floatingBounds, stackingOrder } from './floating.js';
import { resolveFloatingBounds } from './position.js';
import { openEditor as openEditorState } from './windows.js';

/** @typedef {import('./layout.js').Layout} Layout */
/** @typedef {import('./layout.js').Area} Area */
/** @typedef {import('./layout.js').Json} Json */
/** @typedef {import('./layout.js').Side} Side */
/** @typedef {{x: number, y: number}} Point */
/** An editor owns its content, not its area bounds. Inactive editors remain mounted.
 * @typedef {object} EditorInstance
 * @property {() => Json} [save]
 * @property {(width: number, height: number) => void} [resize]
 * @property {(visible: boolean) => void} [visibility]
 * @property {() => void} [dispose]
 */
/** @typedef {{label: string, icon: string, symbol?: string, create: (host: HTMLElement, state: Json | undefined, context: {changed: () => void, header: HTMLElement, content: Json, openEditor: (request: import('./windows.js').OpenEditorRequest) => import('./windows.js').EditorHandle, closeEditor: (handle?: import('./windows.js').EditorHandle) => void, sharedState: import('./sharedState.js').SharedState}) => EditorInstance}} EditorDefinition */
/** @typedef {{element: HTMLElement, header: HTMLElement, instance: EditorInstance, tabId: string, type: string}} MountedEditor */
/** @typedef {{element: HTMLElement, select: HTMLSelectElement, dropdown: ReturnType<typeof createDropdown>, icon: HTMLElement, maximize: HTMLButtonElement, body: HTMLElement, pin: HTMLButtonElement, close: HTMLButtonElement, editors: Map<string, MountedEditor>, events: AbortController, tabs: ReturnType<typeof createTabHeader>}} MountedArea */
/** @typedef {{kind: 'resize' | 'corner' | 'move' | 'split' | 'join' | 'duplicate' | 'float-move' | 'float-resize', before: Layout, sourceId: string, edgeId: string,
 * axis: 'x' | 'y', start: Point, current: Point, targetId: string | null, side: Side | 'center', factor: number,
 * pointerId: number | null, corner: string, moved: boolean, shift: boolean, preview: Layout | null, dock?: {targetId: string | undefined, side?: Side}}} Interaction */

/** Blender-style areas rendered with ordinary HTML. No docking library or UI framework.
 * @param {HTMLElement} root
 * @param {{layout: Layout, editors: Record<string, EditorDefinition>, theme?: string, onChange?: (layout: Layout) => void,
 * onStatus?: (message: string) => void, onPopout?: (area: Area) => void, historyShortcuts?: boolean,
 * sharedState?: import('./sharedState.js').SharedState}} options
 */
export function createWorkspace(root, options) {
    const sharedState = options.sharedState ?? createSharedState();
    let layout = tabLayout(options.layout);
    const events = new AbortController();
    /** @type {Map<string, MountedArea>} */
    const mounted = new Map();
    /** @type {Layout[]} */
    const past = [];
    /** @type {Layout[]} */
    const future = [];
    /** @type {Interaction | null} */
    let interaction = null;
    let activeId = allAreas(layout)[0]?.id ?? '';
    let hoveredId = activeId;
    let disposed = false;
    let suppressContextMenu = false;
    const dragMime = 'application/x-workspace-tab';
    const workspaceId = crypto.randomUUID();
    /** @type {{areaId: string, tabId: string, snapped: boolean, offsetX: number, offsetY: number} | null} */
    let draggingTab = null;
    /** @type {HTMLElement | null} */
    let tabGhost = null;
    /** @type {{targetId: string, beforeTab?: string, side?: import('./layout.js').Side} | null} */
    let tabDrop = null;
    /** @type {HTMLDivElement | null} */
    let menu = null;
    /** @type {AbortController | null} */
    let menuEvents = null;
    const areaLayer = document.createElement('div');
    areaLayer.className = 'area-layer';
    const floatingLayer = document.createElement('div'); floatingLayer.className = 'floating-layer';
    const edgeLayer = document.createElement('div');
    edgeLayer.className = 'edge-layer';
    const overlay = document.createElement('div');
    overlay.className = 'operation-preview'; overlay.hidden = true;
    const guide = document.createElement('div');
    guide.className = 'split-guide'; guide.hidden = true;
    root.classList.add('blender-workspace');
    root.dataset.workspaceTheme = options.theme ?? 'blender';
    root.tabIndex = 0;
    root.append(areaLayer, edgeLayer, floatingLayer, overlay, guide);

    /** @param {string} message */
    function status(message) { options.onStatus?.(message); }
    function hint() { status('Corner: drag to split/join/dock; Ctrl-drag swaps; Shift-drag duplicates. Right-click a border for area options.'); }
    /** @param {() => void} action */
    function run(action) { try { action(); } catch (error) { status(error instanceof Error ? error.message : String(error)); } }
    /** @param {PointerEvent | MouseEvent} event @returns {Point} */
    function point(event) {
        const rect = root.getBoundingClientRect();
        return { x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height };
    }
    /** @param {Point} p @param {Layout} [state] */
    function areaAt(p, state = layout, exclude = '') {
        return [...stackingOrder(state).reverse(), ...state.areas].filter(area => area.id !== exclude).find(area => p.x >= area.x && p.x <= right(area) && p.y >= area.y && p.y <= bottom(area));
    }
    /** @param {HTMLElement} element @param {import('./layout.js').Rect} bounds */
    function place(element, bounds) {
        Object.assign(element.style, { left: `${bounds.x * 100}%`, top: `${bounds.y * 100}%`,
            width: `${bounds.width * 100}%`, height: `${bounds.height * 100}%` });
    }
    /** @param {'x' | 'y'} axis */
    function minimum(axis) { return axis === 'x' ? Math.min(0.22, 150 / Math.max(root.clientWidth, 1)) : Math.min(0.18, 86 / Math.max(root.clientHeight, 1)); }

    /** @param {string} id */
    function isFloating(id) { return !!layout.floating?.some(area => area.id === id); }
    /** API rectangles are workspace-relative CSS pixels; persisted rectangles are normalized.
     * @param {import('./position.js').FloatingPlacement} [placement] */
    function apiBounds(placement = {}) {
        const offset = 32 + (layout.floating?.length ?? 0) % 6 * 24;
        return resolveFloatingBounds({width:root.clientWidth,height:root.clientHeight}, placement, offset);
    }
    /** @param {string} id */
    function focusWindow(id) {
        findArea(layout, id);
        activeId = hoveredId = id;
        const floating = layout.floating?.find(area => area.id === id);
        if (floating) layout.floating = [...(layout.floating ?? []).filter(area => area.id !== id), floating];
        render(); changed();
    }
    /** @param {string} id @param {boolean} [pinned] */
    function pinWindow(id, pinned) {
        if (interaction) cancel();
        const before = snapshot(), next = structuredClone(before);
        const area = next.floating?.find(area => area.id === id);
        if (!area) throw new Error('Only floating windows can be pinned.');
        area.pinned = pinned ?? !area.pinned;
        next.floating = [...(next.floating ?? []).filter(area => area.id !== id), area];
        commit(next, before);
    }
    /** @param {string} id */
    function closeWindow(id) {
        if (interaction) cancel();
        const before = snapshot(); commit(removeWindow(before, id), before);
    }
    /** @param {import('./windows.js').EditorHandle} handle */
    function closeEditorRequest(handle) {
        if (interaction) cancel();
        const preferred = allAreas(layout).find(area => area.id === handle.areaId && area.tabs?.some(tab => tab.id === handle.tabId));
        const matches = preferred ? [preferred] : allAreas(layout).filter(area => area.tabs?.some(tab => tab.id === handle.tabId));
        if (matches.length !== 1) throw new Error('Editor handle is missing or ambiguous.');
        const before = snapshot(), area = matches[0];
        const next = ensureTabs(area).length === 1 ? removeWindow(before, area.id) : closeTab(before, area.id, handle.tabId);
        commit(next, before);
    }
    /** @param {import('./windows.js').OpenEditorRequest} request @returns {import('./windows.js').EditorHandle} */
    function openEditorRequest(request) {
        if (!request || !options.editors[request.editor]) throw new Error('Unknown editor type.');
        if (interaction) cancel();
        const before = snapshot();
        const fallback = request.placement === 'split' ? layout.areas[0]?.id : allAreas(layout).find(area => area.id === activeId)?.id;
        const result = openEditorState(before, { ...request, targetAreaId: request.targetAreaId ?? fallback,
            bounds: apiBounds(request) }, minimum(request.side === 'top' || request.side === 'bottom' ? 'y' : 'x'));
        commit(result.layout, before);
        focusWindow(result.handle.areaId);
        return result.handle;
    }
    /** @param {string} id @param {import('./layout.js').Rect | import('./position.js').FloatingPlacement} [bounds] */
    function makeFloating(id, bounds) {
        if (interaction) cancel();
        const before = snapshot(); commit(floatWindow(before, id, apiBounds(bounds && 'width' in bounds ? {bounds} : bounds)), before, true); focusWindow(id);
    }
    /** @param {string} id @param {string} [targetId] @param {Side} [side] */
    function attachWindow(id, targetId, side) {
        if (interaction) cancel();
        const before = snapshot();
        const source = findArea(before, id), tabId = source.activeTab;
        const next = dockWindow(before, id, targetId, side, minimum(side === 'left' || side === 'right' ? 'x' : 'y'));
        commit(next, before, true);
        const destination = allAreas(next).find(area => area.activeTab === tabId);
        if (destination) focusWindow(destination.id);
    }

    /** Capture editor contents before changing geometry or transferring editors. */
    function snapshot() {
        for (const area of allAreas(layout)) {
            const view = mounted.get(area.id);
            if (view) for (const editor of view.editors.values()) {
                const tab = ensureTabs(area).find(tab => tab.id === editor.tabId);
                if (tab && editor.instance.save) tab.states[editor.type] = structuredClone(editor.instance.save());
            }
            ensureTabs(area);
        }
        return structuredClone(layout);
    }
    function changed() { if (!disposed) options.onChange?.(snapshot()); }
    /** @param {MountedArea} area */
    function disposeArea(area) {
        area.dropdown.dispose(); area.tabs.dispose();
        area.events.abort();
        for (const editor of area.editors.values()) editor.instance.dispose?.();
        area.element.remove();
    }
    /** Drop editor instances only when replacing their underlying state (undo/load/swap). */
    function clearEditors() { for (const area of mounted.values()) disposeArea(area); mounted.clear(); }
    /** @param {Layout} next @param {Layout} before @param {boolean} [recreate] */
    function commit(next, before, recreate = false) {
        next = tabLayout(next);
        if (JSON.stringify(next) === JSON.stringify(before)) { render(); hint(); return; }
        past.push(before); if (past.length > 60) past.shift(); future.length = 0;
        if (recreate) clearEditors();
        layout = next;
        if (!allAreas(layout).some(area => area.id === activeId)) activeId = allAreas(layout)[0]?.id ?? '';
        render(); changed();
    }
    /** @param {string} id @param {string} type */
    function setEditor(id, type) {
        if (!options.editors[type]) throw new Error('Unknown editor type.');
        const before = snapshot();
        const area = findArea(layout, id);
        const tab = ensureTabs(area).find(tab => tab.id === area.activeTab);
        if (tab) tab.editor = type;
        ensureTabs(area);
        commit(layout, before);
        mounted.get(id)?.tabs.element(area.activeTab ?? '')?.focus({ preventScroll: true });
    }
    /** @param {Area} area @returns {MountedArea} */
    function mountArea(area) {
        const areaEvents = new AbortController();
        const element = document.createElement('section');
        element.className = 'workspace-area'; element.dataset.area = area.id;
        element.setAttribute('aria-label', 'Editor area');
        const header = document.createElement('header'); header.className = 'area-header';
        const tab = document.createElement('div'); tab.className = 'area-editor-tab';
        const icon = document.createElement('span'); icon.className = 'area-editor-icon'; icon.setAttribute('aria-hidden', 'true');
        const select = document.createElement('select'); select.className = 'editor-select';
        select.setAttribute('aria-label', 'Editor type');
        for (const [id, definition] of Object.entries(options.editors)) select.add(new Option(`${definition.icon}  ${definition.label}`, id));
        select.addEventListener('change', () => run(() => setEditor(area.id, select.value)), { signal: areaEvents.signal });
        const arrow = document.createElement('span'); arrow.className = 'area-editor-arrow'; arrow.dataset.icon = 'expand_more'; arrow.setAttribute('aria-hidden', 'true');
        tab.append(icon, select, arrow);
        const title = document.createElement('span'); title.className = 'area-title-drag';
        title.dataset.icon = 'drag_indicator';
        title.textContent = '⠿'; title.title = 'Drag to dock this editor; drop in the center to swap';
        const maximize = document.createElement('button'); maximize.type = 'button'; maximize.textContent = '⛶';
        maximize.dataset.icon = 'expand_content';
        maximize.title = 'Maximize area (Ctrl + Space)'; maximize.setAttribute('aria-label', 'Maximize area');
        maximize.addEventListener('click', () => toggleMaximize(area.id), { signal: areaEvents.signal });
        const more = document.createElement('button'); more.type = 'button'; more.textContent = '⋮';
        more.dataset.icon = 'more_horiz';
        more.title = 'Area options'; more.setAttribute('aria-label', 'Area options');
        more.addEventListener('click', () => { const r = more.getBoundingClientRect(); openMenu(area.id, r.left, r.bottom); }, { signal: areaEvents.signal });
        const actions = document.createElement('div'); actions.className = 'area-header-actions';
        const pin = document.createElement('button'); pin.type = 'button'; pin.className = 'floating-pin';
        pin.setAttribute('aria-label', 'Pin floating window');
        pin.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3h8M9 3v7l-3 3v2h12v-2l-3-3V3M12 15v7"/></svg>';
        pin.addEventListener('click', () => run(() => pinWindow(area.id)), { signal: areaEvents.signal });
        const close = document.createElement('button'); close.type = 'button'; close.className = 'floating-close'; close.textContent = '\u00d7';
        close.dataset.icon = 'close';
        close.setAttribute('aria-label', 'Close floating window');
        close.addEventListener('click', () => run(() => closeWindow(area.id)), { signal: areaEvents.signal });
        actions.append(title, maximize, pin, close, more);
        header.append(tab, actions);
        const body = document.createElement('div'); body.className = 'area-body';
        element.append(header, body);
        for (const corner of ['tl', 'tr', 'bl', 'br']) {
            const handle = document.createElement('div'); handle.className = `area-corner ${corner}`;
            handle.dataset.corner = corner; handle.title = 'Drag inward: split. Drag to neighbor: join/dock. Ctrl-drag: swap. Shift-drag: duplicate window.';
            element.append(handle);
        }
        (isFloating(area.id) ? floatingLayer : areaLayer).append(element);
        if (isFloating(area.id)) for (const edge of ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw']) {
            const handle = document.createElement('div'); handle.className = `floating-resize ${edge}`;
            handle.dataset.floatResize = edge; element.append(handle);
        }
        const dropdown = createDropdown(select, {
            theme: () => root.dataset.workspaceTheme ?? 'blender',
            icon: value => options.editors[value]?.symbol,
            onOpen: () => { if (interaction) cancel(); closeMenu(); for (const area of mounted.values()) area.tabs.closeMenu(); }
        });
        const tabs = createTabHeader(header, tab, {
            areaId: area.id, theme: () => root.dataset.workspaceTheme ?? 'blender',
            label: entry => entry.title || options.editors[entry.editor]?.label || entry.editor,
            icon: entry => ({symbol: options.editors[entry.editor]?.symbol, glyph: options.editors[entry.editor]?.icon ?? ''}),
            select: id => run(() => { const before = snapshot(); commit(activateTab(before, area.id, id), before); }),
            close: id => run(() => { const before = snapshot(); commit(closeTab(before, area.id, id), before); }),
            typeMenu: id => {
                const view = mounted.get(area.id), anchor = view?.tabs.element(id);
                if (anchor) view?.dropdown.open(anchor);
            },
            rename: (id, title) => run(() => {
                const before = snapshot(), next = structuredClone(before);
                const tab = ensureTabs(findArea(next, area.id)).find(tab => tab.id === id);
                if (tab) { tab.title = title; commit(next, before); }
            }),
            drag(event, tabId) {
                closeMenu();
                for (const view of mounted.values()) view.dropdown.close();
                const source = event.target instanceof HTMLElement ? event.target.closest('button') : null;
                const bounds = source?.getBoundingClientRect();
                draggingTab = { areaId: area.id, tabId, snapped: !!source?.closest('.area-tabs'),
                    offsetX: bounds ? event.clientX - bounds.left : 0, offsetY: bounds ? event.clientY - bounds.top : 0 };
                if (source && bounds) {
                    tabGhost = document.createElement('div'); tabGhost.className = 'area-header tab-drag-ghost';
                    tabGhost.setAttribute('aria-hidden', 'true');
                    const copy = /** @type {HTMLElement} */ (source.cloneNode(true));
                    copy.removeAttribute('id'); copy.removeAttribute('aria-controls'); copy.draggable = false;
                    copy.style.width = `${bounds.width}px`; copy.style.maxWidth = 'none';
                    tabGhost.append(copy); root.append(tabGhost);
                    tabGhost.style.width = `${bounds.width}px`; tabGhost.style.height = `${bounds.height}px`;
                    tabGhost.style.left = `${bounds.left}px`; tabGhost.style.top = `${bounds.top}px`;
                    source.classList.add('tab-drag-source');
                    const blank = document.createElement('canvas'); blank.width = blank.height = 1;
                    event.dataTransfer?.setDragImage(blank, 0, 0);
                }
                event.dataTransfer?.setData(dragMime, JSON.stringify({ workspaceId, ...draggingTab }));
                if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
                root.classList.add('dragging-tab');
                root.classList.toggle('tab-drag-snapped', draggingTab.snapped);
                root.classList.toggle('tab-drag-detached', !draggingTab.snapped);
                mounted.get(area.id)?.element.classList.add('tab-drag-origin');
            },
            dragEnd: clearTabDrag
        });
        return { element, select, dropdown, icon, maximize, body, pin, close, editors: new Map(), events: areaEvents, tabs };
    }
    function resizeEditors() {
        for (const area of allAreas(layout)) {
            const view = mounted.get(area.id);
            if (!view) continue;
            const visible = isFloating(area.id) || !layout.maximized || layout.maximized === area.id;
            for (const editor of view.editors.values()) {
                const shown = visible && editor.tabId === area.activeTab && editor.type === area.editor;
                editor.instance.visibility?.(shown);
                if (shown) editor.instance.resize?.(view.body.clientWidth, view.body.clientHeight);
            }
        }
    }
    function render() {
        const ids = new Set(allAreas(layout).map(area => area.id));
        if (!ids.has(activeId)) activeId = allAreas(layout)[0]?.id ?? '';
        if (!ids.has(hoveredId)) hoveredId = activeId;
        for (const [id, area] of mounted) if (!ids.has(id)) { disposeArea(area); mounted.delete(id); }
        for (const area of allAreas(layout)) {
            let view = mounted.get(area.id);
            if (!view) { view = mountArea(area); mounted.set(area.id, view); }
            const floating = isFloating(area.id);
            view.element.hidden = !floating && !!layout.maximized && layout.maximized !== area.id;
            view.element.classList.toggle('area-floating', floating);
            view.element.dataset.floating = String(floating);
            const order = stackingOrder(layout).findIndex(entry => entry.id === area.id);
            view.element.style.zIndex = floating ? String(10 + order) : '';
            const pinned = layout.floating?.find(entry => entry.id === area.id)?.pinned ?? false;
            view.pin.hidden = view.close.hidden = !floating;
            view.pin.setAttribute('aria-pressed', String(pinned));
            view.pin.title = pinned ? 'Unpin: allow other floating windows above this one' : 'Pin above unpinned floating windows';
            view.element.classList.toggle('active', area.id === activeId);
            view.element.classList.toggle('maximized', layout.maximized === area.id);
            place(view.element, layout.maximized === area.id ? { x: 0, y: 0, width: 1, height: 1 } : area);
            view.select.value = area.editor;
            view.icon.dataset.icon = options.editors[area.editor]?.symbol ?? 'article';
            view.maximize.dataset.icon = layout.maximized === area.id ? 'collapse_content' : 'expand_content';
            for (const option of view.select.options) {
                const definition = options.editors[option.value];
                const text = root.dataset.workspaceTheme === 'visual-studio' ? definition.label : `${definition.icon}  ${definition.label}`;
                if (option.textContent !== text) option.textContent = text;
            }
            view.dropdown.refresh();
            const areaTabs = ensureTabs(area);
            const key = `${area.activeTab}/${area.editor}`;
            for (const [editorKey, editor] of view.editors) {
                if (areaTabs.some(tab => tab.id === editor.tabId)) continue;
                editor.instance.dispose?.(); editor.element.remove(); editor.header.remove(); view.editors.delete(editorKey);
            }
            if (!view.editors.has(key)) {
                const definition = options.editors[area.editor];
                const host = document.createElement('div'); host.className = 'editor-host';
                const header = document.createElement('div'); header.className = 'area-editor-controls';
                view.element.querySelector('.area-header-actions')?.before(header);
                view.body.append(host);
                const instanceTabId = area.activeTab ?? '';
                const instance = definition ? definition.create(host, area.states[area.editor], { changed, header, sharedState,
                    content: structuredClone(areaTabs.find(tab => tab.id === instanceTabId)?.content ?? null),
                    openEditor: request => openEditorRequest({ ...request, targetAreaId: request.targetAreaId ?? (request.placement === 'split' && isFloating(area.id) ? layout.areas[0]?.id : area.id) }),
                    closeEditor: handle => closeEditorRequest(handle ?? { areaId: area.id, tabId: instanceTabId })
                }) : {};
                if (!definition) host.textContent = `Editor "${area.editor}" is unavailable. Choose another editor above.`;
                view.editors.set(key, { element: host, header, instance, tabId: area.activeTab ?? '', type: area.editor });
            }
            for (const [editorKey, editor] of view.editors) {
                editor.element.hidden = editor.header.hidden = editorKey !== key;
                if (editorKey === key) {
                    editor.element.id = `panel-${area.id}-${area.activeTab}`;
                    editor.element.setAttribute('role', 'tabpanel');
                    editor.element.setAttribute('aria-labelledby', `tab-${area.id}-${area.activeTab}`);
                } else editor.element.removeAttribute('id');
            }
            view.tabs.render(areaTabs, area.activeTab ?? '');
        }
        edgeLayer.replaceChildren();
        const moving = interaction?.kind === 'resize' ? boundaryEdges(interaction.before, interaction.edgeId, interaction.shift) : [];
        if (!layout.maximized) for (const edge of topology(layout).edges.filter(edge => edge.owners.length === 2)) {
            const handle = document.createElement('div'); handle.className = `area-edge ${edge.axis}`;
            handle.classList.toggle('resizing', moving.some(selected => selected.axis === edge.axis &&
                selected.owners.every(owner => edge.owners.includes(owner))));
            handle.dataset.edge = edge.id; handle.tabIndex = 0;
            handle.setAttribute('role', 'separator');
            handle.setAttribute('aria-label', edge.axis === 'x' ? 'Resize vertical area boundary' : 'Resize horizontal area boundary');
            handle.setAttribute('aria-orientation', edge.axis === 'x' ? 'vertical' : 'horizontal');
            handle.setAttribute('aria-valuenow', String(Math.round(edge.position * 100)));
            if (edge.axis === 'x') Object.assign(handle.style, { left: `${edge.position * 100}%`, top: `${edge.start * 100}%`, height: `${(edge.end - edge.start) * 100}%` });
            else Object.assign(handle.style, { top: `${edge.position * 100}%`, left: `${edge.start * 100}%`, width: `${(edge.end - edge.start) * 100}%` });
            edgeLayer.append(handle);
        }
        resizeEditors();
        for (const view of mounted.values()) view.tabs.fit();
    }

    /** @param {string} id */
    function toggleMaximize(id) {
        if (!allAreas(layout).length) return;
        if (interaction) cancel();
        if (!allAreas(layout).some(area => area.id === id)) id = activeId;
        snapshot();
        layout.maximized = layout.maximized === id ? null : id;
        activeId = id; render(); changed();
        status(layout.maximized ? 'Maximized area. Ctrl + Space restores the workspace.' : 'Workspace restored.');
    }
    /** @param {boolean} [redo] */
    function undo(redo = false) {
        if (interaction) cancel();
        closeMenu();
        const from = redo ? future : past, to = redo ? past : future;
        const previous = from.pop();
        if (!previous) { status(redo ? 'Nothing to redo.' : 'Nothing to undo.'); return; }
        to.push(snapshot()); clearEditors(); layout = previous; render(); changed();
        status(redo ? 'Workspace change redone.' : 'Workspace change undone.');
    }

    function closeMenu() { menuEvents?.abort(); menuEvents = null; menu?.remove(); menu = null; }
    /** @param {string} id @param {number} x @param {number} y */
    function openMenu(id, x, y) {
        closeMenu();
        for (const area of mounted.values()) area.tabs.closeMenu();
        if (interaction) cancel();
        activeId = id;
        menu = document.createElement('div'); menu.className = 'area-menu'; menu.setAttribute('role', 'menu');
        menu.dataset.workspaceTheme = root.dataset.workspaceTheme;
        const currentMenuEvents = new AbortController(); menuEvents = currentMenuEvents;
        /** @param {string} label @param {() => void} action @param {boolean} [disabled] */
        function item(label, action, disabled = false) {
            const button = document.createElement('button'); button.type = 'button'; button.textContent = label;
            button.disabled = disabled; button.setAttribute('role', 'menuitem');
            button.addEventListener('click', () => { closeMenu(); run(action); }, { signal: currentMenuEvents.signal });
            menu?.append(button);
        }
        function separator() {
            const divider = document.createElement('div'); divider.className = 'area-menu-separator';
            divider.setAttribute('role', 'separator'); menu?.append(divider);
        }
        const maximized = layout.maximized !== null;
        const floating = isFloating(id);
        item('Close area', () => closeWindow(id), maximized || (!floating && layout.areas.length === 1 && layout.floating === undefined));
        item('Close active tab', () => { const area = findArea(layout, id); closeEditorRequest({ areaId: id, tabId: area.activeTab ?? '' }); });
        separator();
        item('New editor tab', () => { const before = snapshot(); commit(addTab(before, id, findArea(before, id).editor), before); });
        item('Duplicate active tab', () => { const before = snapshot(), area = findArea(before, id); commit(addTab(before, id, area.editor, area.states), before); });
        separator();
        item('Split vertically', () => arm('split', id, 'x'), maximized || floating);
        item('Split horizontally', () => arm('split', id, 'y'), maximized || floating);
        item('Join into neighbor…', () => arm('join', id), maximized || floating || layout.areas.length === 1);
        item('Swap with area…', () => { arm('move', id); if (interaction) interaction.shift = true; }, maximized || floating || layout.areas.length === 1);
        separator();
        if (!floating) item('Make floating', () => makeFloating(id));
        else {
            item('Dock to workspace', () => attachWindow(id, layout.areas[0]?.id, layout.areas.length ? 'right' : undefined));
        }
        item(maximized ? 'Restore area    Ctrl Space' : 'Maximize area    Ctrl Space', () => toggleMaximize(id));
        if (options.onPopout) item('Duplicate into new window', () => { options.onPopout?.(structuredClone(findArea(snapshot(), id))); });
        separator();
        item('Undo workspace change', () => undo(), !past.length);
        item('Redo workspace change', () => undo(true), !future.length);
        document.body.append(menu);
        menu.style.left = `${Math.min(x, window.innerWidth - menu.offsetWidth - 8)}px`;
        menu.style.top = `${Math.min(y, window.innerHeight - menu.offsetHeight - 8)}px`;
        menu.querySelector('button')?.focus();
    }

    /** @param {Interaction['kind']} kind @param {string} id @param {'x' | 'y'} [axis] */
    function arm(kind, id, axis = 'x') {
        interaction = { kind, sourceId: id, edgeId: '', axis, start: { x: 0, y: 0 }, current: { x: 0, y: 0 }, targetId: null,
            side: 'center', factor: 0.5, pointerId: null, corner: '', moved: false, shift: false,
            before: snapshot(), preview: null };
        root.classList.add('modal'); root.focus({ preventScroll: true });
        if (kind === 'move' || kind === 'float-move') mounted.get(id)?.element.classList.add('area-relocating');
        status(kind === 'split' ? 'Move the split line and click to confirm. Middle click flips direction. Escape cancels.' :
            'Choose the destination area. Click to confirm; Escape cancels.');
    }
    function hidePreview() {
        overlay.hidden = guide.hidden = true; root.classList.remove('modal', 'resizing-x', 'resizing-y');
        root.querySelectorAll('.area-relocating').forEach(element => element.classList.remove('area-relocating'));
    }
    function cancel() {
        const previous = interaction; interaction = null;
        if (previous) {
            layout = previous.before;
            if (previous.pointerId !== null && root.hasPointerCapture(previous.pointerId)) root.releasePointerCapture(previous.pointerId);
        }
        hidePreview(); render(); status('Operation canceled.');
    }
    /** @param {import('./layout.js').Rect} rect @param {string} message @param {string} kind */
    function showPreview(rect, message, kind) {
        place(overlay, rect); overlay.textContent = message; overlay.dataset.kind = kind; overlay.hidden = false;
    }
    /** @param {Point} p @param {boolean} ctrl @param {boolean} [alt] @param {boolean} [shift] */
    function updateInteraction(p, ctrl, alt = false, shift = false) {
        const op = interaction;
        if (!op) return;
        op.current = p;
        const source = findArea(op.before, op.sourceId);
        op.moved ||= Math.hypot((p.x - op.start.x) * root.clientWidth, (p.y - op.start.y) * root.clientHeight) > 7;
        if (op.kind === 'float-move' || op.kind === 'float-resize') {
            const next = structuredClone(op.before), area = findArea(next, op.sourceId);
            const dx = p.x - op.start.x, dy = p.y - op.start.y;
            if (op.kind === 'float-move') Object.assign(area, floatingBounds({ ...source, x: source.x + dx, y: source.y + dy }));
            else {
                const minWidth = Math.min(1, 180 / Math.max(root.clientWidth, 1));
                const minHeight = Math.min(1, 100 / Math.max(root.clientHeight, 1));
                let left = source.x, top = source.y, endX = right(source), endY = bottom(source);
                if (op.corner.includes('w')) left = Math.max(0, Math.min(endX - minWidth, source.x + dx));
                if (op.corner.includes('e')) endX = Math.min(1, Math.max(left + minWidth, right(source) + dx));
                if (op.corner.includes('n')) top = Math.max(0, Math.min(endY - minHeight, source.y + dy));
                if (op.corner.includes('s')) endY = Math.min(1, Math.max(top + minHeight, bottom(source) + dy));
                Object.assign(area, floatingBounds({ x: left, y: top, width: endX - left, height: endY - top }));
            }
            op.preview = next; layout = next; render(); overlay.hidden = true; op.dock = undefined;
            if (op.kind === 'float-move' && op.moved && !shift) {
                const target = areaAt(p, op.before, source.id);
                if (target) {
                    const headerHeight = mounted.get(target.id)?.element.querySelector('.area-header')?.getBoundingClientRect().height ?? 24;
                    const x = (p.x - target.x) * root.clientWidth, y = (p.y - target.y) * root.clientHeight;
                    const header = y >= 0 && y <= headerHeight;
                    const distances = [
                        { side: /** @type {Side} */ ('left'), value: x },
                        { side: /** @type {Side} */ ('right'), value: (right(target) - p.x) * root.clientWidth },
                        { side: /** @type {Side} */ ('top'), value: y - headerHeight },
                        { side: /** @type {Side} */ ('bottom'), value: (bottom(target) - p.y) * root.clientHeight }
                    ].sort((a, b) => a.value - b.value);
                    if (header || (!op.before.floating?.some(area => area.id === target.id) && distances[0].value <= 28)) {
                        const side = header ? undefined : distances[0].side;
                        op.dock = { targetId: target.id, side };
                        const rect = { x: target.x, y: target.y, width: target.width, height: target.height };
                        if (side === 'left' || side === 'right') { rect.width /= 2; if (side === 'right') rect.x += rect.width; }
                        if (side === 'top' || side === 'bottom') { rect.height /= 2; if (side === 'bottom') rect.y += rect.height; }
                        showPreview(rect, side ? `Dock ${side}` : 'Attach as tabs', 'dock');
                    }
                }
            }
            return;
        }
        if (op.kind === 'resize') {
            const edge = topology(op.before).edges.find(edge => edge.id === op.edgeId);
            if (!edge) return;
            // Preserve the initial grab offset; grabbing the edge of the hit zone must not jump.
            const position = edge.position + p[op.axis] - op.start[op.axis];
            layout = resizeBoundary(op.before, op.edgeId, position, { minimumWidth: minimum('x'), minimumHeight: minimum('y'),
                extend: op.shift, snapDistance: ctrl ? 10 / (op.axis === 'x' ? root.clientWidth : root.clientHeight) : 0 });
            op.preview = layout; render();
            status('Resize areas · Ctrl: snap · Shift: extend aligned boundaries · Escape: cancel');
            return;
        }
        if (!op.moved && op.pointerId !== null) return;
        op.preview = null; overlay.hidden = guide.hidden = true;
        if (op.kind === 'duplicate') { showPreview(source, 'Duplicate into new window', 'swap'); return; }
        if ((op.kind === 'move' || op.kind === 'corner') && shift && !op.shift) {
            const bounds = floatingBounds({ x: p.x - Math.min(source.width, 440 / root.clientWidth) / 2,
                y: p.y - 12 / root.clientHeight, width: Math.min(source.width, 440 / root.clientWidth),
                height: Math.min(source.height, 320 / root.clientHeight) });
            op.preview = floatWindow(op.before, source.id, bounds);
            showPreview(bounds, 'Float window', 'dock'); return;
        }
        const target = areaAt(p, op.before);
        op.targetId = target?.id ?? null;
        const inside = p.x > source.x && p.x < right(source) && p.y > source.y && p.y < bottom(source);
        const split = op.kind === 'split' || (op.kind === 'corner' && inside && !op.shift);
        try {
            if (split) {
                if (op.kind === 'corner') op.axis = Math.abs((p.x - op.start.x) * root.clientWidth) > Math.abs((p.y - op.start.y) * root.clientHeight) ? 'x' : 'y';
                const rawFactor = op.axis === 'x' ? (p.x - source.x) / source.width : (p.y - source.y) / source.height;
                const neighbors = topology(op.before).vertices.map(vertex => (vertex[op.axis] - source[op.axis]) /
                    (op.axis === 'x' ? source.width : source.height));
                const factor = splitFactor(rawFactor, neighbors, ctrl);
                op.factor = factor;
                op.preview = splitArea(op.before, source.id, op.axis, factor, minimum(op.axis));
                const area = findArea(op.preview, source.id), position = op.axis === 'x' ? right(area) : bottom(area);
                guide.className = `split-guide ${op.axis}`;
                if (op.axis === 'x') Object.assign(guide.style, { left: `${position * 100}%`, top: `${source.y * 100}%`, height: `${source.height * 100}%`, width: '' });
                else Object.assign(guide.style, { top: `${position * 100}%`, left: `${source.x * 100}%`, width: `${source.width * 100}%`, height: '' });
                guide.hidden = false;
                status('Split area · Release/click: confirm · Ctrl: snap to fractions/edges · Escape: cancel');
            } else if (target && target.id !== source.id) {
                if (op.before.floating?.some(area => area.id === target.id)) {
                    op.preview = dockWindow(floatWindow(op.before, source.id, source), source.id, target.id);
                    showPreview(target, 'Attach as tabs', 'dock'); return;
                }
                const bounds = joinBounds(source, target);
                if (op.shift) {
                    op.preview = swapEditors(op.before, source.id, target.id);
                    showPreview(target, '⇄  Swap editors', 'swap');
                } else if (bounds && (op.kind === 'join' || (op.kind === 'corner' && nearSharedEdge(source, target, p)))) {
                    op.preview = joinAreas(op.before, source.id, target.id);
                    showPreview(bounds, `Join · keep ${options.editors[source.editor]?.label ?? source.editor}`, 'join');
                } else if (op.kind === 'move' || op.kind === 'corner') {
                    const docking = dockingTarget(target, p, { x: minimum('x'), y: minimum('y') }, { ctrl, alt });
                    op.side = docking.side; op.factor = docking.factor;
                    if (op.side === 'center') {
                        op.preview = swapEditors(op.before, source.id, target.id);
                        showPreview(target, '⇄  Swap editors', 'swap');
                    } else {
                        op.preview = dockArea(op.before, source.id, target.id, op.side,
                            minimum(op.side === 'left' || op.side === 'right' ? 'x' : 'y'), op.factor);
                        const destination = findArea(op.preview, source.id);
                        showPreview(destination, `Dock ${op.side}`, 'dock');
                    }
                } else status('Choose an area sharing an edge.');
            }
        } catch (error) { status(error instanceof Error ? error.message : String(error)); }
    }
    /** Joining is offered near the crossed boundary; deeper in the neighbor, offer docking.
     * @param {Area} source @param {Area} target @param {Point} p
     */
    function nearSharedEdge(source, target, p) {
        const side = neighborSide(source, target);
        if (side === 'left' || side === 'right') return Math.abs(p.x - (side === 'left' ? right(target) : target.x)) < Math.min(target.width / 4, 150 / root.clientWidth);
        return Math.abs(p.y - (side === 'top' ? bottom(target) : target.y)) < Math.min(target.height / 4, 150 / root.clientHeight);
    }
    function finish() {
        const op = interaction;
        if (!op) return;
        interaction = null;
        if (op.pointerId !== null && root.hasPointerCapture(op.pointerId)) root.releasePointerCapture(op.pointerId);
        const splitting = op.kind === 'split' || (op.kind === 'corner' && !guide.hidden);
        hidePreview();
        if (op.kind === 'float-move' && op.dock) {
            try {
                const next = dockWindow(op.preview ?? op.before, op.sourceId, op.dock?.targetId, op.dock?.side,
                    minimum(op.dock?.side === 'left' || op.dock?.side === 'right' ? 'x' : 'y'));
                commit(next, op.before, true);
            } catch (error) {
                commit(op.preview ?? op.before, op.before);
                status(error instanceof Error ? error.message : String(error));
            }
            return;
        }
        if (op.kind === 'duplicate' && op.moved) {
            render(); options.onPopout?.(structuredClone(findArea(op.before, op.sourceId))); return;
        }
        if (op.preview) {
            const recreate = !['resize', 'float-move', 'float-resize'].includes(op.kind) && !splitting;
            commit(op.preview, op.before, recreate);
            status('Workspace updated. Ctrl + Z undoes the layout change.');
        } else {
            layout = op.before; render(); hint();
            // The top-right split handle overlaps the flush Area options button.
            // A click opens its menu; dragging still performs the corner gesture.
            if (op.kind === 'corner' && op.corner === 'tr' && !op.moved) {
                const button = mounted.get(op.sourceId)?.element.querySelector('[aria-label="Area options"]');
                const bounds = button?.getBoundingClientRect(), host = root.getBoundingClientRect();
                const x = host.left + op.start.x * host.width, y = host.top + op.start.y * host.height;
                if (bounds && x >= bounds.left && x <= bounds.right && y >= bounds.top && y <= bounds.bottom) {
                    openMenu(op.sourceId, bounds.left, bounds.bottom);
                }
            }
        }
    }

    function clearTabDrag() {
        tabGhost?.remove(); tabGhost = null;
        draggingTab = null; tabDrop = null; root.classList.remove('dragging-tab');
        root.classList.remove('tab-drag-snapped', 'tab-drag-detached');
        root.querySelectorAll('.tab-drag-origin').forEach(element => element.classList.remove('tab-drag-origin'));
        root.querySelectorAll('.area-tab').forEach(element => {
            if (element instanceof HTMLElement) element.style.transform = '';
            element.classList.remove('tab-drag-source');
        });
        if (!interaction) overlay.hidden = true;
        root.querySelectorAll('.tab-drop-before').forEach(element => element.classList.remove('tab-drop-before'));
    }
    /** @param {DragEvent} event */
    function dragTabOver(event) {
        if (!draggingTab || !event.dataTransfer?.types.includes(dragMime)) return;
        event.preventDefault(); event.dataTransfer.dropEffect = 'move';
        const sourceView = mounted.get(draggingTab.areaId);
        const sourceHeader = sourceView?.element.querySelector('.area-header');
        const strip = sourceView?.element.querySelector('.area-tabs');
        root.querySelectorAll('.area-tab').forEach(element => { if (element instanceof HTMLElement) element.style.transform = ''; });
        if (sourceHeader && strip instanceof HTMLElement) {
            const headerRect = sourceHeader.getBoundingClientRect();
            const distanceY = Math.max(headerRect.top - event.clientY, event.clientY - headerRect.bottom, 0);
            const distanceX = Math.max(headerRect.left - event.clientX, event.clientX - headerRect.right, 0);
            const tolerance = draggingTab.snapped ? 32 : 6;
            // Hysteresis avoids flickering between reorder and docking near the boundary.
            draggingTab.snapped = !event.shiftKey && distanceY <= tolerance && distanceX <= tolerance;
            root.classList.toggle('tab-drag-snapped', draggingTab.snapped);
            root.classList.toggle('tab-drag-detached', !draggingTab.snapped);
            if (draggingTab.snapped) {
                overlay.hidden = true;
                root.querySelectorAll('.tab-drop-before').forEach(element => element.classList.remove('tab-drop-before'));
                const buttons = [...strip.querySelectorAll('button')].filter(button => !button.hidden);
                const sourceIndex = buttons.findIndex(button => button.dataset.tab === draggingTab?.tabId);
                const sourceButton = buttons[sourceIndex];
                const others = buttons.filter(button => button !== sourceButton);
                const width = sourceButton?.getBoundingClientRect().width ?? tabGhost?.offsetWidth ?? 80;
                const stripRect = strip.getBoundingClientRect();
                const x = Math.max(stripRect.left, Math.min(stripRect.right - width, event.clientX - draggingTab.offsetX));
                if (tabGhost) { tabGhost.style.left = `${x}px`; tabGhost.style.top = `${headerRect.top}px`; }
                let slot = others.findIndex(button => event.clientX <= stripRect.left + button.offsetLeft + button.offsetWidth / 2);
                if (slot < 0) slot = others.length;
                let beforeTab = others[slot]?.dataset.tab;
                if (!beforeTab && others.length) {
                    const ordered = ensureTabs(findArea(layout, draggingTab.areaId)).filter(tab => tab.id !== draggingTab?.tabId);
                    const lastVisible = ordered.findIndex(tab => tab.id === others[others.length - 1].dataset.tab);
                    beforeTab = ordered[lastVisible + 1]?.id;
                }
                tabDrop = { targetId: draggingTab.areaId, beforeTab };
                if (sourceButton) {
                    const positions = new Map(buttons.map(button => [button, stripRect.left + button.offsetLeft]));
                    const reordered = [...others]; reordered.splice(slot, 0, sourceButton);
                    let left = stripRect.left;
                    for (const button of reordered) {
                        if (button !== sourceButton) button.style.transform = `translateX(${left - (positions.get(button) ?? left)}px)`;
                        left += button.offsetWidth;
                    }
                }
                return;
            }
        }
        if (tabGhost) {
            tabGhost.style.left = `${event.clientX - draggingTab.offsetX}px`;
            tabGhost.style.top = `${event.clientY - draggingTab.offsetY}px`;
        }
        if (event.shiftKey) {
            const source = findArea(layout, draggingTab.areaId);
            const bounds = floatingBounds({ x: point(event).x - 40 / root.clientWidth, y: point(event).y - 12 / root.clientHeight,
                width: Math.min(source.width, 440 / root.clientWidth), height: Math.min(source.height, 320 / root.clientHeight) });
            tabDrop = null; showPreview(bounds, 'Float tab', 'dock'); return;
        }
        const element = event.target instanceof Element ? event.target : null;
        const areaElement = element?.closest('[data-area]');
        if (!(areaElement instanceof HTMLElement) || !root.contains(areaElement)) { tabDrop = null; overlay.hidden = true; return; }
        const target = findArea(layout, areaElement.dataset.area ?? '');
        const overHeader = !!element?.closest('.area-header');
        const tabElement = element?.closest('.area-tab');
        root.querySelectorAll('.tab-drop-before').forEach(item => item.classList.remove('tab-drop-before'));
        if (overHeader) {
            const beforeTab = tabElement instanceof HTMLElement ? tabElement.dataset.tab : undefined;
            tabDrop = { targetId: target.id, beforeTab };
            tabElement?.classList.add('tab-drop-before');
            showPreview(target, 'Move tab into this area', 'tab');
        } else {
            const docking = dockingTarget(target, point(event), { x: minimum('x'), y: minimum('y') });
            const side = isFloating(target.id) || docking.side === 'center' ? undefined : docking.side;
            tabDrop = { targetId: target.id, side };
            const rect = { x: target.x, y: target.y, width: target.width, height: target.height };
            if (side === 'left' || side === 'right') { rect.width /= 2; if (side === 'right') rect.x += rect.width; }
            if (side === 'top' || side === 'bottom') { rect.height /= 2; if (side === 'bottom') rect.y += rect.height; }
            showPreview(rect, side ? `Move tab to ${side} split` : 'Move tab into this area', 'tab');
        }
    }
    root.addEventListener('dragover', dragTabOver, { signal: events.signal });
    window.addEventListener('dragover', event => {
        if (draggingTab && event.target instanceof Node && !root.contains(event.target)) dragTabOver(event);
    }, { signal: events.signal });
    /** @param {DragEvent} event */
    function dropTab(event) {
        if (!draggingTab || (!tabDrop && !event.shiftKey)) return;
        event.preventDefault();
        try {
            const data = JSON.parse(event.dataTransfer?.getData(dragMime) ?? '{}');
            if (data.workspaceId !== workspaceId) return;
            const source = draggingTab, destination = tabDrop;
            const before = snapshot();
            if (event.shiftKey) {
                const area = findArea(before, source.areaId);
                const bounds = floatingBounds({ x: point(event).x - 40 / root.clientWidth, y: point(event).y - 12 / root.clientHeight,
                    width: Math.min(area.width, 440 / root.clientWidth), height: Math.min(area.height, 320 / root.clientHeight) });
                commit(floatTab(before, source.areaId, source.tabId, bounds), before, true); return;
            }
            if (!destination) return;
            commit(moveTab(before, source.areaId, source.tabId, destination.targetId, {
                beforeTab: destination.beforeTab, side: destination.side,
                minimum: minimum(destination.side === 'left' || destination.side === 'right' ? 'x' : 'y')
            }), before, true);
        } catch (error) { status(error instanceof Error ? error.message : String(error)); }
        finally { clearTabDrag(); }
    }
    root.addEventListener('drop', dropTab, { signal: events.signal });
    window.addEventListener('drop', event => {
        if (draggingTab?.snapped && event.target instanceof Node && !root.contains(event.target)) dropTab(event);
    }, { signal: events.signal });
    root.addEventListener('dragleave', event => {
        if (draggingTab && !(event.relatedTarget instanceof Node && root.contains(event.relatedTarget))) { tabDrop = null; overlay.hidden = true; }
    }, { signal: events.signal });
    window.addEventListener('keydown', event => { if (draggingTab && event.key === 'Escape') clearTabDrag(); }, { signal: events.signal });

    root.addEventListener('pointerdown', event => {
        const target = event.target instanceof Element ? event.target : null;
        if (!target) return;
        if (event.button === 0) suppressContextMenu = false;
        if (interaction && interaction.pointerId !== null) {
            event.preventDefault(); event.stopImmediatePropagation();
            if (event.button === 2) { suppressContextMenu = true; cancel(); }
            return;
        }
        if (interaction && interaction.pointerId === null) {
            event.preventDefault(); event.stopImmediatePropagation();
            if (event.button === 2) { suppressContextMenu = true; cancel(); }
            else if (event.button === 1 && interaction.kind === 'split') { interaction.axis = interaction.axis === 'x' ? 'y' : 'x'; updateInteraction(point(event), event.ctrlKey, event.altKey, event.shiftKey); }
            else if (event.button === 0) { updateInteraction(point(event), event.ctrlKey, event.altKey, event.shiftKey); finish(); }
            return;
        }
        const areaElement = target.closest('[data-area]');
        if (areaElement instanceof HTMLElement) activeId = hoveredId = areaElement.dataset.area ?? activeId;
        if (areaElement instanceof HTMLElement && isFloating(activeId)) {
            focusWindow(activeId);
            const resize = target.closest('[data-float-resize]');
            const headerDrag = target.closest('.area-header') && !target.closest('button,input,select,textarea,a,[contenteditable],[role="button"]');
            if (event.button === 0 && layout.maximized !== activeId && (resize || headerDrag)) {
                closeMenu(); event.preventDefault(); event.stopImmediatePropagation();
                arm(resize ? 'float-resize' : 'float-move', activeId);
                if (interaction) {
                    interaction.start = interaction.current = point(event); interaction.pointerId = event.pointerId;
                    interaction.corner = resize instanceof HTMLElement ? resize.dataset.floatResize ?? '' : '';
                    root.setPointerCapture(event.pointerId);
                }
            }
            return;
        }
        if (event.button !== 0 || layout.maximized) return;
        const corner = target.closest('[data-corner]'), edgeElement = target.closest('[data-edge]');
        const drag = target.closest('.area-title-drag');
        if (!corner && !edgeElement && !drag) { updateActive(); return; }
        closeMenu(); event.preventDefault(); event.stopImmediatePropagation();
        const edge = edgeElement instanceof HTMLElement ? topology(layout).edges.find(e => e.id === edgeElement.dataset.edge) : null;
        const sourceId = edge ? edge.owners[0] : activeId;
        if (corner && event.shiftKey && !options.onPopout) { status('This workspace has no window-duplication handler.'); return; }
        arm(edge ? 'resize' : corner ? event.shiftKey ? 'duplicate' : 'corner' : 'move', sourceId);
        if (!interaction) return;
        interaction.start = interaction.current = point(event); interaction.pointerId = event.pointerId;
        interaction.shift = edge ? event.shiftKey : corner ? event.ctrlKey : event.shiftKey;
        interaction.corner = corner instanceof HTMLElement ? corner.dataset.corner ?? '' : '';
        if (edge) {
            interaction.edgeId = edge.id; interaction.axis = edge.axis;
            root.classList.add(`resizing-${edge.axis}`);
        }
        root.setPointerCapture(event.pointerId);
    }, { capture: true, signal: events.signal });
    function updateActive() {
        for (const [id, area] of mounted) area.element.classList.toggle('active', id === activeId);
    }
    root.addEventListener('pointermove', event => {
        const p = point(event);
        hoveredId = layout.maximized ?? areaAt(p)?.id ?? hoveredId;
        if (interaction) {
            if (interaction.pointerId !== null && interaction.pointerId !== event.pointerId) return;
            event.preventDefault(); updateInteraction(p, event.ctrlKey, event.altKey, event.shiftKey);
        } else if (root.dataset.workspaceTheme !== 'visual-studio' && activeId !== hoveredId) { activeId = hoveredId; updateActive(); }
    }, { signal: events.signal });
    root.addEventListener('pointerup', event => {
        if (interaction?.pointerId !== event.pointerId || event.button !== 0) return;
        updateInteraction(point(event), event.ctrlKey, event.altKey, event.shiftKey); finish();
    }, { signal: events.signal });
    root.addEventListener('pointercancel', () => { if (interaction) cancel(); }, { signal: events.signal });
    root.addEventListener('lostpointercapture', () => { if (interaction?.pointerId !== null && interaction) cancel(); }, { signal: events.signal });
    root.addEventListener('contextmenu', event => {
        const target = event.target instanceof Element ? event.target : null;
        if (suppressContextMenu) { event.preventDefault(); suppressContextMenu = false; return; }
        if (interaction) { event.preventDefault(); cancel(); return; }
        if (!target?.closest('.area-header, .area-corner, .area-edge')) return;
        event.preventDefault();
        const edgeElement = target.closest('[data-edge]');
        const edge = edgeElement instanceof HTMLElement ? topology(layout).edges.find(e => e.id === edgeElement.dataset.edge) : null;
        const areaElement = target.closest('[data-area]');
        const id = edge?.owners[0] ?? (areaElement instanceof HTMLElement ? areaElement.dataset.area : null) ?? hoveredId;
        openMenu(id, event.clientX, event.clientY);
    }, { signal: events.signal });
    window.addEventListener('pointerdown', event => {
        if (menu && event.target instanceof Node && !menu.contains(event.target)) closeMenu();
    }, { capture: true, signal: events.signal });
    window.addEventListener('keydown', event => {
        if (event.defaultPrevented) return;
        // Several workspaces can share a page. Route shortcuts to the hovered workspace,
        // falling back to keyboard focus, rather than running every instance's handler.
        const ownMenu = menu && event.target instanceof Node && menu.contains(event.target);
        if (!interaction && !ownMenu) {
            if (event.target instanceof Element && event.target.closest('.area-menu')) return;
            const hovered = document.querySelector('.blender-workspace:hover');
            if (hovered ? hovered !== root : !(event.target instanceof Node && root.contains(event.target))) return;
        }
        if (event.key === 'Escape') {
            if (menu) { closeMenu(); root.focus(); event.preventDefault(); }
            else if (interaction) { cancel(); event.preventDefault(); }
            return;
        }
        if (menu && ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
            const buttons = [...menu.querySelectorAll('button')].filter(button => !button.disabled);
            const index = buttons.indexOf(/** @type {HTMLButtonElement} */ (document.activeElement));
            const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 :
                (index + (event.key === 'ArrowUp' ? -1 : 1) + buttons.length) % buttons.length;
            buttons[next]?.focus(); event.preventDefault(); return;
        }
        if ((event.ctrlKey || event.metaKey) && event.code === 'Space') {
            event.preventDefault(); run(() => toggleMaximize(hoveredId)); return;
        }
        if (interaction) {
            if (interaction.kind === 'resize' && event.key === 'Shift') interaction.shift = true;
            if (['Shift', 'Control', 'Alt'].includes(event.key)) updateInteraction(interaction.current, event.ctrlKey, event.altKey, event.shiftKey);
            if (event.key === 'Enter') { event.preventDefault(); finish(); }
            return;
        }
        const editingText = event.target instanceof Element && !!event.target.closest('input,textarea,select,[contenteditable]');
        if (options.historyShortcuts !== false && !editingText && (event.ctrlKey || event.metaKey) && ['z', 'y'].includes(event.key.toLowerCase())) {
            event.preventDefault(); undo(event.shiftKey || event.key.toLowerCase() === 'y');
        }
        const target = event.target instanceof HTMLElement ? event.target : null;
        if (target?.dataset.edge && event.key.startsWith('Arrow')) {
            const before = snapshot(), edge = topology(before).edges.find(edge => edge.id === target.dataset.edge);
            if (!edge) return;
            if (edge.axis === 'x' ? !['ArrowLeft', 'ArrowRight'].includes(event.key) : !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
            event.preventDefault();
            const direction = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1;
            const position = edge.position + direction * 10 / (edge.axis === 'x' ? root.clientWidth : root.clientHeight);
            run(() => commit(resizeBoundary(before, edge.id, position, { minimumWidth: minimum('x'), minimumHeight: minimum('y'), extend: event.shiftKey }), before));
            const updated = topology(layout).edges.filter(candidate => candidate.axis === edge.axis &&
                candidate.owners.includes(edge.owners[0]) && candidate.owners.includes(edge.owners[1]))
                .sort((a, b) => Math.abs(a.position - position) - Math.abs(b.position - position))[0];
            edgeLayer.querySelectorAll('[data-edge]').forEach(element => {
                if (element instanceof HTMLElement && element.dataset.edge === updated?.id) element.focus();
            });
        }
    }, { signal: events.signal });
    window.addEventListener('keyup', event => {
        if (!interaction) return;
        if (interaction.kind === 'resize' && event.key === 'Shift') interaction.shift = false;
        if (['Shift', 'Control', 'Alt'].includes(event.key)) updateInteraction(interaction.current, event.ctrlKey, event.altKey, event.shiftKey);
    }, { signal: events.signal });
    window.addEventListener('blur', () => { if (interaction) cancel(); clearTabDrag(); closeMenu(); }, { signal: events.signal });
    let observedWidth = root.clientWidth, observedHeight = root.clientHeight;
    const observer = new ResizeObserver(() => {
        const resized = root.clientWidth !== observedWidth || root.clientHeight !== observedHeight;
        observedWidth = root.clientWidth; observedHeight = root.clientHeight;
        // ResizeObserver also sends an initial notification. It must not cancel a gesture
        // that happened to start before the browser delivered that first callback.
        if (resized && interaction) cancel();
        resizeEditors();
        for (const view of mounted.values()) view.tabs.fit();
    });
    observer.observe(root);
    render(); hint();

    return {
        getLayout: snapshot,
        openEditor: openEditorRequest,
        openWindow: openEditorRequest,
        closeEditor: closeEditorRequest,
        closeWindow,
        floatWindow: makeFloating,
        dockWindow: attachWindow,
        pinWindow,
        focusWindow,
        /** @param {string} areaId @param {string} editor @param {Record<string, Json>} [states] @param {string} [title] */
        addTab(areaId, editor, states = {}, title) {
            if (!options.editors[editor]) throw new Error('Unknown editor type.');
            const before = snapshot(), next = addTab(before, areaId, editor, states, title);
            const tabId = findArea(next, areaId).activeTab;
            commit(next, before); return tabId;
        },
        /** @param {string} areaId @param {string} tabId */
        activateTab(areaId, tabId) { const before = snapshot(); commit(activateTab(before, areaId, tabId), before); },
        /** @param {string} areaId @param {string} tabId */
        closeTab(areaId, tabId) { const before = snapshot(); commit(closeTab(before, areaId, tabId), before); },
        /** @param {string} areaId @param {string} tabId @param {string} title */
        renameTab(areaId, tabId, title) {
            const before = snapshot(), next = structuredClone(before);
            const tab = ensureTabs(findArea(next, areaId)).find(tab => tab.id === tabId);
            if (!tab) throw new Error('Unknown tab.');
            tab.title = title; commit(next, before);
        },
        /** @param {string} sourceId @param {string} tabId @param {string} targetId
         * @param {{beforeTab?: string, side?: import('./layout.js').Side}} [settings] */
        moveTab(sourceId, tabId, targetId, settings = {}) {
            const before = snapshot();
            const axis = settings.side === 'left' || settings.side === 'right' ? 'x' : 'y';
            commit(moveTab(before, sourceId, tabId, targetId, { ...settings, minimum: minimum(axis) }), before, true);
        },
        /** Switch presentation without rebuilding editors or adding a layout history entry.
         * @param {string} theme
         */
        setTheme(theme) {
            if (interaction) cancel();
            for (const area of mounted.values()) area.tabs.closeMenu();
            root.dataset.workspaceTheme = theme;
            if (menu) menu.dataset.workspaceTheme = theme;
            render();
        },
        /** @param {unknown} value */
        load(value) {
            const next = readLayout(value); // Validate before disposing a working editor.
            if (interaction) cancel();
            closeMenu();
            const before = snapshot(); commit(next, before, true);
        },
        undo: () => undo(), redo: () => undo(true),
        /** @param {string} id @param {'x'|'y'} axis */
        split(id, axis) { const before = snapshot(); commit(splitArea(before, id, axis, 0.5, minimum(axis)), before); },
        /** @param {string} id */
        maximize: toggleMaximize,
        dispose() {
            if (interaction) cancel();
            clearTabDrag();
            disposed = true; events.abort(); observer.disconnect(); closeMenu(); clearEditors();
            areaLayer.remove(); floatingLayer.remove(); edgeLayer.remove(); overlay.remove(); guide.remove();
            root.classList.remove('blender-workspace');
            delete root.dataset.workspaceTheme;
        }
    };
}
