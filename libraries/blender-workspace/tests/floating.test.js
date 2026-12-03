import test from 'node:test';
import assert from 'node:assert/strict';
import { singleArea, splitArea, readLayout, allAreas } from '../layout.js';
import { addTab, moveTab, tabLayout } from '../tabs.js';
import { floatWindow, dockWindow, removeWindow, stackingOrder } from '../floating.js';
import { openEditor } from '../windows.js';

const rect = { x: .1, y: .1, width: .4, height: .5 };

test('floating a full tab group fills its tiled space and retains identities and state', () => {
    let layout = tabLayout(singleArea('text'));
    const id = layout.areas[0].id;
    layout = addTab(layout, id, 'timeline', { timeline: { frame: 42 } }, 'Animation');
    layout = splitArea(layout, id, 'x', .5);
    const before = structuredClone(layout), tabs = layout.areas[0].tabs;
    const next = floatWindow(layout, id, rect);
    assert.deepEqual(layout, before);
    assert.deepEqual(next.floating[0].tabs, tabs);
    assert.equal(next.floating[0].id, id);
    assert.equal(next.areas[0].width, 1);
    assert.deepEqual(readLayout(next), next);
});

for (const side of ['left', 'right', 'top', 'bottom']) {
    test(`floating group docks to ${side} without duplicating or losing tabs`, () => {
        let layout = tabLayout(singleArea('viewport'));
        const target = layout.areas[0].id;
        layout = openEditor(layout, { editor: 'text', placement: 'floating', state: { text: 'Keep me' } }).layout;
        const source = layout.floating[0].id;
        layout = addTab(layout, source, 'timeline', { timeline: { frame: 9 } });
        const tabs = structuredClone(layout.floating[0].tabs);
        const next = dockWindow(layout, source, target, side);
        assert.equal(next.floating.length, 0);
        assert.equal(next.areas.length, 2);
        const destination = next.areas.find(area => area.editor === 'timeline');
        assert.deepEqual(destination.tabs, tabs);
        assert.equal(next.areas.flatMap(area => area.tabs).length, 3);
        assert.deepEqual(readLayout(next), next);
    });
}

test('float-only and empty workspaces can dock, close and reopen', () => {
    let layout = tabLayout(singleArea('text'));
    const id = layout.areas[0].id;
    layout = floatWindow(layout, id, rect);
    assert.equal(layout.areas.length, 0);
    layout = dockWindow(layout, id);
    assert.equal(layout.areas[0].width, 1);
    layout = removeWindow(layout, id);
    assert.equal(allAreas(layout).length, 0);
    layout = openEditor(layout, { editor: 'timeline', placement: 'split' }).layout;
    assert.equal(layout.areas.length, 1);
});

test('tab docking merges groups and moving the last floating tab closes its window', () => {
    let layout = tabLayout(singleArea('viewport'));
    const target = layout.areas[0].id;
    layout = openEditor(layout, { editor: 'text', placement: 'floating' }).layout;
    const source = layout.floating[0];
    const merged = dockWindow(layout, source.id, target);
    assert.equal(merged.areas[0].tabs.length, 2);
    assert.equal(merged.floating.length, 0);
    const moved = moveTab(layout, source.id, source.activeTab, target);
    assert.equal(moved.areas[0].tabs.length, 2);
    assert.equal(moved.floating.length, 0);
});

test('opening routes state/content, explicit reuse and placement without changing input', () => {
    const layout = tabLayout(singleArea('viewport')), original = structuredClone(layout);
    const request = { editor: 'text', placement: 'floating', key: 'doc:a', state: { cursor: 7 }, content: { document: 'a' }, pinned: true };
    const first = openEditor(layout, request);
    assert.deepEqual(layout, original);
    assert.deepEqual(first.layout.floating[0].tabs[0].content, request.content);
    assert.deepEqual(first.layout.floating[0].states.text, request.state);
    const reused = openEditor(first.layout, { ...request, placement: 'split' });
    assert.equal(reused.reused, true);
    assert.deepEqual(reused.handle, first.handle);
    const second = openEditor(first.layout, { ...request, reuse: false });
    assert.equal(second.layout.floating.length, 2);
    const tab = openEditor(second.layout, { editor: 'timeline', targetAreaId: first.handle.areaId });
    assert.equal(tab.handle.areaId, first.handle.areaId);
    assert.equal(tab.layout.floating[0].tabs.length, 2);
});

test('pinned windows sort above all unpinned windows with stable order within each group', () => {
    let layout = singleArea();
    for (const pinned of [true, false, true, false]) layout = openEditor(layout, { editor: 'text', placement: 'floating', pinned }).layout;
    assert.deepEqual(stackingOrder(layout).map(area => area.id), [layout.floating[1].id, layout.floating[3].id, layout.floating[0].id, layout.floating[2].id]);
});

test('floating layouts reject malformed pins, duplicated identities and invalid bounds', () => {
    const layout = openEditor(singleArea(), { editor: 'text', placement: 'floating' }).layout;
    for (const mutate of [
        next => next.floating[0].pinned = 'yes',
        next => next.floating[0].id = next.areas[0].id,
        next => next.floating[0].width = -1,
        next => next.floating[0].x = 2,
    ]) {
        const next = structuredClone(layout); mutate(next);
        assert.throws(() => readLayout(next));
    }
});

test('opening a split in a float-only workspace creates its first tile', () => {
    const initial = singleArea('text');
    const layout = floatWindow(initial, initial.areas[0].id, rect);
    const next = openEditor(layout, { editor: 'timeline', placement: 'split' }).layout;
    assert.equal(next.areas.length, 1);
    assert.equal(next.floating.length, 1);
    assert.equal(next.areas[0].editor, 'timeline');
});
