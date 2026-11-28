// @ts-check
import * as THREE from "three";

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

    const sphere = new THREE.Mesh(
        new THREE.SphereGeometry(0.15, 16, 12),
        new THREE.MeshBasicMaterial({ color: "#ffe36d" })
    );

    const stem = new THREE.Line(
        new THREE.BufferGeometry(),
        new THREE.LineBasicMaterial({
            color: "#ffe36d",
            transparent: true,
            opacity: 0.65
        })
    );

    const footprint = new THREE.Mesh(
        new THREE.RingGeometry(0.12, 0.19, 24),
        new THREE.MeshBasicMaterial({
            color: "#85cebb",
            side: THREE.DoubleSide
        })
    );

    footprint.rotation.x = -Math.PI / 2;
    footprint.position.y = 0.015;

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