// @ts-check
import * as THREE from "three";
import { createSystemMarker, createHeightStem, createFootprint } from "./visualAssets.js";

/**
 * Reusable marker + vertical stem + footprint, with no knowledge of saved records.
 * @param {{showMarker?: boolean}} [options]
 */
export function createSpatialMarker({ showMarker = true } = {}) {
    const group = new THREE.Group();
    const marker = createSystemMarker();
    const stem = createHeightStem();
    const footprint = createFootprint();
    marker.visible = showMarker;
    group.add(marker, stem, footprint);

    /** @param {import('./worldStore.js').Position} position @param {number} [floorHeight] */
    function setPosition(position, floorHeight = 0) {
        group.position.set(position.x, floorHeight, position.z);
        const height = position.y - floorHeight;
        marker.position.set(0, height, 0);
        stem.geometry.setFromPoints([
            new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, height, 0)
        ]);
        stem.geometry.computeBoundingSphere();
    }

    /** Free the per-instance stem geometry; other resources belong to visualAssets. */
    function dispose() {
        group.removeFromParent();
        stem.geometry.dispose();
    }

    return { group, marker, setPosition, dispose };
}
