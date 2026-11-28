// @ts-check
import * as THREE from "three";

/**
 * Reusable shapes and appearance settings for the map.
 * Factories return a NEW object so position, scale, and visibility stay independent.
 * Geometry and materials are shared unless they need per-object editing.
 * Clone a material before changing the appearance of just one instance.
 * Do not dispose shared resources when removing an individual object.
 */

export const sceneBackground = "#181a1b";
/** Cursor diameter on screen in CSS pixels, independent of system size and zoom. */
export const cursorSizePixels = 6;
/** System marker radius in scene units; markers grow on screen when zooming in. */
export const systemMarkerRadius = 0.15;

const cursorRadius = 0.15;
/** Unscaled cursor diameter used to calculate its screen-size compensation. */
export const cursorDiameter = cursorRadius * 2;

const cursorGeometry = new THREE.SphereGeometry(cursorRadius, 16, 12);
const systemGeometry = new THREE.SphereGeometry(systemMarkerRadius, 16, 12);
const cursorMaterial = new THREE.MeshBasicMaterial({ color: "#ffdd66" });
const systemMaterial = new THREE.MeshBasicMaterial({ color: "#ffe36d" });
const stemMaterial = new THREE.LineBasicMaterial({
    color: "#ffe36d",
    transparent: true,
    opacity: 0.65
});
const footprintGeometry = new THREE.RingGeometry(0.12, 0.19, 24);
const footprintMaterial = new THREE.MeshBasicMaterial({
    color: "#85cebb",
    side: THREE.DoubleSide
});
const cubeGeometry = new THREE.BoxGeometry(1, 1, 1);
const cubeMaterial = new THREE.MeshBasicMaterial({
    color: "#00ff00",
    transparent: true,
    opacity: 0.35
});

/** Create an independently movable cursor using the shared cursor geometry. */
export function createCursorMarker() {
    return new THREE.Mesh(cursorGeometry, cursorMaterial);
}

/** Create an independently movable star-system marker using shared resources. */
export function createSystemMarker() {
    return new THREE.Mesh(systemGeometry, systemMaterial);
}

/**
 * Create a height stem with its OWN geometry, since every stem has different endpoints.
 * The caller can update its geometry with setFromPoints and dispose that geometry on removal.
 */
export function createHeightStem() {
    return new THREE.Line(new THREE.BufferGeometry(), stemMaterial);
}

/** Create a ring lying flat just above the x/z floor. */
export function createFootprint() {
    const footprint = new THREE.Mesh(footprintGeometry, footprintMaterial);
    footprint.rotation.x = -Math.PI / 2;
    footprint.position.y = 0.015;
    return footprint;
}

/** Create the map's 20-unit grid with one-unit spacing and subdued lines. */
export function createMapGrid() {
    const grid = new THREE.GridHelper(20, 20, "#eeeeee", "#939393");
    grid.material.transparent = true;
    grid.material.opacity = 0.35;
    return grid;
}

/** Create the translucent demonstration cube. */
export function createDemoCube() {
    return new THREE.Mesh(cubeGeometry, cubeMaterial);
}
