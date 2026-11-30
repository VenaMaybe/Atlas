import test from 'node:test';
import assert from 'node:assert/strict';
import { singleArea, splitArea, joinAreas, joinBounds, closeArea, dockArea, swapEditors, topology, resizeBoundary, readLayout, right, bottom } from '../layout.js';

function fixture() {
    let layout = singleArea('viewport');
    const main = layout.areas[0].id;
    layout.areas[0].states = { text: { text: 'Keep this exact text', cursor: 7 } };
    layout = splitArea(layout, main, 'x', 0.7);
    const side = layout.areas[1].id;
    layout.areas[1].editor = 'text';
    layout = splitArea(layout, side, 'y', 0.4);
    layout.areas[2].editor = 'properties';
    return { layout, main, side, lower: layout.areas[2].id };
}

// The screenshot arrangement: a large viewport and timeline on the left,
// a smaller viewport and Properties on the right.
function screenshotLayout() {
    return readLayout({ version: 1, maximized: null, areas: [
        { id: 'main', editor: 'viewport', states: { viewport: { camera: 'main' } }, x: 0, y: 0, width: 0.76, height: 0.8 },
        { id: 'side', editor: 'text', states: { text: { text: 'Moving editor' } }, x: 0.76, y: 0, width: 0.24, height: 0.4 },
        { id: 'properties', editor: 'properties', states: {}, x: 0.76, y: 0.4, width: 0.24, height: 0.6 },
        { id: 'timeline', editor: 'timeline', states: {}, x: 0, y: 0.8, width: 0.76, height: 0.2 }
    ] });
}

const rect = area => [area.x, area.y, area.width, area.height];

function invariants(layout) {
    assert.deepEqual(readLayout(layout), layout);
    const graph = topology(layout);
    for (const edge of graph.edges) assert.equal(edge.owners.length, edge.position === 0 || edge.position === 1 ? 1 : 2);
    for (const area of layout.areas) assert.equal(graph.corners.get(area.id).length, 4);
    assert.equal(new Set(graph.vertices.map(vertex => `${vertex.x},${vertex.y}`)).size, graph.vertices.length);
}

test('splits form shared edges at T-junctions, duplicate editor state, and leave the input untouched', () => {
    const original = singleArea('text'); original.areas[0].states.text = { text: 'abc', cursor: 2 };
    const copy = structuredClone(original);
    let layout = splitArea(original, original.areas[0].id, 'x', 0.6);
    layout = splitArea(layout, layout.areas[1].id, 'y', 0.5);
    invariants(layout);
    assert.equal(topology(layout).vertices.length, 8);
    assert.deepEqual(original, copy);
    layout.areas[1].states.text.text = 'edited';
    assert.equal(layout.areas[0].states.text.text, 'abc');
});

test('joining aligned areas removes the boundary and retains the chosen editor and saved state', () => {
    const { layout, side, lower } = fixture();
    const joined = joinAreas(layout, side, lower);
    invariants(joined);
    assert.equal(joined.areas.length, 2);
    assert.equal(joined.areas.find(area => area.id === side).editor, 'text');
    assert.deepEqual(joined.areas.find(area => area.id === side).states, layout.areas[1].states);
});

test('joining across unequal edge lengths fills the source strip without duplicating its editor', () => {
    const { layout, main, side } = fixture();
    const joined = joinAreas(layout, main, side);
    invariants(joined);
    assert.equal(joined.areas.length, 2);
    const keep = joined.areas.find(area => area.id === main);
    assert.deepEqual([keep.x, keep.y, keep.width, keep.height], [0, 0, 1, 0.4]);
    assert.equal(joined.areas.some(area => area.id === side), false);
    assert.deepEqual(rect(joined.areas.find(area => area.editor === 'properties')), [0, 0.4, 1, 0.6]);
    assert.equal(joined.areas.filter(area => area.editor === 'viewport').length, 1);
});

test('screenshot join expands Outliner across the top and retains just one viewport in every orientation', () => {
    for (let turns = 0; turns < 4; turns++) {
        const layout = screenshotLayout();
        layout.areas.find(area => area.id === 'side').editor = 'outliner';
        for (let turn = 0; turn < turns; turn++) for (const area of layout.areas) {
            Object.assign(area, { x: Number((1 - bottom(area)).toFixed(10)), y: area.x,
                width: area.height, height: area.width });
        }
        const before = structuredClone(layout);
        const joined = joinAreas(layout, 'main', 'properties');
        invariants(joined);
        assert.equal(joined.areas.length, 4);
        assert.equal(joined.areas.filter(area => area.editor === 'viewport').length, 1);
        assert.deepEqual(joined.areas.find(area => area.id === 'main').states, layout.areas.find(area => area.id === 'main').states);
        assert.deepEqual(joined.areas.find(area => area.id === 'side').states, layout.areas.find(area => area.id === 'side').states);
        assert.deepEqual(joined.areas.find(area => area.id === 'timeline'), layout.areas.find(area => area.id === 'timeline'));
        if (turns === 0) {
            assert.deepEqual(rect(joined.areas.find(area => area.id === 'side')), [0, 0, 1, 0.4]);
            assert.deepEqual(rect(joined.areas.find(area => area.id === 'main')), [0, 0.4, 1, 0.4]);
            assert.deepEqual(rect(joined.areas.find(area => area.editor === 'properties')), [0.76, 0.8, 0.24, 0.2]);
        }
        assert.deepEqual(layout, before);
    }
});

test('continuous boundary resizing moves shared T-junction vertices and clamps minimum widths', () => {
    const { layout, main, side, lower } = fixture();
    const edge = topology(layout).edges.find(edge => edge.axis === 'x' && edge.owners.length === 2);
    const resized = resizeBoundary(layout, edge.id, 0.99, { minimumWidth: 0.15 });
    invariants(resized);
    assert.equal(right(resized.areas.find(area => area.id === main)), 0.85);
    assert.equal(resized.areas.find(area => area.id === side).x, 0.85);
    assert.equal(resized.areas.find(area => area.id === lower).x, 0.85);
    const snap = resizeBoundary(layout, edge.id, 0.497, { snapDistance: 0.01 });
    assert.equal(right(snap.areas.find(area => area.id === main)), 0.5);
});

test('disconnected aligned boundaries resize independently unless extended', () => {
    // A full-width middle strip separates otherwise aligned vertical borders.
    let layout = singleArea(); const first = layout.areas[0].id;
    layout = splitArea(layout, first, 'y', 0.3);
    const lower = layout.areas[1].id;
    layout = splitArea(layout, lower, 'y', 0.5);
    const last = layout.areas[2].id;
    layout = splitArea(layout, first, 'x', 0.5);
    layout = splitArea(layout, last, 'x', 0.5);
    const edge = topology(layout).edges.find(edge => edge.axis === 'x' && edge.position === 0.5 && edge.start === 0);
    const independent = resizeBoundary(layout, edge.id, 0.65);
    assert.equal(right(independent.areas.find(area => area.id === last)), 0.5);
    const extended = resizeBoundary(layout, edge.id, 0.65, { extend: true });
    assert.equal(right(extended.areas.find(area => area.id === last)), 0.65);
    invariants(independent); invariants(extended);
});

test('closing fills the complete hole, docking relocates editor identity, and swapping preserves geometry', () => {
    const { layout, main, side } = fixture();
    for (const area of layout.areas) invariants(closeArea(layout, area.id));
    for (const direction of ['left', 'right', 'top', 'bottom']) {
        const docked = dockArea(layout, main, side, direction);
        invariants(docked);
        assert.equal(docked.areas.find(area => area.id === main).editor, 'viewport');
        assert.deepEqual(docked.areas.find(area => area.id === main).states, layout.areas[0].states);
    }
    const swapped = swapEditors(layout, main, side);
    assert.equal(swapped.areas[0].editor, 'text');
    assert.deepEqual(swapped.areas.map(({ x, y, width, height }) => [x, y, width, height]),
        layout.areas.map(({ x, y, width, height }) => [x, y, width, height]));
});

test('screenshot regression: dock within the original target, let aligned Properties fill the old hole, and create no extra strip', () => {
    const original = screenshotLayout(), before = structuredClone(original);
    const docked = dockArea(original, 'side', 'main', 'right');
    invariants(docked);
    assert.equal(docked.areas.length, 4);
    assert.deepEqual(rect(docked.areas.find(a => a.id === 'main')), [0, 0, 0.38, 0.8]);
    assert.deepEqual(rect(docked.areas.find(a => a.id === 'side')), [0.38, 0, 0.38, 0.8]);
    assert.deepEqual(rect(docked.areas.find(a => a.id === 'properties')), [0.76, 0, 0.24, 1]);
    assert.deepEqual(docked.areas.find(a => a.id === 'timeline'), original.areas.find(a => a.id === 'timeline'));
    assert.deepEqual(docked.areas.find(a => a.id === 'side').states, original.areas.find(a => a.id === 'side').states);
    assert.deepEqual(docked.areas.find(a => a.id === 'main').states, original.areas.find(a => a.id === 'main').states);
    assert.deepEqual(original, before);
});

test('closing prefers matching edge lengths over an earlier larger neighbor', () => {
    const closed = closeArea(screenshotLayout(), 'side');
    assert.equal(closed.areas.length, 3);
    assert.deepEqual(rect(closed.areas.find(a => a.id === 'main')), [0, 0, 0.76, 0.8]);
    assert.deepEqual(rect(closed.areas.find(a => a.id === 'properties')), [0.76, 0, 0.24, 1]);
    invariants(closed);
});

test('moving the wide lower text editor extends the upper editors without duplicating Properties', () => {
    const original = readLayout({ version: 1, maximized: null, areas: [
        { id: 'view', editor: 'viewport', states: {}, x: 0, y: 0, width: 0.38, height: 0.5 },
        { id: 'text', editor: 'text', states: { text: { text: 'Destination' } }, x: 0.38, y: 0, width: 0.38, height: 0.5 },
        { id: 'source', editor: 'text', states: { text: { text: 'Moving editor' } }, x: 0, y: 0.5, width: 0.76, height: 0.5 },
        { id: 'outliner', editor: 'outliner', states: {}, x: 0.76, y: 0, width: 0.24, height: 0.4 },
        { id: 'properties', editor: 'properties', states: { properties: { name: 'Keep me' } }, x: 0.76, y: 0.4, width: 0.24, height: 0.6 }
    ] });
    // Rotate the screenshot to exercise the same fill decision on every side.
    for (let turns = 0; turns < 4; turns++) {
        const layout = structuredClone(original);
        for (let turn = 0; turn < turns; turn++) for (const area of layout.areas) {
            Object.assign(area, { x: Number((1 - bottom(area)).toFixed(10)), y: area.x,
                width: area.height, height: area.width });
        }
        const before = structuredClone(layout);
        const closed = closeArea(layout, 'source');
        const docked = dockArea(layout, 'source', 'text', ['bottom', 'left', 'top', 'right'][turns], 0.04, 0.2);
        for (const result of [closed, docked]) {
            invariants(result);
            assert.equal(result.areas.length, layout.areas.length - (result === closed ? 1 : 0));
            for (const id of ['properties', 'outliner']) {
                assert.deepEqual(result.areas.find(area => area.id === id), layout.areas.find(area => area.id === id));
            }
            assert.equal(result.areas.filter(area => area.editor === 'properties').length, 1);
            assert.equal(result.areas.filter(area => area.editor === 'viewport').length, 1);
            for (const area of result.areas) assert.deepEqual(area.states, layout.areas.find(old => old.id === area.id).states);
        }
        if (turns === 0) {
            assert.deepEqual(rect(docked.areas.find(area => area.id === 'view')), [0, 0, 0.38, 1]);
            assert.deepEqual(rect(docked.areas.find(area => area.id === 'text')), [0.38, 0, 0.38, 0.4]);
            assert.deepEqual(rect(docked.areas.find(area => area.id === 'source')), [0.38, 0.4, 0.38, 0.6]);
        }
        assert.deepEqual(layout, before);
    }
});

test('docking preserves the original target bounds on all four sides and honors the requested fraction', () => {
    const original = screenshotLayout();
    for (const side of ['left', 'right', 'top', 'bottom']) for (const factor of [0.25, 0.5, 0.7]) {
        const docked = dockArea(original, 'side', 'main', side, 0.04, factor);
        const moved = docked.areas.find(a => a.id === 'side'), target = docked.areas.find(a => a.id === 'main');
        assert.equal(docked.areas.length, 4);
        assert.ok(moved.x >= 0 && moved.y >= 0 && right(moved) <= 0.76 && bottom(moved) <= 0.8);
        assert.ok(target.x >= 0 && target.y >= 0 && right(target) <= 0.76 && bottom(target) <= 0.8);
        assert.ok(Math.abs((side === 'left' || side === 'right' ? moved.width / 0.76 : moved.height / 0.8) - factor) < 1e-8);
        assert.deepEqual(target.states, original.areas[0].states);
        assert.equal(moved.editor, 'text');
        invariants(docked);
    }
});

test('docking adjacent full-edge areas and distant areas retains both editor identities', () => {
    for (const sourceId of ['main', 'side', 'properties', 'timeline']) {
        for (const targetId of ['main', 'side', 'properties', 'timeline'].filter(id => id !== sourceId)) {
            for (const side of ['left', 'right', 'top', 'bottom']) {
                const original = screenshotLayout();
                const docked = dockArea(original, sourceId, targetId, side);
                for (const id of [sourceId, targetId]) {
                    assert.equal(docked.areas.filter(a => a.id === id).length, 1);
                    assert.deepEqual(docked.areas.find(a => a.id === id).states, original.areas.find(a => a.id === id).states);
                }
                invariants(docked);
            }
        }
    }
});

test('malformed, overlapping and incomplete saved layouts are rejected atomically', () => {
    const layout = singleArea();
    const gap = structuredClone(layout); gap.areas[0].width = 0.9;
    assert.throws(() => readLayout(gap), /gaps/);
    const overlap = structuredClone(layout); overlap.areas.push({ ...overlap.areas[0], id: 'another' });
    assert.throws(() => readLayout(overlap), /overlap/);
    const bad = structuredClone(layout); bad.areas[0].x = NaN;
    assert.throws(() => readLayout(bad), /bounds/);
    assert.throws(() => splitArea(layout, layout.areas[0].id, 'x', 0.5, 0.6), /small/);
    assert.throws(() => closeArea(layout, layout.areas[0].id), /last/);
    invariants(layout);
});

for (const initialSeed of [42, 817, 2026, 9191]) test(`mixed splits, docks, joins, closes and resizes preserve the tiling (seed ${initialSeed})`, () => {
    let layout = fixture().layout;
    let seed = initialSeed;
    const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
    for (let i = 0; i < 250; i++) {
        const area = layout.areas[Math.floor(random() * layout.areas.length)];
        try {
            if (random() < 0.4 && layout.areas.length < 16) layout = splitArea(layout, area.id, random() < 0.5 ? 'x' : 'y', 0.25 + random() * 0.5, 0.03);
            else if (random() < 0.5 && layout.areas.length > 1) layout = closeArea(layout, area.id);
            else if (random() < 0.5 && layout.areas.length > 1) {
                const target = layout.areas.find(other => other.id !== area.id);
                layout = dockArea(layout, area.id, target.id, ['left', 'right', 'top', 'bottom'][Math.floor(random() * 4)], 0.03, 0.2 + random() * 0.6);
            } else if (random() < 0.5) {
                const edge = topology(layout).edges.find(edge => edge.owners.length === 2);
                if (edge) layout = resizeBoundary(layout, edge.id, random(), { minimumWidth: 0.03, minimumHeight: 0.03, extend: random() < 0.5 });
            } else {
                const neighbor = layout.areas.find(other => other.id !== area.id && joinBounds(area, other));
                if (neighbor) layout = joinAreas(layout, area.id, neighbor.id);
            }
        } catch (error) { assert.match(error.message, /small|last/); }
        invariants(layout);
        assert.ok(layout.areas.every(area => right(area) <= 1 && bottom(area) <= 1));
    }
});
