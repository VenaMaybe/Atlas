// @ts-check
import { createSpatialMarker } from "./spatialMarker.js";

/**
 * Bind a reusable spatial marker to a saved star-system record.
 * @param {import("./worldStore.js").StarSystem} system
 * @param {number} [floorHeight]
 */
export function createSystemVisual(system, floorHeight = 0) {
    const visual = createSpatialMarker();
    visual.group.userData.systemId = system.id;
    let current = structuredClone(system);

    /**
     * Update from data, optionally changing the plane used for the height stem.
     * @param {import("./worldStore.js").StarSystem} record
     * @param {number} [floor]
     */
    function update(record, floor = floorHeight) {
        current = structuredClone(record);
        floorHeight = floor;
        visual.setPosition(record.position, floorHeight);
    }

    update(system);
    return { ...visual, update, setFloor: (/** @type {number} */ floor) => update(current, floor) };
}
