import test from 'node:test';
import assert from 'node:assert/strict';
import { dockingTarget, splitFactor } from '../gestures.js';

const target = { x: 0.1, y: 0.2, width: 0.6, height: 0.6 };
const minimum = { x: 0.04, y: 0.04 };

test('docking follows the cursor into each edge instead of always taking half of the target', () => {
    for (const [point, side] of [[{ x: 0.16, y: 0.5 }, 'left'], [{ x: 0.64, y: 0.5 }, 'right'],
        [{ x: 0.4, y: 0.26 }, 'top'], [{ x: 0.4, y: 0.74 }, 'bottom']]) {
        const dock = dockingTarget(target, point, minimum);
        assert.equal(dock.side, side);
        assert.ok(Math.abs(dock.factor - 0.1) < 1e-8);
    }
    assert.equal(dockingTarget(target, { x: 0.4, y: 0.5 }, minimum).side, 'center');
});

test('narrow and short targets offer only splits that fit; tiny targets allow swapping', () => {
    assert.equal(dockingTarget({ x: 0, y: 0, width: 0.1, height: 0.8 }, { x: 0.001, y: 0.1 }, minimum).side, 'top');
    assert.equal(dockingTarget({ x: 0, y: 0, width: 0.8, height: 0.1 }, { x: 0.7, y: 0.001 }, minimum).side, 'right');
    assert.equal(dockingTarget({ x: 0, y: 0, width: 0.1, height: 0.1 }, { x: 0.001, y: 0.001 }, minimum).side, 'center');
});

test('docking Ctrl snaps to eighths and still respects the minimum size', () => {
    assert.equal(dockingTarget(target, { x: 0.28, y: 0.5 }, minimum, { ctrl: true }).factor, 0.25);
    assert.equal(dockingTarget(target, { x: 0.101, y: 0.5 }, minimum, { ctrl: true }).factor, minimum.x / target.width);
});

test('split snapping uses the nearest twelfth or neighboring boundary, with a gentle midpoint catch', () => {
    assert.equal(splitFactor(0.49, [], false), 0.5);
    assert.equal(splitFactor(0.3, [], false), 0.3);
    assert.equal(splitFactor(0.26, [], true), 0.25);
    assert.equal(splitFactor(0.3, [0.31, 0.7], true), 0.31);
});
