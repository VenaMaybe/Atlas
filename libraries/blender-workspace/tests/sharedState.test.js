import test from 'node:test';
import assert from 'node:assert/strict';
import { createSharedState } from '../sharedState.js';

test('content keys share selected values while other documents and stores remain independent', () => {
    const store = createSharedState();
    const otherProject = createSharedState();
    assert.equal(store.get('document/a/frame', 1), 1);
    assert.equal(store.get('document/a/frame', 99), 1);
    store.set('document/a/frame', 42);
    assert.equal(store.get('document/a/frame', 1), 42);
    assert.equal(store.get('document/b/frame', 1), 1);
    assert.equal(otherProject.get('document/a/frame', 1), 1);
});

test('notifications do not echo unchanged values and disposal removes subscribers', () => {
    const store = createSharedState();
    const seen = [];
    const unsubscribe = store.subscribe(key => { seen.push(key); store.set(key, store.get(key, null)); });
    store.set('object/a', { x: 3 });
    store.set('object/a', { x: 3 });
    assert.deepEqual(seen, ['object/a']);
    unsubscribe();
    store.set('object/a', { x: 4 });
    assert.equal(seen.length, 1);
});

test('callers cannot mutate shared values through initial state, reads or snapshots', () => {
    const initial = { settings: { color: 'blue' } };
    const store = createSharedState(initial);
    initial.settings.color = 'red';
    const value = store.get('settings', null);
    value.color = 'green';
    const snapshot = store.snapshot();
    snapshot.settings.color = 'orange';
    assert.deepEqual(store.get('settings', null), { color: 'blue' });
});
