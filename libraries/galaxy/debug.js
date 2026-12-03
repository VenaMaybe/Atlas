// @ts-check
import * as THREE from 'three';
import { sourcePoint } from './spatial.js';

/** Same palette as the sampled-LOD shader. @param {number} level */
export function lodColor(level){return new THREE.Color().setHSL(((level*.137)%1),.72,.55);}
/** A single cell-thick X/Z slice through a brick. No density threshold: these are
 * cache cells, including empty ones. @param {import('./spatial.js').Bounds} bounds @param {number} fraction */
export function voxelSlice(bounds,fraction){const size=bounds.max.map((n,i)=>(n-bounds.min[i])/16),y=Math.min(15,Math.max(0,Math.floor(fraction*16)));
    return Array.from({length:256},(_,i)=>{const index=[i%16,y,Math.floor(i/16)],min=index.map((n,a)=>bounds.min[a]+n*size[a]);return {min,max:min.map((n,a)=>n+size[a])};});}
/** Small solid-cell patch around a local focus; never invents cache resolution.
 * @param {import('./spatial.js').Bounds} bounds @param {number[]} focus */
export function voxelPatch(bounds,focus){const size=bounds.max.map((n,i)=>(n-bounds.min[i])/16),start=focus.map((n,i)=>Math.min(12,Math.max(0,Math.floor((n-bounds.min[i])/size[i])-2)));
    return Array.from({length:64},(_,i)=>{const index=[i%4,Math.floor(i/4)%4,Math.floor(i/16)],min=index.map((n,a)=>bounds.min[a]+(start[a]+n)*size[a]);return {min,max:min.map((n,a)=>n+size[a])};});}
/** Homogeneous polygon clipping keeps faces visible even when all cube edges are
 * outside the screen (e.g. the viewer is inside a large cell).
 * @param {THREE.Vector4[]} vertices */
function clipFace(vertices){for(const plane of [[1,0,0,1],[-1,0,0,1],[0,1,0,1],[0,-1,0,1],[0,0,1,1]]){const output=[];
    for(let i=0;i<vertices.length;i++){const a=vertices[i],b=vertices[(i+1)%vertices.length],p=a.x*plane[0]+a.y*plane[1]+a.z*plane[2]+a.w,q=b.x*plane[0]+b.y*plane[1]+b.z*plane[2]+b.w;
        if(p>=0)output.push(a);if((p<0)!==(q<0))output.push(a.clone().lerp(b,p/(p-q)));}vertices=output;if(!vertices.length)break;}return vertices;}
/** Clipped solid faces for a diagnostic cell, sorted by depth by the caller.
 * @param {import('./planner.js').View} view @param {import('./spatial.js').Source} source
 * @param {import('./spatial.js').Bounds} bounds @param {number} width @param {number} height */
export function boxFaces(view,source,bounds,width,height){const matrix=new THREE.Matrix4().multiplyMatrices(view.camera.projectionMatrix,view.camera.matrixWorldInverse),corners=Array.from({length:8},(_,i)=>new THREE.Vector4(...sourcePoint(source,/** @type {[number,number,number]} */(bounds.min.map((n,a)=>i&(1<<a)?bounds.max[a]:n))),1).applyMatrix4(matrix));
    return [[0,2,6,4],[1,5,7,3],[0,4,5,1],[2,3,7,6],[0,1,3,2],[4,6,7,5]].flatMap((indices,face)=>{const polygon=clipFace(indices.map(i=>corners[i]));if(polygon.length<3||polygon.some(p=>p.w<=0))return [];
        return [{face,depth:polygon.reduce((n,p)=>n+p.z/p.w,0)/polygon.length,d:polygon.map((p,i)=>`${i?'L':'M'}${((p.x/p.w+1)*width/2).toFixed(2)},${((1-p.y/p.w)*height/2).toFixed(2)}`).join('')+'Z'}];});}
/** Project clipped box edges without joining across the camera plane.
 * @param {import('./planner.js').View} view @param {import('./spatial.js').Source} source
 * @param {import('./spatial.js').Bounds} bounds @param {number} width @param {number} height */
export function boxPath(view,source,bounds,width,height){const matrix=new THREE.Matrix4().multiplyMatrices(view.camera.projectionMatrix,view.camera.matrixWorldInverse);
    const corners=Array.from({length:8},(_,i)=>new THREE.Vector4(...sourcePoint(source,/** @type {[number,number,number]} */(bounds.min.map((n,a)=>i&(1<<a)?bounds.max[a]:n))),1).applyMatrix4(matrix));let path='';
    for(let i=0;i<8;i++)for(let axis=0;axis<3;axis++){const j=i^(1<<axis);if(j<i)continue;const a=corners[i].clone(),b=corners[j].clone();let lo=0,hi=1;
        // Clip in homogeneous coordinates, including near/far and screen edges.
        for(const plane of [[1,0,0,1],[-1,0,0,1],[0,1,0,1],[0,-1,0,1],[0,0,1,1]]){const p=a.x*plane[0]+a.y*plane[1]+a.z*plane[2]+a.w,q=b.x*plane[0]+b.y*plane[1]+b.z*plane[2]+b.w;
            if(p<0&&q<0){hi=-1;break;}if(p<0)lo=Math.max(lo,p/(p-q));else if(q<0)hi=Math.min(hi,p/(p-q));}
        if(lo>hi)continue;const start=a.clone().lerp(b,lo),end=a.clone().lerp(b,hi);if(start.w<=0||end.w<=0)continue;
        path+=`M${((start.x/start.w+1)*width/2).toFixed(2)},${((1-start.y/start.w)*height/2).toFixed(2)}L${((end.x/end.w+1)*width/2).toFixed(2)},${((1-end.y/end.w)*height/2).toFixed(2)}`;}
    return path;}

/** Bounded, input-transparent diagnostic overlay. It never requests extra pages.
 * @param {import('./planner.js').View} view
 * @param {{source:import('./spatial.js').Source,root:number}[]} resolved
 * @param {import('./pageCache.js').Page[]} nodes @param {(id:number)=>boolean} ready
 * @param {number} mode @param {number} slice @param {number} frameUnit */
export function debugOverlay(view,resolved,nodes,ready,mode,slice,frameUnit){const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),width=Math.max(1,view.element.clientWidth),height=Math.max(1,view.element.clientHeight);
    svg.dataset.galaxyDebug='';svg.setAttribute('viewBox',`0 0 ${width} ${height}`);svg.style.cssText='position:absolute;inset:0;width:100%;height:100%;pointer-events:none;overflow:hidden';
    const target=view.controls.target,candidates=resolved.flatMap(({source})=>nodes.filter(n=>n.key===source.key&&n.data&&ready(n.id)).map(node=>{const center=sourcePoint(source,/** @type {[number,number,number]} */(node.bounds.min.map((n,i)=>(n+node.bounds.max[i])/2)));return {source,node,distance:new THREE.Vector3(...center).distanceToSquared(target)};})).sort((a,b)=>a.distance-b.distance||b.node.level-a.node.level);
    /** @param {string} d @param {number} level */function path(d,level){if(!d)return;const p=document.createElementNS(ns,'path');p.setAttribute('d',d);p.setAttribute('fill','none');p.setAttribute('stroke','#'+lodColor(level).getHexString());p.setAttribute('stroke-width',mode===3?'.7':'1');p.setAttribute('stroke-opacity',mode===3?'.7':'.6');p.dataset.level=String(level);svg.append(p);}
    let description='Sampled LOD: colour of the strongest stellar-density sample along each ray. Black = no sampled density. Distant summaries hidden.';
    if(mode===2){for(const {source,node} of candidates.slice(0,192))path(boxPath(view,source,node.bounds,width,height),node.level);description=`Uploaded resident blocks: ${Math.min(192,candidates.length)} / ${candidates.length} shown, nearest target first. Parents and children can overlap.`;}
    if(mode===3||mode===4){const chosen=[...candidates].sort((a,b)=>b.node.level-a.node.level||a.distance-b.distance).find(({source,node})=>{const p=sourcePoint(source,/** @type {[number,number,number]} */(target.toArray()),true);return p.every((n,i)=>n>=node.bounds.min[i]&&n<=node.bounds.max[i]);})??candidates[0];
        if(chosen){const {source,node}=chosen,local=sourcePoint(source,/** @type {[number,number,number]} */(target.toArray()),true),cells=mode===3?voxelSlice(node.bounds,slice):voxelPatch(node.bounds,local);
            // Faces, rather than just edges, make this a visible cell diagram.
            const faces=cells.flatMap(cell=>boxFaces(view,source,cell,width,height));faces.sort((a,b)=>b.depth-a.depth);
            for(const face of faces){const p=document.createElementNS(ns,'path');p.setAttribute('d',face.d);p.setAttribute('fill','#'+lodColor(node.level).multiplyScalar(.45+(face.face%3)*.18).getHexString());p.setAttribute('fill-opacity',mode===4?'.9':'.22');p.setAttribute('stroke','#'+lodColor(node.level).getHexString());p.setAttribute('stroke-width','.65');p.dataset.level=String(node.level);svg.append(p);}
            const dimensions=node.bounds.max.map((n,i)=>(n-node.bounds.min[i])*source.scale*50000/frameUnit/16);description=`L${node.level} cells: ${dimensions.map(n=>n.toLocaleString(undefined,{maximumSignificantDigits:4})).join(' × ')} ly. ${mode===3?'256 cells, one X/Z layer':'64 solid cells, 4 × 4 × 4 patch'} of the finest uploaded block containing the view target (nearest block otherwise). Diagram includes empty cells; not density surfaces.`;}
        else description='No uploaded blocks in this view yet.';}
    const legend=document.createElement('div');legend.dataset.galaxyDebugLegend='';legend.style.cssText='position:absolute;left:12px;bottom:36px;max-width:min(650px,90%);padding:6px 8px;background:#101014e8;color:#eee;font:11px sans-serif;pointer-events:none';legend.textContent=description;
    const colors=document.createElement('div');for(let i=0;i<=20;i++){const swatch=document.createElement('span');swatch.textContent=` L${i} `;swatch.style.color='#'+lodColor(i).getHexString();colors.append(swatch);}legend.append(colors);view.element.append(svg,legend);
    return {remove(){svg.remove();legend.remove();}};}
