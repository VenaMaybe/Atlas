// @ts-check
import { getViewCanvas } from "./viewSurface.js";
import * as THREE from "three";
import { createCelestialVisual } from "./celestialVisual.js";
import { createCoordinateResolver, getDescendantIds, getRenderEntries, isEntityPlaced } from "./celestialScene.js";
import { createRenderSettings } from "./renderSettings.js";
import { worldUnitsPerPixel } from "./screenSize.js";
import { footprintRadius, footprintPickRadius, footprintSizePixels, footprintPickSizePixels, nameLabelAppearance } from "./visualAssets.js";
import { projectToView } from "./screenProjection.js";
import { axesForPlane, isGroundVisible } from './viewPlane.js';
import {symbolMetrics,resolveSymbolSize} from '../libraries/atlas/symbols.js';
import {measureLabelText} from './atlasText.js';
import {defaultTypography,labelText} from '../libraries/atlas/typography.js';
import {atlasSymbolInputs} from './atlasSymbolInputs.js';
import { groupPickTargets } from './groupPicking.js';
import {defaultGuides} from '../libraries/atlas/guides.js';
import {defaultLabels,labelAllowed} from '../libraries/atlas/labels.js';
import {createAtlasLabelLayout} from './atlasLabelLayout.js';
import {resolveGalaxyTarget} from './galaxyTargets.js';
/** @typedef {()=>{guides:import('../libraries/atlas/guides.js').Guides,visibility:{stems:boolean,footprints:boolean}}} GuideResolver */

/** Render the entire celestial scene. Focus is deliberately absent from visibility decisions.
 * @param {THREE.Scene} scene
 * @param {import('./worldStore.js').WorldStore} store
 * @param {import('./editingContext.js').EditingContext} context
 * @param {import('./selectionState.js').SelectionState} selection
 * @param {import('./renderSettings.js').RenderSettings} [settings] @param {(duration?:number)=>void} [invalidate]
 */
export function createCelestialLayer(scene, store, context, selection, settings = createRenderSettings(),invalidate=()=>{}) {
    const labelLayout=createAtlasLabelLayout(invalidate);
    /** @type {Map<string, {visual: ReturnType<typeof createCelestialVisual>, entity: import('./projectData.js').CelestialEntity, entityId: string, selectionId: string, position: import('./projectData.js').Position, type: string, name: string}>} */
    const visuals = new Map();
    /** @type {WeakMap<import('./views.js').MapCamera, number>} */
    const cameraBounds = new WeakMap();
    let rootUnit = context.unit;
    let dirty = true;
    /** @type {((context:import('../libraries/atlas/styles.js').Context)=>{visible:boolean,text:string,background:string})|null} */
    let resolveNames=null;
    /** @type {((id:string)=>import('../libraries/atlas/labels.js').LabelPolicy)|null} */let resolveLabels=null;
    /** @type {GuideResolver|null} */let resolveGuides=null;
    /** @type {((type:string,id?:string)=>import('../libraries/atlas/symbols.js').SymbolStyle|null)|null} */let resolveSymbol=null;
    /** @type {((id:string)=>import('../libraries/atlas/typography.js').Typography)|null} */let resolveTypography=null;
    /** @type {((id:string)=>import('../libraries/atlas/typography.js').Designations|undefined)|null} */let metadata=null;
    let coordinateResolver=createCoordinateResolver(store.getSnapshot());
    /** @param {string} id */function observerPosition(id){const project=store.getSnapshot();return store.getEntity(id)&&isEntityPlaced(project,id)?coordinateResolver.positionOf(id):null;}
    /** @param {typeof visuals extends Map<string,infer E>?E:never} entry @param {import('./views.js').View} view @param {import('../libraries/atlas/symbols.js').SymbolStyle} symbol */
    function sizeInputs(entry,view,symbol){const inputs=atlasSymbolInputs(entry.entity,movePreview?.get(entry.entityId)??entry.position,rootUnit,view,symbol,metadata?.(entry.entityId),observerPosition);inputs.context={...inputs.context,selected:entry.visual.isSelected()};return inputs;}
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
        coordinateResolver=resolver;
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
        selection.setIds(selection.getIds().filter(id => store.getEntity(id)||resolveGalaxyTarget(project,id)));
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
        const selectedBodies=new Set([...visuals.values()].filter(entry=>entry.visual.isSelected()).map(entry=>entry.entityId));
        const guideSize=resolveGuides?.().guides.footprintSizePixels??footprintSizePixels;
        return getMoveTargets(view, false).flatMap(entry => {
            const axes = axesForPlane(view?.plane);
            const position = new THREE.Vector3(entry.position.x, entry.position.y, entry.position.z);
            position[axes.normal] = context.getOrigin()[axes.normal];
            const units = view ? worldUnitsPerPixel(view.camera, getViewCanvas(view), position) : null;
            if (view && units === null) return [];
            let radiusPixels=guideSize/2,pickPixels=Math.max(footprintPickSizePixels/2,radiusPixels);
            // Side views select the body projection; ground views retain their visible footprint handles.
            if(view&&units!==null&&!isGroundVisible(view.camera)){
                const entity=store.getEntity(entry.id),symbol=entity?resolveSymbol?.(entity.kind==='celestialGroup'?'celestialGroup':entity.type,entity.id):null;
                if(symbol&&entity){const inputs=atlasSymbolInputs(entity,entry.position,rootUnit,view,symbol,metadata?.(entity.id),observerPosition);inputs.context={...inputs.context,selected:selectedBodies.has(entity.id)};radiusPixels=symbolMetrics(symbol,units,inputs).radiusPixels;pickPixels=Math.max(pickPixels,radiusPixels);}
            }
            return [{ id: entry.id, x: position[axes.u], z: position[axes.v],
                radius: units === null ? footprintRadius : radiusPixels * units,
                pickRadius: units === null ? footprintPickRadius : pickPixels * units }];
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
        const guideStyle=resolveGuides?.();
        for (const entry of visuals.values()){
            const symbol=resolveSymbol?.(entry.entity.kind==='celestialGroup'?'celestialGroup':entry.type,entry.entityId)??null;
            entry.visual.scaleForView(view,settings,rootUnit,symbol,symbol?sizeInputs(entry,view,symbol):{},guideStyle?.guides??defaultGuides,guideStyle?.visibility);
            const typography=resolveTypography?.(entry.entityId)??defaultTypography('dark'),policy=resolveLabels?.(entry.entityId)??defaultLabels();
            entry.visual.setNamePresentation(policy.alternateText||labelText(entry.entity,metadata?.(entry.entityId),{...typography,content:typography.content.filter(c=>policy.contents.includes(c))}),typography);
        }
        // Names use screen-space collision checks independently for each camera.
        // Selected names take priority; ordinary names yield to bodies and other names.
        const canvas = getViewCanvas(view);
        const entries = [...visuals.values()].map(entry => ({ entry, point: projectToView(movePreview?.get(entry.entityId) ?? entry.position, view) }));
        const occupied = entries.flatMap(({ point,entry }) => {if(point&&entry.type==='label'){const b=entry.visual.getNameBounds(view);return [{x:point.x-b.width/2,y:point.y-b.height/2,...b}];}const radius=Math.max(1,entry.visual.getSymbolRadiusPixels());return point ?
            [{ x: point.x - radius, y: point.y - radius, width: 2*radius, height: 2*radius }] : [];});
        const labels=entries.map(({entry,point})=>{const policy=resolveLabels?.(entry.entityId)??defaultLabels(),selected=entry.visual.isSelected(),nameStyle=resolveNames?.({entity:entry.entity,selected,zoom:camera.zoom});return {entry,nameStyle,input:{id:entry.entityId,x:point?.x??0,y:point?.y??0,...entry.visual.getNameBounds(view),radius:entry.visual.getSymbolRadiusPixels(),policy,selected,allowed:!!point&&entry.type!=='label'&&labelAllowed(policy,entry.entity.kind==='celestialGroup'?'celestialGroup':entry.type,nameStyle?.visible!==false)}};});
        const layout=labelLayout.prepare(view,{width:canvas.clientWidth,height:canvas.clientHeight,labels:labels.map(l=>l.input),obstacles:occupied});
        for(const {entry,nameStyle,input}of labels){const p=layout.result.placements.get(input.id);entry.visual.showNameForView(view,!!p?.box,nameStyle,p?.box??undefined,layout.opacity(input.id));}
    }

    function dispose() {
        labelLayout.dispose();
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
        /** @param {import('./views.js').View} view */removeView(view){labelLayout.removeView(view);},
        /** @param {import('./views.js').View} view */getLabelLayout(view){return labelLayout.inspect(view);},
        /** @param {(id:string)=>import('../libraries/atlas/labels.js').LabelPolicy} resolver */setLabelResolver(resolver){resolveLabels=resolver;},
        /** @param {GuideResolver} resolver */setGuideResolver(resolver){resolveGuides=resolver;},
        /** @param {(context:import('../libraries/atlas/styles.js').Context)=>{visible:boolean,text:string,background:string}} resolver */
        setNameResolver(resolver) { resolveNames=resolver; },
        /** @param {(type:string,id?:string)=>import('../libraries/atlas/symbols.js').SymbolStyle|null} resolver */
        setSymbolResolver(resolver){resolveSymbol=resolver;},
        /** @param {(id:string)=>import('../libraries/atlas/typography.js').Typography} typography @param {(id:string)=>import('../libraries/atlas/typography.js').Designations|undefined} designations */
        setTextResolvers(typography,designations){resolveTypography=typography;metadata=designations;},
        /** Inspect current camera metrics without changing physical data. @param {import('./views.js').View} view */
        getPresentationMetrics(view){
            refresh();const footprints=getFootprints(view);
            return [...visuals.values()].map(entry=>{
                const position=movePreview?.get(entry.entityId)??entry.position,units=worldUnitsPerPixel(view.camera,getViewCanvas(view),new THREE.Vector3(position.x,position.y,position.z));
                const symbol=resolveSymbol?.(entry.entity.kind==='celestialGroup'?'celestialGroup':entry.type,entry.entityId),inputs=symbol?sizeInputs(entry,view,symbol):{};
                const typography=resolveTypography?.(entry.entityId)??defaultTypography('dark'),policy=resolveLabels?.(entry.entityId)??defaultLabels(),text=policy.alternateText||labelText(entry.entity,metadata?.(entry.entityId),{...typography,content:typography.content.filter(c=>policy.contents.includes(c))}),bounds=text?measureLabelText(text,typography):null;
                const footprint=footprints.find(f=>f.id===entry.selectionId||f.id===entry.entityId);
                return {entityId:entry.entityId,selectionId:entry.selectionId,point:projectToView(position,view),symbol:symbol&&units!==null?{...symbolMetrics(symbol,units,inputs),...resolveSymbolSize(symbol,units,inputs)}:null,name:{text,width:bounds?.width??0,height:bounds?.height??0},label:labelLayout.inspect(view)?.placements.find(p=>p.id===entry.entityId)??null,pickRadiusWorld:footprint?.pickRadius??null,pickRadiusPixels:footprint&&units!==null?footprint.pickRadius/units:null,pickHandlePixels:footprintPickSizePixels,dpr:view.renderer.getPixelRatio()};
            });
        },
        /** @param {Map<string, import('./projectData.js').Position> | null} positions */
        setMovePreview(positions) {
            movePreview = positions; refresh();
            for (const entry of visuals.values()) entry.visual.setWorldPosition(movePreview?.get(entry.entityId) ?? entry.position, context.getOrigin().y);
        },
        getMoveTargets
    };
}
/** @typedef {ReturnType<typeof createCelestialLayer>} CelestialLayer */
