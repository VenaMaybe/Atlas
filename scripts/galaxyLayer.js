// @ts-check
import * as THREE from 'three';
import { createGpuCache } from '../libraries/galaxy/gpuCache.js';
import { createWorldVolume } from '../libraries/galaxy/worldVolume.js';
import { volumeSize } from '../libraries/galaxy/density.js';
import { worldFieldUnitLy } from '../libraries/galaxy/definition.js';
import { resolveGalaxies, galaxyWorldBounds } from './galaxyField.js';
import { convertDistance } from './units.js';
import { cameraSpan } from './mapCamera.js';

/** Shared astronomical field resources; the workspace owns only cameras and canvases.
 * @param {ReturnType<import('./mapRendering.js').createMapRendering>} rendering
 * @param {import('./worldStore.js').WorldStore} store */
export function createGalaxyLayer(rendering,store) {
    /** @typedef {{key:string,cache:ReturnType<typeof createGpuCache>,bounds:{min:number[],max:number[]}}} Resource */
    /** @type {Map<string,Resource>} */const resources=new Map();
    /** @type {import('./galaxyField.js').WorldGalaxy[]} */let galaxies=[];
    /** @type {Map<string,string>} */let keys=new Map();
    /** @type {Map<string,import('./projectData.js').Position>|null} */let previews=null;
    /** @type {Map<import('./views.js').View,HTMLElement>} */const labels=new Map();
    let dirty=true,signature='',revision=0,rootUnit=/** @type {import('./units.js').DistanceUnit} */('ly');
    let volume=/** @type {ReturnType<typeof createWorldVolume>|null} */(null);
    let recording=false;
    /** @type {{time:number}[]} */const inputs=[];
    const changed=()=>{revision++;rendering.invalidate();};
    const unsubscribe=store.subscribe(()=>{dirty=true;rendering.invalidate();});

    function refresh(){
        if(!dirty)return;dirty=false;
        const project=store.getSnapshot();rootUnit=project.spaces.find(s=>s.id==='galaxy')?.unit??'ly';
        galaxies=resolveGalaxies(project,previews);
        const nextKeys=new Map(galaxies.map(g=>[g.id,JSON.stringify(g.definition.field)]));
        const next=JSON.stringify(galaxies.map(g=>[g.id,g.position,g.fieldUnitRoot,g.definition.rotation,nextKeys.get(g.id)]));
        if(next!==signature){signature=next;changed();}
        const retained=new Set(nextKeys.values());
        for(const [key,resource] of resources)if(!retained.has(key)){resource.cache.dispose();resources.delete(key);}
        for(const g of galaxies){
            const key=/** @type {string} */(nextKeys.get(g.id));
            if(!resources.has(key))resources.set(key,{key,cache:createGpuCache(g.definition.field,changed),bounds:g.bounds});
        }
        keys=nextKeys;
        if(!galaxies.length&&volume){volume.dispose();volume=null;}
    }
    function requestGeneration(){
        if(rendering.renderer.getContext().isContextLost())return;
        // Request at most one recipe generation across the session. Existing cache
        // publication remains layered, asynchronous and fenced; no CPU voxel bake.
        const pending=[...resources.values()].find(r=>r.cache.stats().slots[0].state!=='failed'&&(!r.cache.front()||r.cache.front()?.revision!==r.cache.revision));
        if(pending)pending.cache.request(rendering.renderer,'overview',{
            bounds:pending.bounds,size:[volumeSize.x,volumeSize.y,volumeSize.z]});
    }
    /** @param {import('./galaxyField.js').WorldGalaxy[]} entries */
    function sources(entries){return entries.map(g=>{
        const entry=resources.get(/** @type {string} */(keys.get(g.id)))?.cache.front();
        if(!entry)throw Error('Galaxy density is still preparing.');
        return {galaxy:g,texture:entry.target.texture};
    });}
    /** @param {import('./views.js').View} view @param {string} message */
    function status(view,message){
        let label=labels.get(view);
        if(!label){label=document.createElement('div');label.className='map-galaxy-status';label.setAttribute('role','status');label.dataset.editorUi='';view.element.append(label);labels.set(view,label);}
        label.hidden=!message;if(label.textContent!==message)label.textContent=message;
        view.element.dataset.galaxyState=message?'preparing':'ready';
    }
    const projection=new THREE.Matrix4(),frustum=new THREE.Frustum();
    /** Side-plane culling only: orthographic columns are intentionally unbounded
     * in depth and perspective rays may start inside a galaxy.
     * @param {import('./views.js').View} view */
    function visibleGalaxies(view){
        view.camera.updateMatrixWorld();
        frustum.setFromProjectionMatrix(projection.multiplyMatrices(view.camera.projectionMatrix,view.camera.matrixWorldInverse));
        return galaxies.filter(g=>{
            const b=galaxyWorldBounds(g);
            return frustum.planes.slice(0,4).every(p=>p.distanceToPoint(new THREE.Vector3(
                p.normal.x>0?b.max[0]:b.min[0],p.normal.y>0?b.max[1]:b.min[1],p.normal.z>0?b.max[2]:b.min[2]))>=0);
        });
    }
    const pass={
        enabled(){refresh();return galaxies.length>0;},
        /** @param {import('./views.js').View} view */
        draw(view){
            refresh();requestGeneration();
            const visible=visibleGalaxies(view);
            const missing=visible.filter(g=>!resources.get(/** @type {string} */(keys.get(g.id)))?.cache.front());
            const failures=[...resources.values()].flatMap(r=>r.cache.stats().slots.filter(s=>s.state==='failed').map(s=>s.error));
            if(missing.length){status(view,failures.length?'Galaxy density unavailable: '+failures[0]:'Preparing galaxy density…');return;}
            volume??=createWorldVolume(changed);
            const contributors=sources(visible);
            const ready=volume.draw(rendering.renderer,view,contributors,convertDistance(worldFieldUnitLy,'ly',rootUnit),revision,
                convertDistance(cameraSpan(view.camera,view.controls.target),rootUnit,'ly'));
            status(view,ready?'':volume.stats().failure||'Preparing galaxy material…');
        }
    };
    rendering.setBackgroundPass(pass);
    return {
        /** Needed even while no further input arrives: queue the next recipe after
         * the previous one publishes, without forcing expensive viewport rebakes. */
        prepare(){refresh();if(galaxies.length)requestGeneration();else for(const [view] of labels)status(view,'');},
        /** @param {Map<string,import('./projectData.js').Position>|null} positions */
        setMovePreview(positions){previews=positions;dirty=true;rendering.invalidate();if(recording){inputs.push({time:performance.now()});if(inputs.length>128)inputs.shift();}},
        /** @param {import('./views.js').View} view */
        removeView(view){volume?.removeView(view);labels.get(view)?.remove();labels.delete(view);delete view.element.dataset.galaxyState;},
        stats(){refresh();return {revision,galaxies:galaxies.length,instances:galaxies.map(g=>({id:g.id,position:{...g.position}})),definitions:resources.size,
            densityBytes:[...resources.values()].reduce((n,r)=>n+r.cache.stats().allocatedBytes,0),
            caches:[...resources.values()].map(r=>r.cache.stats()),pigment:volume?.stats()??null};},
        /** Explicit synchronous verification only, never called by UI/render loops.
         * @param {import('./projectData.js').Position[]} points */
        probeDensity(points){refresh();volume??=createWorldVolume(changed);return volume.probe(rendering.renderer,sources(galaxies),convertDistance(worldFieldUnitLy,'ly',rootUnit),points);},
        startTrace(){recording=true;inputs.length=0;volume?.startTrace();},
        stopTrace(){recording=false;return {inputs:[...inputs],frames:volume?.stopTrace()??[]};},
        trace:()=>({inputs:[...inputs],frames:volume?.trace()??[]}),
        dispose(){unsubscribe();rendering.setBackgroundPass(null);for(const r of resources.values())r.cache.dispose();resources.clear();for(const label of labels.values())label.remove();labels.clear();volume?.dispose();}
    };
}
