// @ts-check
import * as THREE from "three";
import { createPlanetMarker, createHeightStem, createFootprint } from "./visualAssets.js";

/** Purpose:
 *      A group (3js) to display planet, stem, and footprint.
*/

/**
 * Create a planet marker, its height stem, and its floor footprint.
 * @param {import("./worldStore.js").Planet} planet
 */
export function createPlanetVisual(planet) {
    const group = new THREE.Group();
    group.userData.planetId = planet.id;

    const sphere = createPlanetMarker();
    const stem = createHeightStem();
    const footprint = createFootprint();

    group.add(sphere, stem, footprint);

    /**
     * Update this visual from a planet record.
     * @param {import("./worldStore.js").Planet} record
     */
    function update(record) {
        const { x, y, z } = record.position;

        group.position.set(x, 0, z);
        sphere.position.set(0, y, 0);

        stem.geometry.setFromPoints([
            new THREE.Vector3(0, 0, 0),
            new THREE.Vector3(0, y, 0)
        ]);

        stem.geometry.computeBoundingSphere();
    }

    update(planet);

    return { group, update };
}
