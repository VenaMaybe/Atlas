// @ts-check
import { createCoordinateResolver, getDescendantIds, isEntityPlaced } from "./celestialScene.js";
import { placementBehavior } from "./entityPlacement.js";
import { convertDistance } from "./units.js";
import { GALACTIC_SPACE_ID } from "./projectData.js";
import { createEntityMovePlan } from './entityMovement.js';

/** Shared world edits for tools, buttons and keyboard shortcuts. No DOM or mesh code.
 * @param {object} options
 * @param {import('./worldStore.js').WorldStore} options.store
 * @param {import('./selectionState.js').SelectionState} options.selection
 * @param {import('./history.js').History} options.history
 * @param {import('./editingContext.js').EditingContext} options.context
 * @param {ReturnType<import('./mapNavigation.js').createMapNavigation>} options.navigation
 * @param {() => void} options.cancelTools
 * @param {() => boolean} options.isBusy
 * @param {() => void} [options.onPlacementChosen]
 */
export function createEditorCommands({ store, selection, history, context, navigation, cancelTools, isBusy, onPlacementChosen }) {
    /** @type {'celestialGroup' | import('./projectData.js').ObjectType} */
    let placementType = "celestialGroup";

    /** @type {string | null} */
    let pendingPlacementId = null;
    /** @type {Set<() => void>} */
    const placementListeners = new Set();
    function cancelPendingPlacement() { pendingPlacementId = null; for (const listener of placementListeners) listener(); }
    /** Choose an existing outline entry for the normal right-click placement tool. @param {string} id */
    function beginPlacement(id) {
        requireIdle();
        onPlacementChosen?.();
        const entity = store.getEntity(id);
        if (!entity) throw new Error("Unknown object.");
        if (placementBehavior(entity) !== "manual") throw new Error("This entry inherits its location. Remove Main, City, or Surface as appropriate in YAML to place it separately.");
        if (entity.parentGroupId && !isEntityPlaced(store.getSnapshot(), entity.parentGroupId)) throw new Error("Place the parent first.");
        const space = store.getSpace(entity.spaceId);
        if (!space) throw new Error("Missing coordinate space.");
        const origin = space.parentGroupId ? createCoordinateResolver(store.getSnapshot()).positionOf(space.parentGroupId) : { x: 0, y: 0, z: 0 };
        navigation.enterSpace(space, origin, undefined, { preserveView: true });
        pendingPlacementId = id;
        selection.setIds([id]);
        for (const listener of placementListeners) listener();
    }
    /** @param {() => void} listener */
    function subscribePlacement(listener) { placementListeners.add(listener); return () => { placementListeners.delete(listener); }; }
    function requireIdle() {
        if (isBusy()) throw new Error("Finish or cancel the current drag first.");
    }
    /** @param {'celestialGroup' | import('./projectData.js').ObjectType} type */
    function setPlacementType(type) {
        onPlacementChosen?.();
        placementType = type;
        for (const listener of placementListeners) listener();
    }

    /** A scene hit is in root units; save it in the active coordinate space's units.
     * @param {import('./worldStore.js').Position} worldPosition
     */
    function placeEntity(worldPosition) {
        history.execute("place celestial entity", () => {
            const resolver = createCoordinateResolver(store.getSnapshot());
            const position = resolver.fromWorld(worldPosition, context.spaceId);
            if (pendingPlacementId) {
                const entity = store.getEntity(pendingPlacementId);
                if (!entity) throw new Error("This object no longer exists.");
                store.updateEntity(entity.id, { position: resolver.fromWorld(worldPosition, entity.spaceId), placed: true });
                selection.setIds([entity.id]);
                return;
            }
            const entity = placementType === "celestialGroup" ?
                store.addCelestialGroup("Unnamed celestialGroup", position, context.spaceId, context.focusGroupId) :
                store.addCelestialObject(`Unnamed ${placementType}`, placementType, position, context.spaceId, context.focusGroupId);
            selection.setIds([entity.id]);
        });
        cancelPendingPlacement();
    }

    /** @param {string} id @param {import('./worldStore.js').EntityChanges} changes @param {string} [mergeKey] */
    function editEntity(id, changes, mergeKey) {
        requireIdle();
        history.execute("edit celestial entity", () => { store.updateEntity(id, changes); }, mergeKey);
    }
    /** Translate a selection and its contents as one atomic world/YAML transaction.
     * @param {string[]} ids @param {import('./worldStore.js').Position} delta */
    function moveEntities(ids, delta) {
        requireIdle();
        if (delta.x === 0 && delta.y === 0 && delta.z === 0) return;
        const plan = createEntityMovePlan(store.getSnapshot(), ids);
        history.execute('move celestial entities', () => store.restoreSnapshot(plan.translate(delta)));
    }
    /** @param {{title: string, description: string}} details */
    function editProject(details) {
        requireIdle();
        history.execute("edit project details", () => store.updateProjectDetails(details));
    }

    function groupSelected() {
        requireIdle();
        history.execute("group celestial entities", () => {
            const group = store.groupEntities(selection.getIds());
            selection.setIds([group.id]);
        });
    }
    function ungroupSelected() {
        requireIdle();
        const ids = selection.getIds();
        if (!ids.length || ids.some(id => store.getEntity(id)?.kind !== "celestialGroup")) throw new Error("Select celestialGroups to ungroup.");
        history.execute("ungroup celestialGroups", () => {
            selection.setIds(store.ungroupCelestialGroups(ids));
        });
    }
    function deleteSelected() {
        requireIdle();
        const ids = selection.getIds();
        if (!ids.length) return 0;
        let count = 0;
        history.execute("delete celestial entities", () => {
            count = store.removeEntities(ids);
            selection.clear();
        });
        cancelTools();
        cancelPendingPlacement();
        return count;
    }

    /** @param {{project: import('./projectData.js').Project, ids: string[]}} preview */
    function importCatalog(preview) {
        requireIdle();
        history.execute("import catalog", () => {
            store.restoreSnapshot(preview.project);
            selection.setIds(preview.ids);
        });
    }
    /** @param {import('./projectData.js').Project} project */
    function openProject(project) {
        requireIdle();
        cancelTools();
        cancelPendingPlacement();
        store.replaceProject(project);
        home();
        history.clear();
    }
    function undo() {
        requireIdle();
        if (!history.getState().undo) return;
        cancelTools();
        cancelPendingPlacement();
        history.undo();
    }
    function redo() {
        requireIdle();
        if (!history.getState().redo) return;
        cancelTools();
        cancelPendingPlacement();
        history.redo();
    }
    /** @param {string} id */
    function focusEntity(id) {
        requireIdle();
        if (!isEntityPlaced(store.getSnapshot(), id)) throw new Error("Place this object and its parents before focusing it.");
        navigation.focusAt(createCoordinateResolver(store.getSnapshot()).positionOf(id));
    }

    /** Entering changes editing units/scale, while all other scene objects remain present.
     * @param {string} id
     */
    function enterCelestialGroup(id) {
        requireIdle();
        const group = store.getEntity(id);
        if (!group || !isEntityPlaced(store.getSnapshot(), id)) throw new Error("Select a placed object to enter.");
        let space = store.getSnapshot().spaces.find(space => space.parentGroupId === id);
        if (!space) {
            const unit = group.kind === "celestialObject" ? "km" : group.type === "association" || group.type === "custom" ? context.rootUnit :
                group.type === "planetarySystem" ? "km" : "au";
            history.execute("create group coordinate space", () => { space = store.addSpace(`${group.name} local space`, unit, id); });
        }
        if (space) {
            const project = store.getSnapshot();
            const resolver = createCoordinateResolver(project);
            const origin = resolver.positionOf(id);
            const descendants = getDescendantIds(project, id);
            let radius = 0;
            for (const entity of store.getEntities().filter(entity => descendants.has(entity.id) && isEntityPlaced(project, entity.id))) {
                const position = resolver.positionOf(entity.id);
                const bodyRadius = entity.kind === "celestialObject" && entity.properties.radiusKm !== null ?
                    convertDistance(entity.properties.radiusKm, "km", context.rootUnit) : 0;
                radius = Math.max(radius, Math.hypot(position.x - origin.x, position.y - origin.y, position.z - origin.z) + bodyRadius);
            }
            const localRadius = convertDistance(radius, context.rootUnit, space.unit);
            const gridSpacing = 10 ** Math.ceil(Math.log10(Math.max(1, localRadius / 8)));
            navigation.enterSpace(space, origin, gridSpacing);
        }
    }
    function home() {
        requireIdle();
        const root = store.getSpace(GALACTIC_SPACE_ID);
        if (root) navigation.enterSpace(root, { x: 0, y: 0, z: 0 });
    }
    function leaveCelestialGroup() {
        const group = context.focusGroupId ? store.getEntity(context.focusGroupId) : null;
        if (group?.parentGroupId) enterCelestialGroup(group.parentGroupId);
        else home();
    }
    function resetCameras() {
        requireIdle();
        navigation.reset();
    }
    return { beginPlacement, cancelPendingPlacement, subscribePlacement, getPendingPlacementId: () => pendingPlacementId, getPlacementType: () => placementType, placeEntity, setPlacementType, moveEntities, editEntity, editProject, groupSelected, ungroupSelected, deleteSelected,
        importCatalog, openProject, undo, redo, focusEntity, enterCelestialGroup, leaveCelestialGroup, home, resetCameras, requireIdle };
}
/** @typedef {ReturnType<typeof createEditorCommands>} EditorCommands */
