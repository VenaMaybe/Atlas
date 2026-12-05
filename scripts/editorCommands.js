// @ts-check
import { createCoordinateResolver, getDescendantIds, isEntityPlaced } from "./celestialScene.js";
import { placementBehavior } from "./entityPlacement.js";
import { convertDistance } from "./units.js";
import { GALACTIC_SPACE_ID } from "./projectData.js";
import { createEntityMovePlan } from './entityMovement.js';
import { resolveGalaxies, galaxyWorldBounds } from './galaxyField.js';
import {createFrameTool,createGroupNavigationTool} from '../libraries/interaction/tools/commandTools.js';
import {parseGalaxyTarget,resolveGalaxyTarget,galaxyTargetPosition,targetPoint} from './galaxyTargets.js';
import {removeParts} from '../libraries/galaxy/authoring.js';
import {componentBounds} from '../libraries/galaxy/field.js';

/** Shared world edits for tools, buttons and keyboard shortcuts. No DOM or mesh code.
 * @param {object} options
 * @param {import('./worldStore.js').WorldStore} options.store
 * @param {import('./selectionState.js').SelectionState} options.selection
 * @param {import('./history.js').History} options.history
 * @param {import('./editingContext.js').EditingContext} options.context
 * @param {ReturnType<import('./mapNavigation.js').createMapNavigation>} options.navigation
 * @param {(options?:{preserveSelection?:boolean}) => void} options.cancelTools
 * @param {() => boolean} options.isBusy
 * @param {() => void} [options.onPlacementChosen]
 */
export function createEditorCommands({ store, selection, history, context, navigation, cancelTools, isBusy, onPlacementChosen }) {
    /** @type {import('./projectData.js').PlacementType} */
    let placementType = "celestialGroup";

    /** @type {string | null} */
    let pendingPlacementId = null;
    /** @type {Set<() => void>} */
    const placementListeners = new Set();
    function cancelPendingPlacement() { if(pendingPlacementId===null)return;pendingPlacementId = null; for (const listener of placementListeners) listener(); }
    /** Choose an existing outline entry for the normal right-click placement tool.
     * @param {string} id @param {{frameParent?:boolean}} [options] */
    function beginPlacement(id, { frameParent = false } = {}) {
        requireIdle();
        onPlacementChosen?.();
        const entity = store.getEntity(id);
        if (!entity) throw new Error("Unknown object.");
        if (placementBehavior(entity) !== "manual") throw new Error("This entry inherits its location. Remove Main, City, or Surface as appropriate in YAML to place it separately.");
        if (entity.parentGroupId && !isEntityPlaced(store.getSnapshot(), entity.parentGroupId)) throw new Error("Place the parent first.");
        if (frameParent) {
            if (entity.parentGroupId) enterCelestialGroup(entity.parentGroupId);
            else home();
        }
        // Entering can create a space and normalize YAML's parent-relative coordinates.
        const current = store.getEntity(id);
        const space = current && store.getSpace(current.spaceId);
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
    /** @param {import('./projectData.js').PlacementType} type */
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
            const entity = placementType === "celestialGroup" || placementType === 'galaxy' ?
                store.addCelestialGroup(placementType === 'galaxy' ? 'Unnamed galaxy' : "Unnamed celestialGroup", position, context.spaceId, context.focusGroupId, placementType === 'galaxy' ? 'galaxy' : 'stellarSystem') :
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
    /** @param {import('../libraries/atlas/styles.js').Atlas} atlas @param {string} [mergeKey] */
    function editAtlas(atlas, mergeKey) {
        requireIdle();
        history.execute('edit atlas style',()=>store.updateAtlas(atlas),mergeKey,'atlas');
    }
    /** Typed scene documents share the same validated project/history transaction.
     * @param {import('./projectData.js').Project} project @param {string} [mergeKey] */
    function editDocumentProject(project,mergeKey){requireIdle();history.execute('edit galaxy definition',()=>store.restoreSnapshot(project),mergeKey);}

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
            const next=store.getSnapshot(),refs=ids.flatMap(id=>{const t=resolveGalaxyTarget(next,id);return t?[t]:[];});
            for(const ownerId of new Set(refs.map(t=>t.owner.id))){const owner=next.celestialGroups.find(g=>g.id===ownerId);if(owner?.galaxy)owner.galaxy=removeParts(owner.galaxy,refs.filter(t=>t.owner.id===ownerId).map(t=>t.part));}
            if(refs.length)store.restoreSnapshot(next);
            const entities=ids.filter(id=>!parseGalaxyTarget(id));count=refs.length+(entities.length?store.removeEntities(entities):0);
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
        cancelTools({preserveSelection:true});
        cancelPendingPlacement();
        history.undo();
    }
    function redo() {
        requireIdle();
        if (!history.getState().redo) return;
        cancelTools({preserveSelection:true});
        cancelPendingPlacement();
        history.redo();
    }
    /** @param {string} id */
    function focusEntity(id) {
        requireIdle();
        if(resolveGalaxyTarget(store.getSnapshot(),id)){navigation.focusAt(galaxyTargetPosition(store.getSnapshot(),id));return;}
        if (!isEntityPlaced(store.getSnapshot(), id)) throw new Error("Place this object and its parents before focusing it.");
        navigation.focusAt(createCoordinateResolver(store.getSnapshot()).positionOf(id));
    }
    /** Deliberate framing, separate from focus and Space/reset. */
    const frameTool=createFrameTool({requireIdle,frameBounds:navigation.frameBounds,getBounds(){
        const project = store.getSnapshot(), resolver = createCoordinateResolver(project);
        const ids = new Set(selection.getIds());
        const galaxies = resolveGalaxies(project).filter(g => ids.has(g.id));
        const min = [Infinity,Infinity,Infinity], max = [-Infinity,-Infinity,-Infinity];
        for(const id of ids){const t=resolveGalaxyTarget(project,id);if(!t)continue;const c=t.part.kind==='component'?t.recipe.field.components.find(c=>c.id===t.part.id):null;
            const box=c?componentBounds(c):{min:[0,0,0],max:[0,0,0]};for(const x of [box.min[0],box.max[0]])for(const y of [box.min[1],box.max[1]])for(const z of [box.min[2],box.max[2]]){const p=c?targetPoint(project,id,[x,y,z]):Object.values(galaxyTargetPosition(project,id));p.forEach((n,i)=>{min[i]=Math.min(min[i],n);max[i]=Math.max(max[i],n);});}}
        for (const galaxy of galaxies) {
            const bounds = galaxyWorldBounds(galaxy);
            bounds.min.forEach((n,i) => { min[i] = Math.min(min[i],n); max[i] = Math.max(max[i],bounds.max[i]); });
        }
        for (const id of ids) if (!parseGalaxyTarget(id)&&isEntityPlaced(project,id) && !galaxies.some(g => g.id === id)) {
            const p = resolver.positionOf(id);
            [p.x,p.y,p.z].forEach((n,i) => { min[i] = Math.min(min[i],n); max[i] = Math.max(max[i],n); });
        }
        if (!Number.isFinite(min[0])) throw Error('Select a placed object to frame.');
        return {min,max};
    }});
    const frameSelected=frameTool.execute;

    /** Entering changes editing units/scale, while all other scene objects remain present.
     * @param {string} id
     */
    function enterCelestialGroup(id) {
        requireIdle();
        const group = store.getEntity(id);
        if (!group || !isEntityPlaced(store.getSnapshot(), id)) throw new Error("Select a placed object to enter.");
        let space = store.getSnapshot().spaces.find(space => space.parentGroupId === id);
        if (!space) {
            const unit = group.kind === "celestialObject" ? "km" : group.type === "association" || group.type === "custom" || group.type === 'galaxy' ? context.rootUnit :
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
    const groupNavigation=createGroupNavigationTool({requireIdle,getSelection:selection.getIds,
        getCurrent:()=>context.focusGroupId,isPlaced:id=>isEntityPlaced(store.getSnapshot(),parseGalaxyTarget(id)?.galaxyId??id),
        exists:id=>!!store.getEntity(id)||!!resolveGalaxyTarget(store.getSnapshot(),id),getParent:id=>parseGalaxyTarget(id)?.galaxyId??store.getEntity(id)?.parentGroupId??null,
        isContainer(id){const entity=store.getEntity(id);return entity?.kind==='celestialGroup'||
            store.getEntities().some(child=>child.parentGroupId===id)||store.getSnapshot().spaces.some(space=>space.parentGroupId===id);},
        enter:enterCelestialGroup,home,
        invalidSelectionMessage:'Select one placed celestial group, container, or one of its objects to enter.'});
    const canEnterSelectedGroup=groupNavigation.canEnter,enterSelectedGroup=groupNavigation.enter;
    function home() {
        requireIdle();
        const root = store.getSpace(GALACTIC_SPACE_ID);
        if (root) navigation.enterSpace(root, { x: 0, y: 0, z: 0 });
    }
    const leaveCelestialGroup=groupNavigation.leave;
    function resetCameras() {
        requireIdle();
        navigation.reset();
    }
    return { beginPlacement, cancelPendingPlacement, subscribePlacement, getPendingPlacementId: () => pendingPlacementId, getPlacementType: () => placementType, placeEntity, setPlacementType, moveEntities, editEntity, editProject, editAtlas, editDocumentProject, groupSelected, ungroupSelected, deleteSelected,
        importCatalog, openProject, undo, redo, focusEntity, frameSelected, enterCelestialGroup, canEnterSelectedGroup, enterSelectedGroup, leaveCelestialGroup, home, resetCameras, requireIdle };
}
/** @typedef {ReturnType<typeof createEditorCommands>} EditorCommands */
