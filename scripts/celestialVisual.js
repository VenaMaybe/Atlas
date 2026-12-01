// @ts-check
import { createSpatialMarker } from "./spatialMarker.js";
import * as THREE from "three";
import { createAtlasLabel, createObjectNameLabel, nameLabelAppearance, celestialMarkerRadius, createSelectionIndicator, footprintRadius, footprintSizePixels, getCelestialMarkerStyle, markerStyles } from "./visualAssets.js";
import { worldUnitsPerPixel } from "./screenSize.js";
import { markerDiameter } from "./renderSettings.js";
import { convertDistance } from "./units.js";

/**
 * Bind a reusable spatial marker to a saved star-system record.
 * @param {import('./projectData.js').CelestialEntity} entity
 * @param {number} [floorHeight]
 */
export function createCelestialVisual(entity, floorHeight = 0) {
    const visual = createSpatialMarker({ markerType: entity.kind === "celestialGroup" ? "celestialGroup" : entity.type });
    visual.group.userData.entityId = entity.id;
    const selectionIndicator = createSelectionIndicator();
    visual.group.add(selectionIndicator);
    let current = structuredClone(entity);
    let currentPosition = new THREE.Vector3();
    let selected = false;
    let nameOffsetPixels = nameLabelAppearance.labelGapPixels + 8;
    /** @type {ReturnType<typeof createObjectNameLabel> | null} */
    let nameLabel = null;
    let label = entity.type === "label" ? createAtlasLabel(entity.name) : null;
    if (label) visual.group.add(label.sprite);

    /**
     * Update from data, optionally changing the plane used for the height stem.
     * @param {import('./projectData.js').CelestialEntity} record
     * @param {import('./projectData.js').Position} position
     * @param {number} [floor]
     */
    function update(record, position, floor = floorHeight) {
        if (current.name !== record.name) { nameLabel?.dispose(); nameLabel = null; }
        if (label && current.name !== record.name) {
            label.dispose(); label = createAtlasLabel(record.name); visual.group.add(label.sprite);
        }
        current = structuredClone(record);
        floorHeight = floor;
        currentPosition.set(position.x, position.y, position.z);
        visual.setPosition(position, floorHeight);
    }

    update(entity, entity.position);
    /** @param {boolean} value */
    function setSelected(value) { selected = value; selectionIndicator.visible = value; }

    /** Position a camera-facing name without changing the body's saved location.
     * @param {import('./views.js').View} view @param {boolean} visible
     */
    function showNameForView(view, visible) {
        if (label || typeof document === "undefined") return;
        if (!visible) { if (nameLabel) nameLabel.sprite.visible = false; return; }
        const units = worldUnitsPerPixel(view.camera, view.renderer.domElement, currentPosition);
        if (units === null) { if (nameLabel) nameLabel.sprite.visible = false; return; }
        if (!nameLabel) { nameLabel = createObjectNameLabel(current.name); visual.group.add(nameLabel.sprite); }
        const offset = new THREE.Vector3(nameOffsetPixels, 0, 0)
            .applyQuaternion(view.camera.getWorldQuaternion(new THREE.Quaternion())).multiplyScalar(units);
        nameLabel.sprite.position.copy(visual.marker.position).add(offset);
        nameLabel.sprite.scale.set(nameLabelAppearance.labelPixels * units * nameLabel.aspect,
            nameLabelAppearance.labelPixels * units, 1);
        nameLabel.sprite.material.opacity = selected ? 1 : 0.75;
        nameLabel.sprite.visible = true;
    }

    /** @param {import('./views.js').View} view @param {import('./renderSettings.js').RenderSettings} settings @param {string} rootUnit @param {number} [floorDepth] */
    function scaleForView(view, settings, rootUnit, floorDepth = 0) {
        const side = view.plane === 'xy';
        const units = worldUnitsPerPixel(view.camera, view.renderer.domElement, currentPosition);
        if (label) {
            visual.marker.visible = false; visual.stem.visible = false;
            visual.footprint.visible = false; selectionIndicator.visible = false;
            label.sprite.visible = units !== null;
            if (units !== null) {
                label.sprite.position.set(0, currentPosition.y - floorHeight, 0);
                label.sprite.scale.set(label.heightPixels * units * label.aspect, label.heightPixels * units, 1);
            }
        } else if (units !== null && current.kind === "celestialObject") {
            const radius = current.kind === "celestialObject" ? current.properties.radiusKm : null;
            const diameter = radius === null ? null : convertDistance(2 * radius, "km", rootUnit);
            const preferences = settings.get();
            const style = getCelestialMarkerStyle(current.type);
            preferences.markerPixels *= style.sizePixels / markerStyles.body.sizePixels;
            visual.scaleMarkerForView(view, markerDiameter(diameter, units, preferences));
        } else visual.scaleMarkerForView(view);
        if (units !== null && !label) {
            const radiusPixels = current.kind === "celestialGroup" ? markerStyles.celestialGroup.sizePixels / 2 :
                visual.marker.scale.x * celestialMarkerRadius / units;
            nameOffsetPixels = nameLabelAppearance.labelGapPixels + radiusPixels;
        }

        // Imprints remain selectable even when physical planets are smaller than one pixel.
        if (!label) visual.stem.visible = !side;
        const floor = side ? new THREE.Vector3(currentPosition.x, currentPosition.y, floorDepth) :
            new THREE.Vector3(currentPosition.x, floorHeight, currentPosition.z);
        const floorUnits = worldUnitsPerPixel(view.camera, view.renderer.domElement, floor);
        visual.footprint.visible = floorUnits !== null && (!label || selected);
        selectionIndicator.visible = selected && floorUnits !== null;
        if (floorUnits === null) return;
        const footprintScale = footprintSizePixels * floorUnits / (2 * footprintRadius);
        visual.footprint.scale.setScalar(footprintScale);
        visual.footprint.rotation.x = side ? 0 : -Math.PI / 2;
        visual.footprint.position.set(0, side ? currentPosition.y - floorHeight : floorUnits * 0.5,
            side ? floorDepth - currentPosition.z + floorUnits * 0.5 : 0);
        selectionIndicator.scale.setScalar(footprintScale);
        selectionIndicator.rotation.x = side ? 0 : -Math.PI / 2;
        selectionIndicator.position.set(footprintRadius * footprintScale,
            side ? currentPosition.y - floorHeight + footprintRadius * footprintScale : floorUnits,
            side ? floorDepth - currentPosition.z + floorUnits : footprintRadius * footprintScale);
    }

    return { ...visual, update, setSelected, showNameForView, scaleForView,
        getNameOffsetPixels: () => nameOffsetPixels,
        isSelected: () => selected,
        dispose() { label?.dispose(); nameLabel?.dispose(); visual.dispose(); },
        setFloor: (/** @type {number} */ floor) => update(current, currentPosition, floor) };
}
