// @ts-check
import { getViewCanvas } from "./viewSurface.js";
import { createSpatialMarker } from "./spatialMarker.js";
import * as THREE from "three";
import { createAtlasLabel, createObjectNameLabel, nameLabelAppearance, celestialMarkerRadius, createSelectionIndicator, footprintRadius, footprintSizePixels, getCelestialMarkerStyle, markerStyles } from "./visualAssets.js";
import { worldUnitsPerPixel } from "./screenSize.js";
import { markerDiameter } from "./renderSettings.js";
import { convertDistance } from "./units.js";
import { isGroundVisible } from './viewPlane.js';
import { projectToView } from './screenProjection.js';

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
            label.dispose(); label = createAtlasLabel(record.name,label.pixelRatio); visual.group.add(label.sprite);
        }
        current = structuredClone(record);
        setWorldPosition(position, floor);
    }
    /** Preview a world position without changing the underlying entity.
     * @param {import('./projectData.js').Position} position @param {number} [floor] */
    function setWorldPosition(position, floor = floorHeight) {
        floorHeight = floor;
        currentPosition.set(position.x, position.y, position.z);
        visual.setPosition(position, floorHeight);
    }

    update(entity, entity.position);
    /** @param {boolean} value */
    function setSelected(value) { selected = value; selectionIndicator.visible = value; }

    /** Position a camera-facing name without changing the body's saved location.
     * @param {import('./views.js').View} view @param {boolean} visible @param {{text:string,background:string}} [colors]
     */
    function showNameForView(view, visible, colors) {
        if (label || typeof document === "undefined") return;
        if (!visible) { if (nameLabel) nameLabel.sprite.visible = false; return; }
        const units = worldUnitsPerPixel(view.camera, getViewCanvas(view), currentPosition);
        if (units === null) { if (nameLabel) nameLabel.sprite.visible = false; return; }
        const pixelRatio = view.renderer.getPixelRatio();
        if (!nameLabel || nameLabel.pixelRatio !== pixelRatio) {
            nameLabel?.dispose(); nameLabel = createObjectNameLabel(current.name, pixelRatio);
            visual.group.add(nameLabel.sprite);
        }
        if(colors)nameLabel.setColors(colors);
        const point = projectToView(currentPosition, view);
        if (!point) { nameLabel.sprite.visible = false; return; }
        // Align the label's top-left corner to drawing-buffer pixels without moving the body.
        const left = Math.round((point.x + nameOffsetPixels) * pixelRatio) / pixelRatio;
        const top = Math.round((point.y - nameLabelAppearance.labelPixels / 2) * pixelRatio) / pixelRatio;
        const offset = new THREE.Vector3(left - point.x, point.y - top - nameLabelAppearance.labelPixels / 2, 0)
            .applyQuaternion(view.camera.getWorldQuaternion(new THREE.Quaternion())).multiplyScalar(units);
        nameLabel.sprite.position.copy(visual.marker.position).add(offset);
        nameLabel.sprite.scale.set(nameLabelAppearance.labelPixels * units * nameLabel.aspect,
            nameLabelAppearance.labelPixels * units, 1);
        nameLabel.sprite.material.opacity = selected ? 1 : 0.75;
        nameLabel.sprite.visible = true;
    }

    /** @param {import('./views.js').View} view @param {import('./renderSettings.js').RenderSettings} settings @param {string} rootUnit */
    function scaleForView(view, settings, rootUnit) {
        const units = worldUnitsPerPixel(view.camera, getViewCanvas(view), currentPosition);
        const pixelRatio = view.renderer.getPixelRatio?.() ?? 1;
        if (label && label.pixelRatio !== pixelRatio) {
            label.dispose(); label = createAtlasLabel(current.name,pixelRatio); visual.group.add(label.sprite);
        }
        if (label) {
            visual.marker.visible = false; visual.stem.visible = false;
            visual.footprint.visible = false; selectionIndicator.visible = false;
            label.sprite.visible = units !== null;
            if (units !== null) {
                label.sprite.position.set(0, currentPosition.y - floorHeight, 0);
                label.sprite.scale.set(label.heightPixels * units * label.aspect, label.heightPixels * units, 1);
                const point = projectToView(currentPosition,view);
                if (point) {
                    const width = label.heightPixels * label.aspect, height = label.heightPixels;
                    const left = Math.round((point.x-width/2)*pixelRatio)/pixelRatio;
                    const top = Math.round((point.y-height/2)*pixelRatio)/pixelRatio;
                    const offset = new THREE.Vector3(left+width/2-point.x,point.y-top-height/2,0)
                        .applyQuaternion(view.camera.getWorldQuaternion(new THREE.Quaternion())).multiplyScalar(units);
                    label.sprite.position.add(offset);
                }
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
            const style = getCelestialMarkerStyle(current.kind === "celestialGroup" ? "celestialGroup" : current.type);
            const radiusPixels = style.shape !== 'sphere' ? style.sizePixels / 2 :
                visual.marker.scale.x * celestialMarkerRadius / units;
            nameOffsetPixels = nameLabelAppearance.labelGapPixels + radiusPixels;
        }

        // Imprints remain selectable even when physical planets are smaller than one pixel.
        if (!label) visual.stem.visible = true;
        const floor = new THREE.Vector3(currentPosition.x, floorHeight, currentPosition.z);
        const floorUnits = worldUnitsPerPixel(view.camera, getViewCanvas(view), floor);
        const groundVisible = isGroundVisible(view.camera);
        visual.footprint.visible = groundVisible && floorUnits !== null && (!label || selected);
        selectionIndicator.visible = selected && groundVisible && floorUnits !== null;
        if (floorUnits === null) return;
        const footprintScale = footprintSizePixels * floorUnits / (2 * footprintRadius);
        visual.footprint.scale.setScalar(footprintScale);
        visual.footprint.rotation.set(-Math.PI / 2, 0, 0);
        visual.footprint.position.set(0, floorUnits * 0.5, 0);
        selectionIndicator.scale.setScalar(footprintScale);
        selectionIndicator.rotation.copy(visual.footprint.rotation);
        selectionIndicator.position.set(footprintRadius * footprintScale, floorUnits, footprintRadius * footprintScale);
    }

    return { ...visual, update, setWorldPosition, setSelected, showNameForView, scaleForView,
        getNameOffsetPixels: () => nameOffsetPixels,
        isSelected: () => selected,
        dispose() { label?.dispose(); nameLabel?.dispose(); visual.dispose(); },
        setFloor: (/** @type {number} */ floor) => update(current, currentPosition, floor) };
}
