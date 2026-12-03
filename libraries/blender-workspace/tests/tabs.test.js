import test from 'node:test';
import assert from 'node:assert/strict';
import { singleArea, splitArea, readLayout, swapEditors, dockArea } from '../layout.js';
import { tabLayout, addTab, activateTab, closeTab, moveTab } from '../tabs.js';

function fixture() {
    let layout = tabLayout(singleArea('viewport'));
    const area = layout.areas[0].id;
    layout = addTab(layout, area, 'viewport', { viewport: { camera: 'second' } }, 'Another map');
    layout = addTab(layout, area, 'timeline', { timeline: { frame: 42 } });
    return { layout, area };
}
test('legacy layouts migrate, multiple instances retain local settings and round-trip JSON', () => {
    const { layout, area } = fixture();
    const saved = JSON.parse(JSON.stringify(layout));
    assert.deepEqual(readLayout(saved), layout);
    const tabs = layout.areas[0].tabs;
    const first = activateTab(layout, area, tabs[0].id);
    assert.equal(first.areas[0].editor, 'viewport');
    assert.deepEqual(first.areas[0].states, {});
    const second = activateTab(first, area, tabs[1].id);
    assert.deepEqual(second.areas[0].states.viewport, { camera: 'second' });
    assert.equal(layout.areas[0].editor, 'timeline');
});
test('reordering and closing choose a valid active tab without losing other instances', () => {
    const { layout, area } = fixture();
    const ids = layout.areas[0].tabs.map(tab => tab.id);
    const moved = moveTab(layout, area, ids[2], area, { beforeTab: ids[0] });
    assert.deepEqual(moved.areas[0].tabs.map(tab => tab.id), [ids[2], ids[0], ids[1]]);
    const closed = closeTab(moved, area, ids[2]);
    assert.equal(closed.areas[0].activeTab, ids[0]);
    assert.equal(closed.areas[0].tabs.length, 2);
    const single = tabLayout(singleArea());
    assert.throws(() => closeTab(single, single.areas[0].id, single.areas[0].activeTab), /Keep at least/);
});
test('moving a tab across areas preserves its state and closing the final source fills the hole', () => {
    const { layout, area } = fixture();
    let split = splitArea(layout, area, 'x', 0.5);
    const other = split.areas[1].id;
    const before = structuredClone(split), moving = split.areas[0].tabs[1];
    split = moveTab(split, area, moving.id, other);
    assert.equal(split.areas[0].tabs.length, 2);
    assert.deepEqual(split.areas[1].tabs[1].states, moving.states);
    assert.deepEqual(before.areas[0].tabs[1], moving);
    const last = split.areas[0].tabs[0].id;
    split = closeTab(split, area, split.areas[0].tabs[1].id);
    split = moveTab(split, area, last, other);
    assert.equal(split.areas.length, 1);
    assert.equal(split.areas[0].width, 1);
    assert.equal(split.areas[0].tabs.length, 3);
});
test('edge drops split one tab out and retain both groups on all four sides', () => {
    for (const side of ['left', 'right', 'top', 'bottom']) {
        const { layout, area } = fixture();
        const moving = layout.areas[0].tabs[1];
        const moved = moveTab(layout, area, moving.id, area, { side });
        assert.equal(moved.areas.length, 2, side);
        assert.deepEqual(moved.areas.map(a => a.tabs.length).sort(), [1, 2], side);
        assert.equal(moved.areas.flatMap(a => a.tabs).filter(tab => tab.title === 'Another map').length, 1);
        assert.deepEqual(readLayout(moved), moved);
    }
});
test('whole-area swapping and docking retain complete tab groups', () => {
    for (const side of ['left', 'right', 'top', 'bottom']) {
        const { layout, area } = fixture();
        let split = splitArea(layout, area, 'x', 0.5);
        const other = split.areas[1].id;
        split = addTab(split, other, 'text');
        const swapped = swapEditors(split, area, other);
        assert.equal(swapped.areas.find(a => a.id === area).tabs.length, 2);
        const docked = dockArea(split, area, other, side);
        assert.equal(docked.areas.find(a => a.id === area).tabs.length, 3, side);
        assert.equal(docked.areas.find(a => a.id === other).tabs.length, 2, side);
    }
});
test('invalid tabs and missing active identities are rejected before load', () => {
    const { layout } = fixture();
    for (const change of [a => a.tabs.push(a.tabs[0]), a => a.activeTab = 'missing', a => a.tabs = []]) {
        const invalid = structuredClone(layout); change(invalid.areas[0]);
        assert.throws(() => readLayout(invalid));
    }
});
