// @ts-check
import {createDensityPlacementPreview} from './densityPlacement.js';
import {unitsPerPixel} from '../libraries/interaction/spatial.js';
import {convertDistance} from './units.js';
import * as THREE from 'three';
import { getUnplacedItems } from './unplacedItems.js';
import { createWorldStore, GALACTIC_SPACE_ID } from './worldStore.js';
import { createEditingContext } from './editingContext.js';
import { createCelestialLayer } from './celestialLayer.js';
import { createRenderSettings } from './renderSettings.js';
import { createSelectionState } from './selectionState.js';
import { createHistory } from './history.js';
import { createMapNavigation } from './mapNavigation.js';
import { createEditorCommands } from './editorCommands.js';
import { createCursorController } from './cursor.js';
import { createPositionPlacementTool } from './positionPlacement.js';
import { createSelectionTool } from './selectionTool.js';
import { createGridController } from './gridController.js';
import { createMapGrid, createDemoCube, sceneBackground, originSizePixels, gridAppearance } from './visualAssets.js';
import { scaleMeshToPixels } from './screenSize.js';
import { updateCameraClipping } from './cameraClipping.js';
import { createCameraVisibility } from './cameraVisibility.js';
import { createAtlasPresentation } from './atlasPresentation.js';
import {subscribeFonts} from './atlasText.js';
import { setMapVisualPalette } from './visualAssets.js';
import { createMapRendering } from './mapRendering.js';
import { getViewCanvas } from './viewSurface.js';
import {resizeMapViews} from './views.js';
import { createMapToolState } from './mapToolState.js';
import { createMoveTool } from './moveTool.js';
import { createGalaxyLayer } from './galaxyLayer.js';
import {createGalaxyAuthoring} from './galaxyAuthoring.js';
import {createGalaxyHandles} from './galaxyHandles.js';

/** One world and editing session, independent of how many map windows are open.
 * @param {(message: string) => void} report
 * @param {(message:string)=>void} [reportError]
 */
export function createMapScene(report,reportError=report) {
    const rendering = createMapRendering();
    const scene = new THREE.Scene();
    const background = new THREE.Color(sceneBackground);
    scene.background = background;
    const store = createWorldStore();
    const space = store.getSpace(GALACTIC_SPACE_ID);
    if (!space) throw new Error('Missing galactic coordinate space.');
    const context = createEditingContext(space);
    const selection = createSelectionState();
    const history = createHistory(store, selection);
    const renderSettings = createRenderSettings();
    const celestialScene = createCelestialLayer(scene, store, context, selection, renderSettings,duration=>rendering.invalidate(duration));
    const galaxyScene = createGalaxyLayer(rendering,store);
    const grid = createMapGrid(); context.frame.add(grid); scene.add(context.frame);
    const gridController = createGridController(grid, context);
    const cube = createDemoCube();cube.userData.role='reference-cube'; scene.add(cube);
    /** Only visible editors participate in tools, navigation and rendering. */
    /** @type {import('./views.js').View[]} */
    const views = [];
    const repaint = () => rendering.invalidate(gridAppearance.unitTransitionMs + 34);
    const atlasPresentation=createAtlasPresentation(store,palette=>{setMapVisualPalette(palette);background.set(palette.background);repaint();},material=>galaxyScene.setMaterial(material),visibility=>gridController.setVisible(visibility.grid));
    celestialScene.setNameResolver(context=>atlasPresentation.resolveNames(context));
    celestialScene.setGuideResolver(()=>atlasPresentation.resolve());
    celestialScene.setLabelResolver(id=>atlasPresentation.resolveLabels(id));
    celestialScene.setSymbolResolver((type,id)=>atlasPresentation.resolveSymbol(type,id));
    celestialScene.setTextResolvers(id=>atlasPresentation.resolveTypography(id),id=>atlasPresentation.metadata(id));
    const unsubscribeFonts=subscribeFonts(repaint);
    const events = new AbortController();
    for (const type of ['pointerdown', 'pointerup', 'pointercancel', 'keydown', 'keyup', 'blur']) {
        window.addEventListener(type, () => rendering.invalidate(), { capture: true, signal: events.signal });
    }
    const navigation = createMapNavigation(views, context);
    const cursor = createCursorController(scene, views, context);
    const toolState = createMapToolState(() => { galaxyAuthoring.cancel();galaxyAuthoring.cancelPlacement();move.cancel(); placement.cancel(); commands.cancelPendingPlacement(); });
    const commands = createEditorCommands({
        store, selection, history, context, navigation,
        cancelTools({preserveSelection=false}={}) { galaxyAuthoring.cancel();galaxyAuthoring.cancelPlacement();move.cancel(); placement.cancel();if(preserveSelection)selectionTool.cancel();else selectionTool.clear(); },
        isBusy: () => galaxyAuthoring.active||move.isActive() || placement.isActive() || selectionTool.isActive(),
        onPlacementChosen: () => {galaxyAuthoring.cancelPlacement();toolState.set('interact');}
    });
    const galaxyAuthoring=createGalaxyAuthoring({store,selection,history,commands,galaxyScene,defaultDiameterLy:()=>{const view=views.find(v=>v.element.clientWidth&&v.element.clientHeight),units=view?unitsPerPixel(view.camera,getViewCanvas(view).clientHeight,view.controls.target):null;return units?convertDistance(units*160,context.rootUnit,'ly'):undefined;},previewPositions:positions=>{celestialScene.setMovePreview(positions);galaxyScene.setMovePreview(positions);},fieldUnitLy:()=>convertDistance(context.gridScale*10,context.rootUnit,'ly'),invalidate:()=>rendering.invalidate()});
    const galaxyHandles=createGalaxyHandles(galaxyAuthoring,selection,context,reportError);
    const moveTargets = { ...celestialScene,
        /** @param {Map<string,import('./projectData.js').Position>|null} positions */
        setMovePreview(positions) { celestialScene.setMovePreview(positions);galaxyScene.setMovePreview(positions);galaxyAuthoring.setMovePreview(positions); }
    };
    const move = createMoveTool({ views, store, context, selection, targets: moveTargets, cursor, commands,
        isEnabled: () => toolState.get() === 'move',
        isBlocked: () => placement.isActive() || selectionTool.isActive(),
        onStart: () => selectionTool.hideBox(), report:reportError });
    const densityPreview=createDensityPlacementPreview(scene);
    const placement = createPositionPlacementTool({ scene, views, cursor, context,
        isEnabled: () => toolState.get() === 'interact',
        sizing:()=>!!galaxyAuthoring.pending(),
        onSizePreview(position,view,diameter){const kind=galaxyAuthoring.pending()?.kind;if(kind)densityPreview.show(kind,position,diameter);},
        onPreviewEnd:()=>densityPreview.hide(),
        onConfirm(position,details) {
            try { if(!galaxyAuthoring.place(position,details?.diameter?convertDistance(details.diameter,context.rootUnit,'ly'):undefined,context.focusGroupId&&store.getEntity(context.focusGroupId)?.kind==='celestialGroup'?context.focusGroupId:''))commands.placeEntity(position); }
            catch (error) { reportError(error instanceof Error ? error.message : String(error)); }
        }
    });
    const selectionTool = createSelectionTool({ scene, views, context, targets: celestialScene, selection,
        onFocus: commands.focusEntity, isBlocked: () => move.isActive() || placement.isActive() });
    window.addEventListener('keydown', event => {
        if (event.key !== 'Escape' || (!commands.getPendingPlacementId()&&!galaxyAuthoring.pending())) return;
        if (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable]')) return;
        placement.cancel(); commands.cancelPendingPlacement();galaxyAuthoring.cancelPlacement();
    }, { capture: true, signal: events.signal });
    const repaintSubscriptions = [store.subscribe(repaint), context.subscribe(()=>{galaxyHandles.cancel();repaint();}), selection.subscribe(repaint),
        renderSettings.subscribe(repaint), toolState.subscribe(repaint)];
    const unsubscribeSpace = store.subscribe(change => {
        if (change.type !== 'project-replaced' && change.type !== 'project-updated') return;
        const next = store.getSpace(GALACTIC_SPACE_ID);
        if (!next) return;
        context.setRootUnit(next.unit);
        const current = store.getSpace(context.spaceId);
        if (current) context.setSpace(current);
        else navigation.enterSpace(next, { x: 0, y: 0, z: 0 });
    });

    /** Bind tools in order: the shared cursor observes input before placement/selection.
     * @param {import('./views.js').View} view
     */
    function addView(view) {
        if (views.includes(view)) return;
        views.push(view);
        view.controls.addEventListener('change', repaint); repaint();
        galaxyHandles.addView(view);cursor.addView(view); move.addView(view); placement.addView(view); selectionTool.addView(view);
    }
    /** @param {import('./views.js').View} view */
    function removeView(view) {
        view.controls.removeEventListener('change', repaint); repaint();
        move.removeView(view); placement.removeView(view); selectionTool.removeView(view); cursor.removeView(view);
        gridController.removeView(view);
        galaxyScene.removeView(view);
        celestialScene.removeView(view);
        galaxyHandles.removeView(view);
        const index = views.indexOf(view);
        if (index !== -1) views.splice(index, 1);
    }
    /** Place a palette item on this view's interaction plane using shared commands/history.
     * @param {import('./views.js').View} view
     * @param {{clientX: number, clientY: number}} event
     * @param {import('./projectData.js').PlacementType} type
     */
    function placePaletteItemAt(view, event, type) {
        try {
            commands.requireIdle();
            const position = cursor.readPosition(view, event);
            if (!position) throw new Error('Drop on a map where the editing plane is visible.');
            commands.cancelPendingPlacement();
            commands.setPlacementType(type);
            commands.placeEntity(position);
            report('Object placed.');
        } catch (error) { reportError(error instanceof Error ? error.message : String(error)); }
    }
    /** @param {import('./views.js').View} view @param {{clientX:number,clientY:number}} event @param {string} id */
    function placeExistingItemAt(view, event, id) {
        try {
            if (!getUnplacedItems(store.getSnapshot()).some(item => item.entity.id === id && !item.blocked)) {
                throw new Error('This item is already placed or is waiting for its parent.');
            }
            commands.beginPlacement(id);
            const position = cursor.readPosition(view, event);
            if (!position) throw new Error('Drop on a map where the editing plane is visible.');
            commands.placeEntity(position); report('Object placed.');
        } catch (error) { reportError(error instanceof Error ? error.message : String(error)); }
    }
    /** @param {import('./views.js').View} view @param {{clientX:number,clientY:number}} event @param {string} data */
    function placeGalaxyPartAt(view,event,data){try{const item=JSON.parse(data),position=cursor.readPosition(view,event);if(!position)throw Error('Drop on a visible editing plane.');commands.cancelPendingPlacement();galaxyAuthoring.cancelPlacement();const diameter=(unitsPerPixel(view.camera,getViewCanvas(view).clientHeight,position)??context.gridScale)*160;galaxyAuthoring.add(item.kind,context.focusGroupId&&store.getEntity(context.focusGroupId)?.kind==='celestialGroup'?context.focusGroupId:'',position,convertDistance(diameter,context.rootUnit,'ly'),item.target??null);report('Density child placed.');}catch(error){reportError(String(error));}}
    let frame = 0,renderingReady=true,startupMaps=false;
    /** @type {WeakSet<import('./views.js').View>} */let initialViews=new WeakSet();
    /** @param {boolean} ready */
    function setRenderingReady(ready){renderingReady=ready;startupMaps=ready;initialViews=new WeakSet();galaxyScene.setRenderingReady(false);}
    function animate(/** @type {number} */ time) {
        frame = requestAnimationFrame(animate);
        cube.rotation.x = time / 2000; cube.rotation.y = time / 1000;
        for (const view of views) view.controls.update();
        cursor.update(); placement.update();
        if(!renderingReady)return;
        if(startupMaps&&views.some(view=>view.element.clientWidth&&view.element.clientHeight)&&views.every(view=>initialViews.has(view)||!view.element.clientWidth||!view.element.clientHeight)){
            startupMaps=false;performance.mark('map-startup-base-ready');galaxyScene.setRenderingReady(true);
        }
        if(views.length&&!startupMaps)galaxyScene.prepare(views.length);
        for (const view of views) {
            if (!view.element.clientWidth || !view.element.clientHeight) continue;
            if(startupMaps&&initialViews.has(view))continue;
            // Sync display density before preparing pixel-sized text and markers.
            resizeMapViews([view]);
            celestialScene.prepareForView(view); gridController.prepareForView(view);
            galaxyHandles.update(view);
            cursor.scaleForView(view); placement.scaleForView(view);
            cube.visible = atlasPresentation.resolve().visibility.referenceCube&&scaleMeshToPixels(cube, view, originSizePixels, 1);
            updateCameraClipping(scene, view.camera, view.controls.target);
            // Keep the existing rotating origin marker animated when it is on screen.
            // A stationary view without visible animation can retain its complete image.
            cube.updateMatrixWorld(); view.camera.updateMatrixWorld();
            rendering.render(view, scene, cube.visible && createCameraVisibility(view.camera).intersectsObject(cube));
            // First-use shaders and text uploads must not pile up across all maps
            // before the browser gets another chance to paint or handle input.
            if(startupMaps){initialViews.add(view);break;}
        }
    }
    frame = requestAnimationFrame(animate);
    /** @param {import('./mapTheme.js').MapTheme} theme */
    function setTheme(theme) {
        atlasPresentation.setVariant(theme);
    }
    function frameSelected() {
        try {commands.frameSelected();}
        catch(error){reportError(error instanceof Error?error.message:String(error));}
    }
    /** @param {boolean} enter */
    function navigateGroup(enter) {
        try { if (enter) commands.enterSelectedGroup(); else commands.leaveCelestialGroup(); }
        catch (error) { reportError(error instanceof Error ? error.message : String(error)); }
    }
    /** Camera shortcuts never change the shared editing frame or another window.
     * @param {boolean} home @param {Element|null} target */
    function navigateView(home,target) {
        commands.requireIdle();
        const view=views.find(view=>target&&view.element.contains(target)) ?? (views.length===1?views[0]:undefined);
        view?.reset?.(home?'home':'view');
    }
    function dispose() {
        cancelAnimationFrame(frame);
        events.abort(); for (const unsubscribe of repaintSubscriptions) unsubscribe();
        unsubscribeSpace(); move.dispose(); selectionTool.dispose(); placement.dispose();densityPreview.dispose(); cursor.dispose();
        unsubscribeFonts();galaxyHandles.dispose();galaxyAuthoring.dispose();atlasPresentation.dispose();galaxyScene.dispose();celestialScene.dispose(); gridController.dispose(); cube.removeFromParent(); rendering.dispose();
    }
    return {cancelInteractions(){galaxyAuthoring.cancel();galaxyAuthoring.cancelPlacement();move.cancel();placement.cancel();selectionTool.cancel();commands.cancelPendingPlacement();}, store, context, selection, history, commands, renderSettings, atlasPresentation, celestialScene, galaxyScene, densityScene:galaxyScene, galaxyAuthoring, densityAuthoring:galaxyAuthoring, toolState, rendering, views, addView, removeView, placePaletteItemAt, placeExistingItemAt, placeGalaxyPartAt, frameSelected, navigateGroup, navigateView, setTheme, setRenderingReady, dispose };
}
