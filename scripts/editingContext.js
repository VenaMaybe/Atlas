// @ts-check
import * as THREE from "three";

/**
 * An editing frame within one coordinate space. Moving the origin moves the grid,
 * not saved systems. One scene unit equals one unit of the coordinate space.
 * @param {import('./worldStore.js').CoordinateSpace} space
 */
export function createEditingContext(space) {
    const frame = new THREE.Group();
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    /** @type {Set<() => void>} */
    const listeners = new Set();
    let activeSpace = structuredClone(space);

    /** @param {import('./worldStore.js').Position} position */
    function setOrigin(position) {
        if (![position.x, position.y, position.z].every(Number.isFinite)) {
            throw new Error("Editing origin coordinates must be finite.");
        }
        frame.position.set(position.x, position.y, position.z);
        plane.constant = -position.y;
        for (const listener of listeners) listener();
    }

    /** Return an independent copy of the editing origin. */
    function getOrigin() { return frame.position.clone(); }

    /** @param {import('./worldStore.js').Position} position */
    function toWorld(position) {
        return new THREE.Vector3(position.x, position.y, position.z).add(frame.position);
    }

    /** @param {import('./worldStore.js').Position} position */
    function toLocal(position) {
        return new THREE.Vector3(position.x, position.y, position.z).sub(frame.position);
    }

    /** @param {() => void} listener */
    function subscribe(listener) {
        listeners.add(listener);
        return () => { listeners.delete(listener); };
    }

    /** Refresh coordinate metadata after loading a project. @param {import('./worldStore.js').CoordinateSpace} next */
    function setSpace(next) { activeSpace = structuredClone(next); }

    return {
        get spaceId() { return activeSpace.id; }, get unit() { return activeSpace.unit; }, frame,
        getOrigin, setOrigin, toWorld, toLocal, subscribe, setSpace,
        // Return a copy so raycasting callers cannot change the shared floor.
        getPlane: () => plane.clone()
    };
}

/** @typedef {ReturnType<typeof createEditingContext>} EditingContext */
