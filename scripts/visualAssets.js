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
/** Radius used when clicking a footprint, including a small selection tolerance. */
export const footprintPickRadius = 0.26;
/** Visible footprint radius used for overlap with a ground-selection rectangle. */
export const footprintRadius = 0.19;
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

// Selection shapes are defined here; interaction tools only position/scale instances.
const selectionDotGeometry = new THREE.CircleGeometry(0.045, 16);
const selectionDotMaterial = new THREE.MeshBasicMaterial({
    color: "#ff4545", side: THREE.DoubleSide, depthTest: false, depthWrite: false
});
const selectionFillGeometry = new THREE.PlaneGeometry(1, 1);
const selectionFillMaterial = new THREE.MeshBasicMaterial({
    color: "#d6d6d6", transparent: true, opacity: 0.16,
    side: THREE.DoubleSide, depthWrite: false
});
const selectionBorderGeometry = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(-0.5, 0, -0.5),
    new THREE.Vector3(0.5, 0, -0.5),
    new THREE.Vector3(0.5, 0, 0.5),
    new THREE.Vector3(-0.5, 0, 0.5)
]);
const selectionBorderMaterial = new THREE.LineBasicMaterial({
    color: "#d6d6d6", transparent: true, opacity: 0.85, depthWrite: false
});

/** Create the small red selection dot at the +X/+Z corner of a footprint. */
export function createSelectionIndicator() {
    const dot = new THREE.Mesh(selectionDotGeometry, selectionDotMaterial);
    dot.userData.role = "selection-indicator";
    dot.rotation.x = -Math.PI / 2;
    dot.position.set(footprintRadius, 0.025, footprintRadius);
    dot.renderOrder = 4;
    dot.visible = false;
    return dot;
}

/**
 * Create a unit ground rectangle centered at its origin. Scale X/Z to its bounds.
 * A small Y offset avoids flickering against the grid; footprints remain above it.
 * Resources are shared, so removing this group must not dispose them individually.
 */
export function createSelectionBox() {
    const group = new THREE.Group();
    group.userData.role = "selection-box";
    const fill = new THREE.Mesh(selectionFillGeometry, selectionFillMaterial);
    fill.rotation.x = -Math.PI / 2;
    fill.position.y = 0.005;
    fill.renderOrder = 1;
    const border = new THREE.LineLoop(selectionBorderGeometry, selectionBorderMaterial);
    border.position.y = 0.007;
    border.renderOrder = 2;
    group.add(fill, border);
    group.visible = false;
    return group;
}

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

/** Circular fade distances measured from the grid's own origin in scene units. */
export const gridFadeStart = 9;
export const gridFadeEnd = 10;

/** Create a one-unit grid, fading smoothly to a circle around the editing origin. */
export function createMapGrid() {
    const grid = new THREE.GridHelper(20, 20, "#eeeeee", "#939393");
    grid.material.transparent = true;
    grid.material.opacity = 0.35;
    grid.material.depthWrite = false;
    // Fade each fragment, rather than the line endpoints, so long lines fade smoothly too.
    grid.material.onBeforeCompile = shader => {
        shader.uniforms.gridFadeStart = { value: gridFadeStart };
        shader.uniforms.gridFadeEnd = { value: gridFadeEnd };
        shader.vertexShader = `varying vec2 vGridPosition;\n${shader.vertexShader}`
            .replace("#include <begin_vertex>",
                "#include <begin_vertex>\nvGridPosition = position.xz;");
        shader.fragmentShader = `varying vec2 vGridPosition;
            uniform float gridFadeStart;
            uniform float gridFadeEnd;\n${shader.fragmentShader}`
            .replace("#include <color_fragment>", `#include <color_fragment>
                diffuseColor.a *= 1.0 - smoothstep(gridFadeStart, gridFadeEnd, length(vGridPosition));`);
    };
    grid.material.customProgramCacheKey = () => "circular-grid-fade";
    return grid;
}

/** Create the translucent demonstration cube. */
export function createDemoCube() {
    return new THREE.Mesh(cubeGeometry, cubeMaterial);
}
