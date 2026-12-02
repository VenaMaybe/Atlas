// @ts-check
import { getViewCanvas } from "./viewSurface.js";
import * as THREE from "three";
import { createCelestialMarker, createHeightStem, createFootprint, getCelestialMarkerStyle, celestialMarkerRadius } from "./visualAssets.js";
import { worldUnitsPerPixel } from "./screenSize.js";

/**
 * Reusable marker + vertical stem + footprint, with no knowledge of saved records.
 * @param {{showMarker?: boolean, markerType?: string}} [options]
 */
export function createSpatialMarker({ showMarker = true, markerType = "celestialGroup" } = {}) {
    const group = new THREE.Group();
    const marker = createCelestialMarker(markerType);
    const stem = createHeightStem();
    const footprint = createFootprint();
    const style = getCelestialMarkerStyle(markerType);
    const worldPosition = new THREE.Vector3();
    const parentRotation = new THREE.Quaternion();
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

    /** Apply the asset's default size/orientation separately for each view.
     * Physical body rendering can override the diameter; flat symbols keep their own preset.
     * @param {import('./views.js').View} view @param {number} [bodyDiameter]
     */
    function scaleMarkerForView(view, bodyDiameter) {
        marker.getWorldPosition(worldPosition);
        const units = worldUnitsPerPixel(view.camera, getViewCanvas(view), worldPosition);
        marker.visible = showMarker && units !== null;
        if (units === null) return;
        const diameter = style.shape === "sphere" && bodyDiameter !== undefined ? bodyDiameter : style.sizePixels * units;
        const nominalSize = style.shape === "sphere" ? 2 * celestialMarkerRadius : 1;
        marker.scale.setScalar(diameter / nominalSize);
        if (style.billboard) {
            view.camera.getWorldQuaternion(marker.quaternion);
            group.getWorldQuaternion(parentRotation).invert();
            marker.quaternion.premultiply(parentRotation);
        }
    }

    /** Free the per-instance stem geometry; other resources belong to visualAssets. */
    function dispose() {
        group.removeFromParent();
        stem.geometry.dispose();
    }

    return { group, marker, stem, footprint, setPosition, scaleMarkerForView, dispose };
}
