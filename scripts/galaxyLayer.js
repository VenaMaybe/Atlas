// @ts-check
import { createGalaxyBackend, defaultBackendSettings, patchBackendSettings } from '../libraries/galaxy/backend.js';
import { resolveGalaxies } from './galaxyField.js';
import { worldFieldUnitLy } from '../libraries/galaxy/definition.js';
import { convertDistance } from './units.js';
import { cameraSpan } from './mapCamera.js';
import { numericRecipeKey } from '../libraries/galaxy/channelLayout.js';
import {createWorkerStartupDiagnostics} from './workerStartupDiagnostics.js';

/** Shared astronomical field resources; the workspace owns only cameras and canvases.
 * @param {ReturnType<import('./mapRendering.js').createMapRendering>} rendering
 * @param {import('./worldStore.js').WorldStore} store */
export function createGalaxyLayer(rendering,store){
    /** @type {ReturnType<typeof createGalaxyBackend>|null} */let backend=null;
    /** @type {import('./galaxyField.js').WorldGalaxy[]} */let galaxies=[];
    /** @type {Map<string,import('./projectData.js').Position>|null} */let previews=null;
    /** @type {Map<string,import('../libraries/galaxy/definition.js').GalaxyDefinition>|null} */let definitionPreview=null;
    /** @type {Map<import('./views.js').View,{element:HTMLElement,showTimer:number|null,hideTimer:number|null}>} */const labels=new Map();
    /** Immutable resolved definitions retain their identity throughout a Move preview. */
    /** @type {WeakMap<import('../libraries/galaxy/definition.js').GalaxyDefinition,string>} */const recipeKeys=new WeakMap();
    let dirty=true,rootUnit=/** @type {import('./units.js').DistanceUnit} */('ly'),options={...defaultBackendSettings};
    let recording=false,definitions=0,showStreaming=true,renderingReady=true,needsSync=true;
    let previewChannel=/** @type {'all'|'stellar'|'emission'|'dust'} */('all');
    /** @type {Set<()=>void>} */const settingsListeners=new Set();
    function notifySettings(){for(const listener of settingsListeners)listener();}
    /** @type {{time:number}[]} */const inputs=[];
    const workerDiagnostics=createWorkerStartupDiagnostics(()=>({url:location.href,documentState:document.readyState,visibility:document.visibilityState,userAgent:navigator.userAgent,rendering:rendering.stats()}));
    const unsubscribe=store.subscribe(change=>{if(change.type==='atlas-updated')return;dirty=true;rendering.invalidate();});
    function sync(){
        if(!renderingReady)return;
        if(!galaxies.length){backend?.dispose();backend=null;return;}
        if(!backend)return;
        for(const g of galaxies)if(!recipeKeys.has(g.definition))recipeKeys.set(g.definition,numericRecipeKey(g.definition));
        backend.setSources(galaxies.map(g=>({id:g.id,position:/** @type {[number,number,number]} */([...(previews?.get(g.id)?Object.values(previews.get(g.id)??g.position):Object.values(g.position))]),
            rotation:g.definition.rotation,scale:g.fieldUnitRoot,bounds:g.bounds,recipe:g.definition,key:/** @type {string} */(recipeKeys.get(g.definition))})),convertDistance(worldFieldUnitLy,'ly',rootUnit));needsSync=false;
    }
    function refresh(){if(!dirty)return;dirty=false;const project=store.getSnapshot();if(definitionPreview)for(const group of project.celestialGroups){const recipe=definitionPreview.get(group.id);if(recipe)group.galaxy=recipe;}rootUnit=project.spaces.find(s=>s.id==='galaxy')?.unit??'ly';galaxies=resolveGalaxies(project);definitions=new Set(galaxies.map(g=>JSON.stringify(g.definition))).size;needsSync=true;}
    /** @param {import('./views.js').View} view @param {string} message */
    function status(view,message){
        let label=labels.get(view);
        if(!label){const element=document.createElement('div');element.className='map-galaxy-status';element.setAttribute('role','status');element.dataset.editorUi='';element.hidden=true;view.element.append(element);label={element,showTimer:null,hideTimer:null};labels.set(view,label);}
        const state=label;
        view.element.dataset.galaxyState=message==='Galaxy source-strength preview'?'preview':message?'preparing':'ready';
        state.element.title=message==='Galaxy source-strength preview'?'Relative source strengths are shown with the atlas wash. Calibrated coefficients remain stored separately; this preview does not apply physical radiance or dust attenuation.':'';
        if(message==='Streaming galaxy density...'&&!showStreaming){if(state.showTimer!==null){window.clearTimeout(state.showTimer);state.showTimer=null;}if(state.hideTimer!==null){window.clearTimeout(state.hideTimer);state.hideTimer=null;}state.element.hidden=true;state.element.textContent=message;return;}
        // Brief streaming bursts stay silent; short ready gaps keep an existing notice steady.
        if(!message){
            if(state.showTimer!==null){window.clearTimeout(state.showTimer);state.showTimer=null;}
            if(!state.element.hidden&&state.hideTimer===null)state.hideTimer=window.setTimeout(()=>{state.hideTimer=null;state.element.hidden=true;state.element.textContent='';},150);
            return;
        }
        if(state.hideTimer!==null){window.clearTimeout(state.hideTimer);state.hideTimer=null;}
        state.element.textContent=message;
        if(message!=='Streaming galaxy density...'){
            if(state.showTimer!==null){window.clearTimeout(state.showTimer);state.showTimer=null;}
            state.element.hidden=false;
        }else if(state.element.hidden&&state.showTimer===null)state.showTimer=window.setTimeout(()=>{state.showTimer=null;state.element.hidden=false;},150);
    }
    /** @param {import('./views.js').View} view */
    function removeStatus(view){const label=labels.get(view);if(label){if(label.showTimer!==null)window.clearTimeout(label.showTimer);if(label.hideTimer!==null)window.clearTimeout(label.hideTimer);label.element.remove();labels.delete(view);}}
    rendering.setBackgroundPass({enabled(){refresh();return renderingReady&&galaxies.length>0;},draw(view){refresh();const ready=backend?.draw(view,convertDistance(cameraSpan(view.camera,view.controls.target),rootUnit,'ly')),state=backend?.status();status(view,state?.failure||state?.error||(!ready?'Streaming galaxy density...':state?.interpretation==='source-strength-preview'?'Galaxy source-strength preview':''));}});
    return {
        /** Delay GPU allocation/compilation while the initial workspace becomes usable.
         * Diagnostics can inspect authored sources without starting the backend.
         * @param {boolean} ready */
        setRenderingReady(ready){if(renderingReady===ready)return;renderingReady=ready;if(ready){dirty=true;refresh();}rendering.invalidate();},
        /** Authoring view only: reuse integrated fields and never change the recipe.
         * @param {'all'|'stellar'|'emission'|'dust'} channel */
        setChannelPreview(channel){if(!['all','stellar','emission','dust'].includes(channel))throw Error('Unknown channel preview.');previewChannel=channel;backend?.setChannelPreview(channel);rendering.invalidate();notifySettings();},
        channelPreview:()=>previewChannel,
        /** Gesture-only validated recipes; cancellation restores authoritative data.
         * @param {Map<string,import('../libraries/galaxy/definition.js').GalaxyDefinition>|null} definitions */
        setDefinitionPreview(definitions){definitionPreview=definitions;dirty=true;refresh();sync();rendering.invalidate();},
        /** Artistic interpretation changes do not rebuild authored fields or density pages.
         * @param {import('../libraries/atlas/materials.js').Material} material */
        setMaterial(material){const {pigment,contours,grain,exposure,color,washOpacity,quantization,bandCount}=material;const patch={pigment,contours,grain,exposure,color,washOpacity,quantization,bandCount};if(Object.entries(patch).every(([key,value])=>options[/** @type {keyof typeof patch} */(key)]===value))return;options={...options,...patch};backend?.configure(patch);rendering.invalidate();notifySettings();},
        /** Needed even while no further input arrives: producers and GPU fences are
         * bounded and asynchronous; no CPU density baking runs on the UI thread. */
        prepare(count=1){
            refresh();if(!renderingReady)return;
            if(!galaxies.length){sync();for(const [view] of labels)status(view,'');return;}
            // Initialize on the render path, never from Add or statistics, and
            // avoid a second animation-frame/timer queue for the same work.
            if(!backend){backend=createGalaxyBackend(rendering.renderer,()=>rendering.invalidate(),workerDiagnostics.record);backend.configure(options);backend.setChannelPreview(previewChannel);}
            if(needsSync)sync();backend.beginFrame(count);
        },
        /** @param {Map<string,import('./projectData.js').Position>|null} positions */
        setMovePreview(positions){previews=positions;refresh();sync();rendering.invalidate();if(recording){inputs.push({time:performance.now()});if(inputs.length>128)inputs.shift();}},
        /** @param {import('./views.js').View} view */
        removeView(view){backend?.removeView(view);removeStatus(view);delete view.element.dataset.galaxyState;},
        /** @param {Partial<import('../libraries/galaxy/backend.js').Settings>} patch */
        configure(patch){options=patchBackendSettings(options,patch);backend?.configure(options);rendering.invalidate();notifySettings();},
        /** @param {boolean} frozen */
        freezeLodCameras(frozen){refresh();backend?.freezeLodCameras(frozen);rendering.invalidate();},
        /** Host overlays do not invalidate density or material caches.
         * @param {{showStreaming?:boolean,showFps?:boolean}} patch */
        configureDebugDisplay(patch){if(Object.keys(patch).some(k=>!['showStreaming','showFps'].includes(k))||Object.values(patch).some(v=>typeof v!=='boolean'))throw Error('Invalid debug display settings.');if(patch.showStreaming!==undefined){showStreaming=patch.showStreaming;if(!showStreaming)for(const label of labels.values())if(label.element.textContent==='Streaming galaxy density...'){if(label.showTimer!==null){window.clearTimeout(label.showTimer);label.showTimer=null;}if(label.hideTimer!==null){window.clearTimeout(label.hideTimer);label.hideTimer=null;}label.element.hidden=true;}}if(patch.showFps!==undefined)rendering.setFpsVisible(patch.showFps);rendering.invalidate();notifySettings();},
        /** @param {()=>void} listener */subscribeSettings(listener){settingsListeners.add(listener);return ()=>{settingsListeners.delete(listener);};},
        debugDisplay:()=>({showStreaming,showFps:rendering.isFpsVisible()}),
        settings:()=>({...options}),
        stats(){refresh();const stats=backend?.stats();return {...stats,galaxies:galaxies.length,instances:galaxies.map(g=>({id:g.id,position:previews?.get(g.id)??g.position})),definitions,densityBytes:stats?.atlas.bytes??0};},
        startTrace(){recording=true;inputs.length=0;backend?.startTrace();},stopTrace(){recording=false;return {inputs:[...inputs],frames:backend?.stopTrace()??[]};},
        /** @param {import('./projectData.js').Position[]} points */
        probeDensity(points){refresh();if(needsSync)sync();return backend?.probeDensity(points)??points.map(()=>0);},
        /** @param {import('./projectData.js').Position[]} points */
        probeChannels(points){refresh();if(needsSync)sync();return backend?.probeChannels(points)??[];},
        /** @param {import('./projectData.js').Position[]} points */
        referenceDensity(points){refresh();if(needsSync)sync();return backend?.referenceDensity(points)??points.map(()=>0);},
        /** @param {import('./projectData.js').Position[]} points */
        referenceChannels(points){refresh();if(needsSync)sync();return backend?.referenceChannels(points)??[];},
        /** @param {string} area */fieldImageSummary(area){return backend?.fieldImageSummary(area);},
        dispose(){workerDiagnostics.dispose();settingsListeners.clear();unsubscribe();rendering.setBackgroundPass(null);for(const view of labels.keys())removeStatus(view);backend?.dispose();}
    };
}
