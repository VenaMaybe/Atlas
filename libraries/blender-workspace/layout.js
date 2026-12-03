// @ts-check
// Browser implementation informed by Blender's ScrArea/ScrVert/ScrEdge model.
// See README.md for source references and differences. No native Blender runtime is used.

/** @typedef {import('./types').Json} Json */
/** @typedef {{x: number, y: number, width: number, height: number}} Rect */
/** @typedef {{id: string, editor: string, states: Record<string, Json>, title?: string, content?: Json, key?: string}} EditorTab */
/** @typedef {Rect & {id: string, editor: string, states: Record<string, Json>, tabs?: EditorTab[], activeTab?: string}} Area */
/** @typedef {Area & {pinned: boolean}} FloatingArea */
/** @typedef {{version: 1, areas: Area[], floating?: FloatingArea[], maximized: string | null}} Layout */
/** @param {Layout} layout @returns {Area[]} */
export const allAreas = layout => [...layout.areas, ...(layout.floating ?? [])];
/** @typedef {{id: string, x: number, y: number}} Vertex */
/** @typedef {{id: string, axis: 'x' | 'y', position: number, start: number, end: number, owners: string[], vertices: [string,string]}} Edge */
/** @typedef {'left' | 'right' | 'top' | 'bottom'} Side */
const EPSILON = 1e-8;
/** @param {number} a @param {number} b */
const equal = (a, b) => Math.abs(a - b) < EPSILON;
/** @param {number} value */
const clean = value => Math.round(value * 1e9) / 1e9;
const newId = () => `area-${crypto.randomUUID()}`;
/** @param {Rect} rect */
export const right = rect => clean(rect.x + rect.width);
/** @param {Rect} rect */
export const bottom = rect => clean(rect.y + rect.height);

/** Geometry is normalized to the workspace; layout size is independent of browser pixels.
 * @param {string} [editor] @returns {Layout}
 */
export function singleArea(editor = 'viewport') {
    return { version: 1, maximized: null, areas: [{ id: newId(), editor, states: {}, x: 0, y: 0, width: 1, height: 1 }] };
}

/** Reject invalid documents before changing a live workspace. @param {unknown} value @returns {Layout} */
export function readLayout(value) {
    if (!value || typeof value !== 'object') throw new Error('Expected a workspace document.');
    const layout = /** @type {Layout} */ (value);
    if (layout.version !== 1 || !Array.isArray(layout.areas) || (!layout.areas.length && !Array.isArray(layout.floating)) ||
        (layout.floating !== undefined && !Array.isArray(layout.floating)) || allAreas(layout).length > 100) {
        throw new Error('Expected a version 1 workspace with 1–100 areas.');
    }
    const ids = new Set();
    let size = 0;
    for (const area of allAreas(layout)) {
        if (!area || typeof area.id !== 'string' || ids.has(area.id) || typeof area.editor !== 'string' ||
            !area.states || typeof area.states !== 'object' || Array.isArray(area.states)) throw new Error('Invalid area identity or editor state.');
        ids.add(area.id);
        if (area.tabs !== undefined) {
            if (!Array.isArray(area.tabs) || !area.tabs.length || area.tabs.length > 100) throw new Error('Expected 1–100 editor tabs.');
            const tabIds = new Set();
            for (const tab of area.tabs) {
                if (!tab || typeof tab.id !== 'string' || !tab.id || tabIds.has(tab.id) || typeof tab.editor !== 'string' ||
                    !tab.states || typeof tab.states !== 'object' || Array.isArray(tab.states) ||
                    (tab.title !== undefined && typeof tab.title !== 'string') ||
                    (tab.key !== undefined && typeof tab.key !== 'string')) throw new Error('Invalid editor tab.');
                tabIds.add(tab.id);
            }
            if (!tabIds.has(area.activeTab)) throw new Error('Missing active tab.');
        } else if (area.activeTab !== undefined) throw new Error('Active tab requires editor tabs.');
        if (![area.x, area.y, area.width, area.height].every(Number.isFinite) || area.width <= EPSILON || area.height <= EPSILON ||
            area.x < -EPSILON || area.y < -EPSILON || right(area) > 1 + EPSILON || bottom(area) > 1 + EPSILON) {
            throw new Error('Area bounds must fit inside the workspace.');
        }
        if (layout.areas.includes(area)) size += area.width * area.height;
        else if (typeof /** @type {FloatingArea} */ (area).pinned !== 'boolean') throw new Error('Invalid floating pin state.');
    }
    for (let i = 0; i < layout.areas.length; i++) for (let j = i + 1; j < layout.areas.length; j++) {
        const a = layout.areas[i], b = layout.areas[j];
        if (Math.min(right(a), right(b)) - Math.max(a.x, b.x) > EPSILON &&
            Math.min(bottom(a), bottom(b)) - Math.max(a.y, b.y) > EPSILON) throw new Error('Areas cannot overlap.');
    }
    if (layout.areas.length && Math.abs(size - 1) > 1e-7) throw new Error('Areas must cover the whole workspace without gaps.');
    if (layout.maximized !== null && !ids.has(layout.maximized)) throw new Error('Missing maximized area.');
    return structuredClone(layout);
}

/** @param {Layout} layout @param {string} id */
export function findArea(layout, id) {
    const area = allAreas(layout).find(area => area.id === id);
    if (!area) throw new Error('This area no longer exists.');
    return area;
}

/** Build shared corner vertices and boundary segments, including T-junctions.
 * Unlike a split tree, the graph has no historical parent/child restrictions.
 * @param {Layout} layout
 */
export function topology(layout) {
    /** @type {Map<string, Vertex>} */
    const vertices = new Map();
    /** @param {number} x @param {number} y */
    function vertex(x, y) {
        const id = `${clean(x)},${clean(y)}`;
        if (!vertices.has(id)) vertices.set(id, { id, x: clean(x), y: clean(y) });
        return id;
    }
    /** @type {Map<string, string[]>} */
    const corners = new Map();
    for (const area of layout.areas) corners.set(area.id, [vertex(area.x, area.y), vertex(right(area), area.y),
        vertex(right(area), bottom(area)), vertex(area.x, bottom(area))]);
    /** @type {Map<string, Edge>} */
    const edges = new Map();
    for (const area of layout.areas) {
        const sides = /** @type {const} */ ([['x', area.x, area.y, bottom(area)], ['x', right(area), area.y, bottom(area)],
            ['y', area.y, area.x, right(area)], ['y', bottom(area), area.x, right(area)]]);
        for (const [axis, position, start, end] of sides) {
            const points = [...vertices.values()].filter(v => equal(v[axis], position) &&
                v[axis === 'x' ? 'y' : 'x'] >= start - EPSILON && v[axis === 'x' ? 'y' : 'x'] <= end + EPSILON)
                .sort((a, b) => a[axis === 'x' ? 'y' : 'x'] - b[axis === 'x' ? 'y' : 'x']);
            for (let i = 0; i < points.length - 1; i++) {
                const a = points[i], b = points[i + 1], id = `${a.id}:${b.id}`;
                let edge = edges.get(id);
                if (!edge) {
                    edge = { id, axis, position, start: a[axis === 'x' ? 'y' : 'x'], end: b[axis === 'x' ? 'y' : 'x'],
                        owners: [], vertices: [a.id, b.id] };
                    edges.set(id, edge);
                }
                edge.owners.push(area.id);
            }
        }
    }
    return { vertices: [...vertices.values()], edges: [...edges.values()], corners };
}

/** @param {Layout} layout @param {string} id @param {'x' | 'y'} axis
 * @param {number} factor Relative position inside the area, not the whole workspace.
 * @param {number} [minimum] Minimum normalized width/height.
 * @returns {Layout}
 */
export function splitArea(layout, id, axis, factor, minimum = 0.04) {
    if (!layout.areas.some(area => area.id === id)) throw new Error('Splits require a docked area.');
    const next = structuredClone(layout), area = findArea(next, id);
    if (next.areas.length >= 100) throw new Error('The prototype supports up to 100 areas.');
    const size = axis === 'x' ? area.width : area.height;
    if (size < minimum * 2 - EPSILON) throw new Error('This area is too small to split.');
    const fraction = Math.max(minimum / size, Math.min(1 - minimum / size, factor));
    const other = structuredClone(area);
    other.id = newId();
    if (area.tabs) {
        const active = structuredClone(area.tabs.find(tab => tab.id === area.activeTab));
        if (!active) throw new Error('Missing active tab.');
        other.tabs = [active]; other.activeTab = active.id;
        other.editor = active.editor; other.states = active.states;
    }
    if (axis === 'x') {
        const split = clean(area.x + area.width * fraction);
        other.x = split; other.width = clean(right(area) - split); area.width = clean(split - area.x);
    } else {
        const split = clean(area.y + area.height * fraction);
        other.y = split; other.height = clean(bottom(area) - split); area.height = clean(split - area.y);
    }
    next.areas.push(other);
    return readLayout(next);
}

/** @param {Rect} a @param {Rect} b @returns {Side | null} Direction of b from a. */
export function neighborSide(a, b) {
    const horizontal = Math.min(right(a), right(b)) - Math.max(a.x, b.x) > EPSILON;
    const vertical = Math.min(bottom(a), bottom(b)) - Math.max(a.y, b.y) > EPSILON;
    if (vertical && equal(a.x, right(b))) return 'left';
    if (vertical && equal(right(a), b.x)) return 'right';
    if (horizontal && equal(a.y, bottom(b))) return 'top';
    if (horizontal && equal(bottom(a), b.y)) return 'bottom';
    return null;
}

/** Intersection band used by Blender-style joins, even at a T-junction.
 * @param {Rect} a @param {Rect} b @returns {Rect | null}
 */
export function joinBounds(a, b) {
    const side = neighborSide(a, b);
    if (!side) return null;
    if (side === 'left' || side === 'right') return { x: Math.min(a.x, b.x), y: Math.max(a.y, b.y),
        width: clean(Math.max(right(a), right(b)) - Math.min(a.x, b.x)),
        height: clean(Math.min(bottom(a), bottom(b)) - Math.max(a.y, b.y)) };
    return { x: Math.max(a.x, b.x), y: Math.min(a.y, b.y),
        width: clean(Math.min(right(a), right(b)) - Math.max(a.x, b.x)),
        height: clean(Math.max(bottom(a), bottom(b)) - Math.min(a.y, b.y)) };
}

/** Preserve rectangular remainders when joining editors with different edge lengths.
 * @param {Area} area @param {Rect} cut @returns {Area[]}
 */
function remainders(area, cut) {
    const x = Math.max(area.x, cut.x), y = Math.max(area.y, cut.y);
    const endX = Math.min(right(area), right(cut)), endY = Math.min(bottom(area), bottom(cut));
    const pieces = [
        { x: area.x, y: area.y, width: area.width, height: clean(y - area.y) },
        { x: area.x, y: endY, width: area.width, height: clean(bottom(area) - endY) },
        { x: area.x, y, width: clean(x - area.x), height: clean(endY - y) },
        { x: endX, y, width: clean(right(area) - endX), height: clean(endY - y) }
    ];
    return pieces.filter(piece => piece.width > EPSILON && piece.height > EPSILON)
        .map(piece => ({ ...structuredClone(area), ...piece, id: newId() }));
}

/** Keep one source editor; neighbors fill any unmatched parts of its old rectangle.
 * @param {Layout} layout @param {string} keepId @param {string} removeId @returns {Layout}
 */
export function joinAreas(layout, keepId, removeId) {
    const keep = findArea(layout, keepId), remove = findArea(layout, removeId);
    const combined = joinBounds(keep, remove);
    if (!combined) throw new Error('Choose an area sharing an edge.');
    let next = structuredClone(layout);
    next.areas = next.areas.filter(area => area.id !== keepId && area.id !== removeId);
    const sourceRemainders = remainders(keep, combined);
    next.areas.push(...sourceRemainders, ...remainders(remove, combined), { ...structuredClone(keep), ...combined });
    next.maximized = null;
    // The retained editor belongs only in the joined band. Expanding neighboring editors
    // into its old strips avoids silently creating additional instances of that editor.
    for (const remainder of sourceRemainders) next = closeArea(next, remainder.id, [], [keepId]);
    return readLayout(next);
}

/** Fill a closed area's space by extending all neighbors along one complete side.
 * @param {Layout} layout @param {string} id
 * @param {string[]} [preserve] Prefer leaving these areas alone when edge alignments tie.
 * @param {string[]} [exclude] Never trim or expand these areas while filling the hole.
 * @returns {Layout}
 */
export function closeArea(layout, id, preserve = [], exclude = []) {
    if (layout.areas.length === 1) throw new Error('The last area cannot be closed.');
    const area = findArea(layout, id);
    // Blender closes trimmed remainders recursively. We preserve editor contents instead,
    // so rank complete sides by the extra panels they would create before edge alignment.
    /** @type {Side[]} */
    const sides = ['left', 'right', 'top', 'bottom'];
    const choices = sides.flatMap(side => {
        const neighbors = layout.areas.filter(candidate => candidate.id !== id && neighborSide(area, candidate) === side);
        if (!neighbors.length || neighbors.some(neighbor => exclude.includes(neighbor.id))) return [];
        const horizontal = side === 'left' || side === 'right';
        const length = horizontal ? area.height : area.width;
        const start = horizontal ? area.y : area.x;
        const end = horizontal ? bottom(area) : right(area);
        let extraPanels = 0, alignment = 0;
        for (const neighbor of neighbors) {
            const neighborStart = horizontal ? neighbor.y : neighbor.x;
            const neighborEnd = horizontal ? bottom(neighbor) : right(neighbor);
            const neighborLength = horizontal ? neighbor.height : neighbor.width;
            if (neighborStart < start - EPSILON) extraPanels++;
            if (neighborEnd > end + EPSILON) extraPanels++;
            alignment = Math.max(alignment, Math.min(length, neighborLength) / Math.max(length, neighborLength));
        }
        const touchesPreserved = neighbors.some(neighbor => preserve.includes(neighbor.id));
        return [{ side, extraPanels, alignment, touchesPreserved }];
    }).sort((a, b) => a.extraPanels - b.extraPanels || b.alignment - a.alignment ||
        Number(a.touchesPreserved) - Number(b.touchesPreserved));
    const side = choices[0]?.side;
    if (!side) throw new Error('No neighboring editor can fill this area.');
    const neighbors = layout.areas.filter(candidate => candidate.id !== id && neighborSide(area, candidate) === side);
    const horizontal = side === 'left' || side === 'right';
    const next = structuredClone(layout);
    const ids = new Set([id, ...neighbors.map(area => area.id)]);
    next.areas = next.areas.filter(area => !ids.has(area.id));
    for (const neighbor of neighbors) {
        const band = horizontal ? { x: neighbor.x, y: Math.max(area.y, neighbor.y), width: neighbor.width,
            height: clean(Math.min(bottom(area), bottom(neighbor)) - Math.max(area.y, neighbor.y)) } :
            { x: Math.max(area.x, neighbor.x), y: neighbor.y,
                width: clean(Math.min(right(area), right(neighbor)) - Math.max(area.x, neighbor.x)), height: neighbor.height };
        next.areas.push(...remainders(neighbor, band));
        const expanded = joinBounds(area, band);
        if (!expanded) throw new Error('Could not extend neighboring editors.');
        next.areas.push({ ...structuredClone(neighbor), ...expanded });
    }
    next.maximized = null;
    return readLayout(next);
}

/** @param {Layout} layout @param {string} aId @param {string} bId @returns {Layout} */
export function swapEditors(layout, aId, bId) {
    const next = structuredClone(layout), a = findArea(next, aId), b = findArea(next, bId);
    [a.editor, b.editor] = [b.editor, a.editor];
    [a.states, b.states] = [b.states, a.states];
    [a.tabs, b.tabs] = [b.tabs, a.tabs];
    [a.activeTab, b.activeTab] = [b.activeTab, a.activeTab];
    return next;
}

/** Relocate an editor to a new edge, filling its original space with neighboring editors.
 * @param {Layout} layout @param {string} sourceId @param {string} targetId @param {Side} side
 * @param {number} [minimum] @param {number} [factor] Fraction of the target occupied by the moved editor.
 * @returns {Layout}
 */
export function dockArea(layout, sourceId, targetId, side, minimum = 0.04, factor = 0.5) {
    if (sourceId === targetId) return layout;
    const source = structuredClone(findArea(layout, sourceId));
    const leading = side === 'left' || side === 'top';
    // Split the destination BEFORE closing the source, as Blender's area_docking_apply does.
    // Closing first could stretch the target and manufacture an unrelated remainder editor.
    const split = splitArea(layout, targetId, side === 'left' || side === 'right' ? 'x' : 'y', leading ? factor : 1 - factor, minimum);
    const added = split.areas.find(area => !layout.areas.some(old => old.id === area.id));
    if (!added) throw new Error('Could not create docked area.');
    // Transfer contents while keeping area IDs unique until the original source is gone.
    const destinationId = leading ? targetId : added.id;
    const remainingId = leading ? added.id : targetId;
    const targetContent = findArea(layout, targetId);
    Object.assign(findArea(split, remainingId), structuredClone({ editor: targetContent.editor,
        states: targetContent.states, tabs: targetContent.tabs, activeTab: targetContent.activeTab }));
    const destination = findArea(split, destinationId);
    destination.editor = source.editor; destination.states = source.states;
    destination.tabs = source.tabs; destination.activeTab = source.activeTab;
    const closed = closeArea(split, sourceId, [targetId, added.id]);
    const moved = findArea(closed, destinationId);
    const remaining = findArea(closed, remainingId);
    // Keep the target's identity and state on its remaining half.
    remaining.id = targetId;
    moved.id = sourceId;
    return readLayout(closed);
}

/** Connected collinear boundary segments selected by one resize gesture.
 * @param {Layout} layout @param {string} edgeId @param {boolean} [extend] @returns {Edge[]}
 */
export function boundaryEdges(layout, edgeId, extend = false) {
    const graph = topology(layout), edge = graph.edges.find(edge => edge.id === edgeId);
    if (!edge || edge.owners.length !== 2) return [];
    const candidates = graph.edges.filter(candidate => candidate.axis === edge.axis && equal(candidate.position, edge.position) && candidate.owners.length === 2);
    const selected = new Set([edge]);
    let changed = true;
    while (changed) {
        changed = false;
        for (const candidate of candidates) if (!selected.has(candidate) && (extend || [...selected].some(current =>
            candidate.start <= current.end + EPSILON && candidate.end >= current.start - EPSILON))) {
            selected.add(candidate); changed = true;
        }
    }
    return [...selected];
}

/** Move a continuous shared boundary. Shift extends to disconnected aligned segments.
 * Always calculate from the gesture's initial snapshot; Escape can restore it exactly.
 * @param {Layout} original @param {string} edgeId @param {number} requested
 * @param {{minimumWidth?: number, minimumHeight?: number, extend?: boolean, snapDistance?: number}} [options]
 * @returns {Layout}
 */
export function resizeBoundary(original, edgeId, requested, options = {}) {
    const graph = topology(original), edge = graph.edges.find(edge => edge.id === edgeId);
    if (!edge || edge.owners.length !== 2) return structuredClone(original);
    const selected = boundaryEdges(original, edgeId, options.extend);
    const ids = new Set(selected.flatMap(edge => edge.owners));
    const minimum = edge.axis === 'x' ? options.minimumWidth ?? 0.04 : options.minimumHeight ?? 0.04;
    let min = 0, max = 1;
    for (const area of original.areas.filter(area => ids.has(area.id))) {
        const start = area[edge.axis], end = edge.axis === 'x' ? right(area) : bottom(area);
        if (equal(end, edge.position)) min = Math.max(min, start + minimum);
        if (equal(start, edge.position)) max = Math.min(max, end - minimum);
    }
    if (min > max) return structuredClone(original);
    let position = Math.max(min, Math.min(max, requested));
    if (options.snapDistance) {
        const snapDistance = options.snapDistance;
        const targets = [min, max, ...Array.from({ length: 23 }, (_, i) => (i + 1) / 24),
            ...graph.edges.filter(e => e.axis === edge.axis && !equal(e.position, edge.position)).map(e => e.position)];
        const snap = targets.filter(value => value >= min && value <= max && Math.abs(value - position) < snapDistance)
            .sort((a, b) => Math.abs(a - position) - Math.abs(b - position))[0];
        if (snap !== undefined) position = snap;
    }
    position = clean(position);
    const next = structuredClone(original);
    for (const area of next.areas.filter(area => ids.has(area.id))) {
        if (edge.axis === 'x') {
            const end = right(area);
            if (equal(area.x, edge.position)) { area.x = position; area.width = clean(end - position); }
            else if (equal(end, edge.position)) area.width = clean(position - area.x);
        } else {
            const end = bottom(area);
            if (equal(area.y, edge.position)) { area.y = position; area.height = clean(end - position); }
            else if (equal(end, edge.position)) area.height = clean(position - area.y);
        }
    }
    return readLayout(next);
}
