// @ts-check
import { getViewCanvas } from "./viewSurface.js";
import * as THREE from "three";
import { createCelestialVisual } from "./celestialVisual.js";
import { createCoordinateResolver, getDescendantIds, getRenderEntries, isEntityPlaced } from "./celestialScene.js";
import { createRenderSettings } from "./renderSettings.js";
import { worldUnitsPerPixel } from "./screenSize.js";
import { footprintRadius, footprintPickRadius, footprintSizePixels, footprintPickSizePixels, nameLabelAppearance } from "./visualAssets.js";
import { projectToView } from "./screenProjection.js";
import { axesForPlane } from './viewPlane.js';
import { groupPickTargets } from './groupPicking.js';

/** Render the entire celestial scene. Focus is deliberately absent from visibility decisions.
 * @param {THREE.Scene} scene
 * @param {import('./worldStore.js').WorldStore} store
 * @param {import('./editingContext.js').EditingContext} context
 * @param {import('./selectionState.js').SelectionState} selection
 * @param {import('./renderSettings.js').RenderSettings} [settings]
 */
export function createCelestialLayer(scene, store, context, selection, settings = createRenderSettings()) {
    /** @type {Map<string, {visual: ReturnType<typeof createCelestialVisual>, entity: import('./projectData.js').CelestialEntity, entityId: string, selectionId: string, position: import('./projectData.js').Position, type: string, name: string}>} */
    const visuals = new Map();
    /** @type {WeakMap<import('./views.js').MapCamera, number>} */
    const cameraBounds = new WeakMap();
    let rootUnit = context.unit;
    let dirty = true;
    /** @type {((context:import('../libraries/atlas/styles.js').Context)=>{visible:boolean,text:string,background:string})|null} */
    let resolveNames=null;
    /** @type {Map<string, import('./projectData.js').Position> | null} */
    let movePreview = null;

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
                entry = { visual: createCelestialVisual(entity), entity, entityId: entity.id, selectionId, position, type: entity.type, name: entity.name };
                entry.visual.group.userData.selectionId = selectionId;
                visuals.set(key, entry);
                scene.add(entry.visual.group);
            }
            entry.position = position;
            entry.entity = entity;
            entry.name = entity.name;
            entry.visual.update(entity, position, context.getOrigin().y);
        }
        for (const [key, entry] of visuals) {
            if (!remaining.has(key)) { entry.visual.dispose(); visuals.delete(key); }
        }
        selection.setIds(selection.getIds().filter(id => store.getEntity(id)));
        updateSelection();
    }

    const unsubscribeStore = store.subscribe(change => { if(change.type!=='atlas-updated')dirty = true; });
    const unsubscribeSettings = settings.subscribe(() => { dirty = true; });
    const unsubscribeContext = context.subscribe(() => {
        for (const entry of visuals.values()) entry.visual.setFloor(context.getOrigin().y);
    });
    const unsubscribeSelection = selection.subscribe(updateSelection);
    refresh();

    /** Pick ground footprints in Top/3D, or body projections in Front/Right.
     * @param {import('./views.js').View} [view]
     */
    function getFootprints(view) {
        refresh();
        return getMoveTargets(view, false).flatMap(entry => {
            const axes = axesForPlane(view?.plane);
            const position = new THREE.Vector3(entry.position.x, entry.position.y, entry.position.z);
            position[axes.normal] = context.getOrigin()[axes.normal];
            const units = view ? worldUnitsPerPixel(view.camera, getViewCanvas(view), position) : null;
            if (view && units === null) return [];
            return [{ id: entry.id, x: position[axes.u], z: position[axes.v],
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
        if (camera instanceof THREE.OrthographicCamera && !camera.userData.freeOrbit) {
            const axis = axesForPlane(view.plane).normal;
            const sign = camera.userData.reverse ? -1 : 1;
            const highest = Math.max(sign * context.getOrigin()[axis], ...[...visuals.values()].map(entry => sign * entry.position[axis]));
            const bound = highest + 50 * context.unitScale;
            // Fit new scene bounds once; later frames must not undo camera navigation.
            if (cameraBounds.get(camera) !== bound) {
                camera.position[axis] = sign * Math.max(sign * camera.position[axis], bound);
                camera.lookAt(controls.target); cameraBounds.set(camera, bound);
            }
        }
        for (const entry of visuals.values()) entry.visual.scaleForView(view, settings, rootUnit);
        // Names use screen-space collision checks independently for each camera.
        // Selected names take priority; ordinary names yield to bodies and other names.
        const canvas = getViewCanvas(view);
        const entries = [...visuals.values()].map(entry => ({ entry, point: projectToView(movePreview?.get(entry.entityId) ?? entry.position, view) }));
        const occupied = entries.flatMap(({ point }) => point ?
            [{ x: point.x - 10, y: point.y - 10, width: 20, height: 20 }] : []);
        entries.sort((a, b) => Number(b.entry.visual.isSelected()) - Number(a.entry.visual.isSelected()));
        for (const { entry, point } of entries) {
            const nameStyle=resolveNames?.({entity:entry.entity,selected:entry.visual.isSelected(),zoom:camera.zoom});
            let visible = point !== null && nameStyle?.visible!==false;
            if (point && visible) {
                const width = Math.min(nameLabelAppearance.labelMaxWidthPixels, entry.name.length * 7 + 14);
                const box = { x: point.x + entry.visual.getNameOffsetPixels(),
                    y: point.y - nameLabelAppearance.labelPixels / 2, width, height: nameLabelAppearance.labelPixels };
                visible = box.x >= 0 && box.y >= 0 && box.x + width < canvas.clientWidth && box.y + box.height < canvas.clientHeight;
                if (visible && !entry.visual.isSelected()) visible = !occupied.some(other =>
                    box.x < other.x + other.width + 4 && box.x + box.width + 4 > other.x &&
                    box.y < other.y + other.height + 4 && box.y + box.height + 4 > other.y);
                if (visible) occupied.push(box);
            }
            entry.visual.showNameForView(view, visible, nameStyle);
        }
    }

    function dispose() {
        unsubscribeStore(); unsubscribeSettings(); unsubscribeContext(); unsubscribeSelection();
        for (const entry of visuals.values()) entry.visual.dispose();
        visuals.clear();
    }
    /** @param {import('./views.js').View} [view] @param {boolean} [movable] */
    function getMoveTargets(view, movable = true) {
        refresh();
        const entries = [...visuals.values()];
        return view ? groupPickTargets(store.getSnapshot(), entries, context.focusGroupId, view, movable) :
            entries.map(entry => ({ id: entry.selectionId, position: { ...entry.position } }));
    }
    return { getFootprints, refresh, prepareForView, dispose,
        /** @param {(context:import('../libraries/atlas/styles.js').Context)=>{visible:boolean,text:string,background:string}} resolver */
        setNameResolver(resolver) { resolveNames=resolver; },
        /** @param {Map<string, import('./projectData.js').Position> | null} positions */
        setMovePreview(positions) {
            movePreview = positions; refresh();
            for (const entry of visuals.values()) entry.visual.setWorldPosition(movePreview?.get(entry.entityId) ?? entry.position, context.getOrigin().y);
        },
        getMoveTargets
    };
}
/** @typedef {ReturnType<typeof createCelestialLayer>} CelestialLayer */
