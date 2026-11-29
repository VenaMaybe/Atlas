// @ts-check
import * as THREE from "three";
import { createCelestialVisual } from "./celestialVisual.js";
import { createCoordinateResolver, getDescendantIds, getRenderEntries, isEntityPlaced } from "./celestialScene.js";
import { createRenderSettings } from "./renderSettings.js";
import { worldUnitsPerPixel } from "./screenSize.js";
import { footprintRadius, footprintPickRadius, footprintSizePixels, footprintPickSizePixels } from "./visualAssets.js";

/** Render the entire celestial scene. Focus is deliberately absent from visibility decisions.
 * @param {THREE.Scene} scene
 * @param {import('./worldStore.js').WorldStore} store
 * @param {import('./editingContext.js').EditingContext} context
 * @param {import('./selectionState.js').SelectionState} selection
 * @param {import('./renderSettings.js').RenderSettings} [settings]
 */
export function createCelestialLayer(scene, store, context, selection, settings = createRenderSettings()) {
    /** @type {Map<string, {visual: ReturnType<typeof createCelestialVisual>, entityId: string, selectionId: string, position: import('./projectData.js').Position, type: string}>} */
    const visuals = new Map();
    let rootUnit = context.unit;
    let dirty = true;

    function updateSelection() {
        const selected = new Set(selection.getIds());
        const project = store.getSnapshot();
        for (const id of selection.getIds()) {
            if (store.getEntity(id)) {
                for (const member of getDescendantIds(project, id)) selected.add(member);
            }
        }
        for (const entry of visuals.values()) {
            entry.visual.setSelected(selected.has(entry.entityId) || selected.has(entry.selectionId));
        }
    }

    function refresh() {
        if (!dirty) return;
        dirty = false;
        const project = store.getSnapshot();
        const resolver = createCoordinateResolver(project);
        rootUnit = resolver.rootUnit;
        const entries = getRenderEntries(project, settings.get().groupMode);
        const remaining = new Set();
        for (const { entity, selectionId } of entries) {
            if (!isEntityPlaced(project, entity.id)) continue;
            const key = `${selectionId}:${entity.id}`;
            remaining.add(key);
            let entry = visuals.get(key);
            if (entry && entry.type !== entity.type) {
                entry.visual.dispose();
                visuals.delete(key);
                entry = undefined;
            }
            const position = resolver.positionOf(entity.id);
            if (!entry) {
                entry = { visual: createCelestialVisual(entity), entityId: entity.id, selectionId, position, type: entity.type };
                entry.visual.group.userData.selectionId = selectionId;
                visuals.set(key, entry);
                scene.add(entry.visual.group);
            }
            entry.position = position;
            entry.visual.update(entity, position, context.getOrigin().y);
        }
        for (const [key, entry] of visuals) {
            if (!remaining.has(key)) { entry.visual.dispose(); visuals.delete(key); }
        }
        selection.setIds(selection.getIds().filter(id => store.getEntity(id)));
        updateSelection();
    }

    const unsubscribeStore = store.subscribe(() => { dirty = true; });
    const unsubscribeSettings = settings.subscribe(() => { dirty = true; });
    const unsubscribeContext = context.subscribe(() => {
        for (const entry of visuals.values()) entry.visual.setFloor(context.getOrigin().y);
    });
    const unsubscribeSelection = selection.subscribe(updateSelection);
    refresh();

    /** Pick the footprint in the camera being used, not the last rendered camera.
     * @param {import('./views.js').View} [view]
     */
    function getFootprints(view) {
        refresh();
        return [...visuals.values()].flatMap(entry => {
            const position = new THREE.Vector3(entry.position.x, context.getOrigin().y, entry.position.z);
            const units = view ? worldUnitsPerPixel(view.camera, view.renderer.domElement, position) : null;
            if (view && units === null) return [];
            return [{ id: entry.selectionId, x: position.x, z: position.z,
                radius: units === null ? footprintRadius : footprintSizePixels / 2 * units,
                pickRadius: units === null ? footprintPickRadius : footprintPickSizePixels / 2 * units }];
        });
    }

    /** Apply sizes separately before each camera renders the shared scene.
     * @param {import('./views.js').View} view
     */
    function prepareForView(view) {
        refresh();
        const { camera, controls } = view;
        if (camera instanceof THREE.OrthographicCamera) {
            const highest = Math.max(context.getOrigin().y, ...[...visuals.values()].map(entry => entry.position.y));
            camera.position.y = Math.max(camera.position.y, highest + 50 * context.unitScale);
            camera.lookAt(controls.target);
        }
        for (const entry of visuals.values()) entry.visual.scaleForView(view, settings, rootUnit);
    }

    function dispose() {
        unsubscribeStore(); unsubscribeSettings(); unsubscribeContext(); unsubscribeSelection();
        for (const entry of visuals.values()) entry.visual.dispose();
        visuals.clear();
    }
    return { getFootprints, refresh, prepareForView, dispose };
}
/** @typedef {ReturnType<typeof createCelestialLayer>} CelestialLayer */
