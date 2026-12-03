// @ts-check
import { readLayout, findArea, splitArea, joinAreas, joinBounds, neighborSide, closeArea, swapEditors, dockArea, resizeBoundary, boundaryEdges, topology, right, bottom } from './layout.js';
import { dockingTarget, splitFactor } from './gestures.js';
import { createDropdown } from './dropdown.js';
import { createSharedState } from './sharedState.js';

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
/** @typedef {{label: string, icon: string, symbol?: string, create: (host: HTMLElement, state: Json | undefined, context: {changed: () => void, header: HTMLElement, sharedState: import('./sharedState.js').SharedState}) => EditorInstance}} EditorDefinition */
/** @typedef {{element: HTMLElement, header: HTMLElement, instance: EditorInstance}} MountedEditor */
/** @typedef {{element: HTMLElement, select: HTMLSelectElement, dropdown: ReturnType<typeof createDropdown>, icon: HTMLElement, maximize: HTMLButtonElement, body: HTMLElement, editors: Map<string, MountedEditor>, events: AbortController}} MountedArea */
/** @typedef {{kind: 'resize' | 'corner' | 'move' | 'split' | 'join' | 'duplicate', before: Layout, sourceId: string, edgeId: string,
 * axis: 'x' | 'y', start: Point, current: Point, targetId: string | null, side: Side | 'center', factor: number,
 * pointerId: number | null, corner: string, moved: boolean, shift: boolean, preview: Layout | null}} Interaction */

/** Blender-style areas rendered with ordinary HTML. No docking library or UI framework.
 * @param {HTMLElement} root
 * @param {{layout: Layout, editors: Record<string, EditorDefinition>, theme?: string, onChange?: (layout: Layout) => void,
 * onStatus?: (message: string) => void, onPopout?: (area: Area) => void, historyShortcuts?: boolean,
 * sharedState?: import('./sharedState.js').SharedState}} options
 */
export function createWorkspace(root, options) {
    const sharedState = options.sharedState ?? createSharedState();
    let layout = readLayout(options.layout);
    const events = new AbortController();
    /** @type {Map<string, MountedArea>} */
    const mounted = new Map();
    /** @type {Layout[]} */
    const past = [];
    /** @type {Layout[]} */
    const future = [];
    /** @type {Interaction | null} */
    let interaction = null;
    let activeId = layout.areas[0].id;
    let hoveredId = activeId;
    let disposed = false;
    let suppressContextMenu = false;
    /** @type {HTMLDivElement | null} */
    let menu = null;
    /** @type {AbortController | null} */
    let menuEvents = null;
    const areaLayer = document.createElement('div');
    areaLayer.className = 'area-layer';
    const edgeLayer = document.createElement('div');
    edgeLayer.className = 'edge-layer';
    const overlay = document.createElement('div');
    overlay.className = 'operation-preview'; overlay.hidden = true;
    const guide = document.createElement('div');
    guide.className = 'split-guide'; guide.hidden = true;
    root.classList.add('blender-workspace');
    root.dataset.workspaceTheme = options.theme ?? 'blender';
    root.tabIndex = 0;
    root.append(areaLayer, edgeLayer, overlay, guide);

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
    function areaAt(p, state = layout) {
        return state.areas.find(area => p.x >= area.x && p.x <= right(area) && p.y >= area.y && p.y <= bottom(area));
    }
    /** @param {HTMLElement} element @param {import('./layout.js').Rect} bounds */
    function place(element, bounds) {
        Object.assign(element.style, { left: `${bounds.x * 100}%`, top: `${bounds.y * 100}%`,
            width: `${bounds.width * 100}%`, height: `${bounds.height * 100}%` });
    }
    /** @param {'x' | 'y'} axis */
    function minimum(axis) { return axis === 'x' ? Math.min(0.22, 150 / Math.max(root.clientWidth, 1)) : Math.min(0.18, 86 / Math.max(root.clientHeight, 1)); }

    /** Capture editor contents before changing geometry or transferring editors. */
    function snapshot() {
        for (const area of layout.areas) {
            const view = mounted.get(area.id);
            if (view) for (const [type, editor] of view.editors) {
                if (editor.instance.save) area.states[type] = structuredClone(editor.instance.save());
            }
        }
        return structuredClone(layout);
    }
    function changed() { if (!disposed) options.onChange?.(snapshot()); }
    /** @param {MountedArea} area */
    function disposeArea(area) {
        area.dropdown.dispose();
        area.events.abort();
        for (const editor of area.editors.values()) editor.instance.dispose?.();
        area.element.remove();
    }
    /** Drop editor instances only when replacing their underlying state (undo/load/swap). */
    function clearEditors() { for (const area of mounted.values()) disposeArea(area); mounted.clear(); }
    /** @param {Layout} next @param {Layout} before @param {boolean} [recreate] */
    function commit(next, before, recreate = false) {
        next = readLayout(next);
        if (JSON.stringify(next) === JSON.stringify(before)) { render(); hint(); return; }
        past.push(before); if (past.length > 60) past.shift(); future.length = 0;
        if (recreate) clearEditors();
        layout = next;
        if (!layout.areas.some(area => area.id === activeId)) activeId = layout.areas[0].id;
        render(); changed();
    }
    /** @param {string} id @param {string} type */
    function setEditor(id, type) {
        if (!options.editors[type]) throw new Error('Unknown editor type.');
        const before = snapshot();
        findArea(layout, id).editor = type;
        commit(layout, before);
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
        header.append(tab, title, maximize, more);
        const body = document.createElement('div'); body.className = 'area-body';
        element.append(header, body);
        for (const corner of ['tl', 'tr', 'bl', 'br']) {
            const handle = document.createElement('div'); handle.className = `area-corner ${corner}`;
            handle.dataset.corner = corner; handle.title = 'Drag inward: split. Drag to neighbor: join/dock. Ctrl-drag: swap. Shift-drag: duplicate window.';
            element.append(handle);
        }
        areaLayer.append(element);
        const dropdown = createDropdown(select, {
            theme: () => root.dataset.workspaceTheme ?? 'blender',
            icon: value => options.editors[value]?.symbol,
            onOpen: () => { if (interaction) cancel(); closeMenu(); }
        });
        return { element, select, dropdown, icon, maximize, body, editors: new Map(), events: areaEvents };
    }
    function resizeEditors() {
        for (const area of layout.areas) {
            const view = mounted.get(area.id);
            if (!view) continue;
            const visible = !layout.maximized || layout.maximized === area.id;
            for (const [type, editor] of view.editors) {
                const shown = visible && type === area.editor;
                editor.instance.visibility?.(shown);
                if (shown) editor.instance.resize?.(view.body.clientWidth, view.body.clientHeight);
            }
        }
    }
    function render() {
        const ids = new Set(layout.areas.map(area => area.id));
        if (!ids.has(activeId)) activeId = layout.areas[0].id;
        if (!ids.has(hoveredId)) hoveredId = activeId;
        for (const [id, area] of mounted) if (!ids.has(id)) { disposeArea(area); mounted.delete(id); }
        for (const area of layout.areas) {
            let view = mounted.get(area.id);
            if (!view) { view = mountArea(area); mounted.set(area.id, view); }
            view.element.hidden = !!layout.maximized && layout.maximized !== area.id;
            view.element.classList.toggle('active', area.id === activeId);
            view.element.classList.toggle('maximized', layout.maximized === area.id);
            place(view.element, layout.maximized === area.id ? { x: 0, y: 0, width: 1, height: 1 } : area);
            view.select.value = area.editor;
            view.icon.dataset.icon = options.editors[area.editor]?.symbol ?? 'article';
            view.maximize.dataset.icon = layout.maximized === area.id ? 'collapse_content' : 'expand_content';
            for (const option of view.select.options) {
                const definition = options.editors[option.value];
                const text = root.dataset.workspaceTheme === 'visual-studio' ? definition.label : `${definition.icon}  ${definition.label}`;
                if (option.text !== text) option.text = text;
            }
            view.dropdown.refresh();
            if (!view.editors.has(area.editor)) {
                const definition = options.editors[area.editor];
                const host = document.createElement('div'); host.className = 'editor-host';
                const header = document.createElement('div'); header.className = 'area-editor-controls';
                view.element.querySelector('.area-title-drag')?.before(header);
                view.body.append(host);
                if (definition) {
                    const instance = definition.create(host, area.states[area.editor], { changed, header, sharedState });
                    view.editors.set(area.editor, { element: host, header, instance });
                } else {
                    host.textContent = `Editor “${area.editor}” is unavailable. Choose another editor above.`;
                    view.editors.set(area.editor, { element: host, header, instance: {} });
                }
            }
            for (const [type, editor] of view.editors) editor.element.hidden = editor.header.hidden = type !== area.editor;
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
    }

    /** @param {string} id */
    function toggleMaximize(id) {
        if (interaction) cancel();
        if (!layout.areas.some(area => area.id === id)) id = activeId;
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
        const maximized = layout.maximized !== null;
        item('Split vertically', () => arm('split', id, 'x'), maximized);
        item('Split horizontally', () => arm('split', id, 'y'), maximized);
        item('Join into neighbor…', () => arm('join', id), maximized || layout.areas.length === 1);
        item('Close area', () => { const before = snapshot(); commit(closeArea(before, id), before); }, maximized || layout.areas.length === 1);
        item('Swap with area…', () => { arm('move', id); if (interaction) interaction.shift = true; }, maximized || layout.areas.length === 1);
        item(maximized ? 'Restore area    Ctrl Space' : 'Maximize area    Ctrl Space', () => toggleMaximize(id));
        if (options.onPopout) item('Duplicate into new window', () => { options.onPopout?.(structuredClone(findArea(snapshot(), id))); });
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
        status(kind === 'split' ? 'Move the split line and click to confirm. Middle click flips direction. Escape cancels.' :
            'Choose the destination area. Click to confirm; Escape cancels.');
    }
    function hidePreview() { overlay.hidden = guide.hidden = true; root.classList.remove('modal', 'resizing-x', 'resizing-y'); }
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
    /** @param {Point} p @param {boolean} ctrl @param {boolean} [alt] */
    function updateInteraction(p, ctrl, alt = false) {
        const op = interaction;
        if (!op) return;
        op.current = p;
        const source = findArea(op.before, op.sourceId);
        op.moved ||= Math.hypot((p.x - op.start.x) * root.clientWidth, (p.y - op.start.y) * root.clientHeight) > 7;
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
        if (op.kind === 'duplicate' && op.moved) {
            render(); options.onPopout?.(structuredClone(findArea(op.before, op.sourceId))); return;
        }
        if (op.preview) {
            const recreate = op.kind !== 'resize' && !splitting;
            commit(op.preview, op.before, recreate);
            status('Workspace updated. Ctrl + Z undoes the layout change.');
        } else { layout = op.before; render(); hint(); }
    }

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
            else if (event.button === 1 && interaction.kind === 'split') { interaction.axis = interaction.axis === 'x' ? 'y' : 'x'; updateInteraction(point(event), event.ctrlKey, event.altKey); }
            else if (event.button === 0) { updateInteraction(point(event), event.ctrlKey, event.altKey); finish(); }
            return;
        }
        const areaElement = target.closest('[data-area]');
        if (areaElement instanceof HTMLElement) activeId = hoveredId = areaElement.dataset.area ?? activeId;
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
            event.preventDefault(); updateInteraction(p, event.ctrlKey, event.altKey);
        } else if (root.dataset.workspaceTheme !== 'visual-studio' && activeId !== hoveredId) { activeId = hoveredId; updateActive(); }
    }, { signal: events.signal });
    root.addEventListener('pointerup', event => {
        if (interaction?.pointerId !== event.pointerId || event.button !== 0) return;
        updateInteraction(point(event), event.ctrlKey, event.altKey); finish();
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
            if (['Shift', 'Control', 'Alt'].includes(event.key)) updateInteraction(interaction.current, event.ctrlKey, event.altKey);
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
        if (['Shift', 'Control', 'Alt'].includes(event.key)) updateInteraction(interaction.current, event.ctrlKey, event.altKey);
    }, { signal: events.signal });
    window.addEventListener('blur', () => { if (interaction) cancel(); closeMenu(); }, { signal: events.signal });
    let observedWidth = root.clientWidth, observedHeight = root.clientHeight;
    const observer = new ResizeObserver(() => {
        const resized = root.clientWidth !== observedWidth || root.clientHeight !== observedHeight;
        observedWidth = root.clientWidth; observedHeight = root.clientHeight;
        // ResizeObserver also sends an initial notification. It must not cancel a gesture
        // that happened to start before the browser delivered that first callback.
        if (resized && interaction) cancel();
        resizeEditors();
    });
    observer.observe(root);
    render(); hint();

    return {
        getLayout: snapshot,
        /** Switch presentation without rebuilding editors or adding a layout history entry.
         * @param {string} theme
         */
        setTheme(theme) {
            if (interaction) cancel();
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
            disposed = true; events.abort(); observer.disconnect(); closeMenu(); clearEditors();
            areaLayer.remove(); edgeLayer.remove(); overlay.remove(); guide.remove();
            root.classList.remove('blender-workspace');
            delete root.dataset.workspaceTheme;
        }
    };
}
