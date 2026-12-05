// @ts-check
import * as THREE from 'three';
import { sourcePoint } from './spatial.js';
import { lodColor } from './debug.js';
import { voxelScreenTest,createVoxelVisibility } from './voxelVisibility.js';
import { createLodMetric } from './lod.js';
import { projectBounds } from './planner.js';
import { transformedBounds, intersects } from './spatial.js';
import {brickOffset} from './producer.js';
/** @typedef {{source:import('./spatial.js').Source,page:import('./pageCache.js').Page,bounds:import('./spatial.js').Bounds}} Region */
/** A complete view-dependent cut. Missing children retain ancestor coverage.
 * No parent cells are removed merely because some other camera cached a child.
 * @param {import('./planner.js').View} view @param {{source:import('./spatial.js').Source,root:number}[]} resolved
 * @param {import('./pageCache.js').Page[]} nodes @param {(id:number)=>boolean} ready
 * @param {{width:number,height:number,errorPixels:number,maxLevel?:number|null}} settings */
export function selectVoxelRegions(view,resolved,nodes,ready,settings){const regions=/** @type {Region[]} */([]);
    const available=new Map();
    /** @param {number} id @returns {boolean} */
    function hasData(id){if(available.has(id))return available.get(id);const node=nodes[id],yes=ready(id)||node?.children>=0&&Array.from({length:8},(_,i)=>node.children+i).some(hasData);available.set(id,yes);return yes;}
    for(const {source,root} of resolved){const metric=createLodMetric(view,source,settings.width,settings.height);
        /** @param {number} id @param {import('./pageCache.js').Page|null} fallback */
        function visit(id,fallback){const node=nodes[id];if(!node||!intersects(node.bounds,source.bounds)||!projectBounds(view,transformedBounds(node.bounds,p=>sourcePoint(source,p)),settings.width,settings.height))return;
            const page=ready(id)?node:fallback;
            const refine=node.children>=0&&(settings.maxLevel==null||node.level<settings.maxLevel)&&metric(node.bounds)>settings.errorPixels&&Array.from({length:8},(_,i)=>node.children+i).some(hasData);
            // Traverse metadata with ancestor fallback even when an intermediate
            // page is temporarily missing, matching sparse shader lookup.
            if(refine){for(let child=0;child<8;child++)visit(node.children+child,page);}
            else if(page?.data)regions.push({source,page,bounds:node.bounds});}
        visit(root,null);
    }return regions;}

/** Extract stored voxel centers, excluding the filtering border.
 * @param {import('./pageCache.js').Page} page @param {number} threshold */
export function occupiedCells(page,threshold){const cells=/** @type {{center:[number,number,number],size:number[],density:number}[]} */([]);if(!page.data)return cells;const size=page.bounds.max.map((n,i)=>(n-page.bounds.min[i])/16);
    for(let z=0;z<16;z++)for(let y=0;y<16;y++)for(let x=0;x<16;x++){const density=page.data.data[brickOffset(x,y,z)];if(density<threshold||density<=0)continue;
        cells.push({center:/** @type {[number,number,number]} */([x,y,z].map((n,i)=>page.bounds.min[i]+(n+.5)*size[i])),size,density});}return cells;}

/** Shared per-page threshold prefix counts avoid rescanning every candidate region. */
const counts=new WeakMap();
/** @param {Region} region @param {number} threshold */
function regionCount(region,threshold){const {page,bounds}=region;if(!page.data)return 0;let entry=counts.get(page.data);
    if(!entry||entry.threshold!==threshold){const prefix=new Int32Array(17**3),data=page.data.data;
        for(let z=1;z<=16;z++)for(let y=1;y<=16;y++)for(let x=1;x<=16;x++){const i=x+17*(y+17*z),density=data[brickOffset(x-1,y-1,z-1)];prefix[i]=(density>0&&density>=threshold?1:0)+prefix[i-1]+prefix[i-17]+prefix[i-289]-prefix[i-18]-prefix[i-290]-prefix[i-306]+prefix[i-307];}
        entry={threshold,prefix};counts.set(page.data,entry);}
    const size=page.bounds.max.map((n,i)=>(n-page.bounds.min[i])/16),lo=bounds.min.map((n,i)=>Math.max(0,Math.min(16,Math.floor((n-page.bounds.min[i])/size[i]+1e-8)))),hi=bounds.max.map((n,i)=>Math.max(0,Math.min(16,Math.ceil((n-page.bounds.min[i])/size[i]-1e-8))));let count=0;
    for(let mask=0;mask<8;mask++){const p=lo.map((n,i)=>mask&(1<<i)?n:hi[i]),sign=((mask&1)+((mask>>1)&1)+((mask>>2)&1))%2?-1:1;count+=sign*entry.prefix[p[0]+17*(p[1]+17*p[2])];}return count;}
/** Exact best-first selection by distance to the clipped voxel box. Spatial
 * ranges are split only while they can contribute a nearer occupied cell; prefix
 * counts prune empty ranges without sorting or allocating every occupied voxel.
 * @param {Region[]} regions @param {THREE.Vector3} eye @param {number} budget @param {number} threshold */
export function nearestVoxelCells(regions,eye,budget,threshold){
    /** @typedef {{region:Region,lo:number[],hi:number[],size:number[],eye:number[],distance:number,order:number}} Candidate */
    /** @type {Candidate[]} */const heap=[];let serial=0;
    /** @param {Candidate} a @param {Candidate} b */const before=(a,b)=>a.distance<b.distance||a.distance===b.distance&&a.order<b.order;
    /** @param {Candidate} item */function push(item){let i=heap.length;heap.push(item);while(i>0){const p=(i-1)>>1;if(!before(item,heap[p]))break;heap[i]=heap[p];i=p;}heap[i]=item;}
    function pop(){const first=heap[0],last=heap.pop();if(heap.length&&last){let i=0;for(;;){const a=i*2+1;if(a>=heap.length)break;const b=a+1,j=b<heap.length&&before(heap[b],heap[a])?b:a;if(!before(heap[j],last))break;heap[i]=heap[j];i=j;}heap[i]=last;}return first;}
    /** @param {Region} region @param {number[]} lo @param {number[]} hi @param {number[]} size @param {number[]} localEye */
    function enqueue(region,lo,hi,size,localEye){const low=lo.map((n,i)=>Math.max(region.bounds.min[i],region.page.bounds.min[i]+n*size[i])),high=hi.map((n,i)=>Math.min(region.bounds.max[i],region.page.bounds.min[i]+n*size[i]));
        if(!regionCount({...region,bounds:{min:low,max:high}},threshold))return;
        const distance=Math.hypot(...localEye.map((n,i)=>Math.max(low[i]-n,0,n-high[i])))*region.source.scale;
        push({region,lo,hi,size,eye:localEye,distance,order:serial++});}
    for(const region of regions){const size=region.page.bounds.max.map((n,i)=>(n-region.page.bounds.min[i])/16),lo=region.bounds.min.map((n,i)=>Math.max(0,Math.floor((n-region.page.bounds.min[i])/size[i]+1e-8))),hi=region.bounds.max.map((n,i)=>Math.min(16,Math.ceil((n-region.page.bounds.min[i])/size[i]-1e-8)));
        enqueue(region,lo,hi,size,sourcePoint(region.source,/** @type {[number,number,number]} */(eye.toArray()),true));}
    /** @type {{region:Region,index:number,distance:number}[]} */const cells=[];
    while(heap.length&&cells.length<budget){const item=pop(),{region,lo,hi,size}=item,span=hi.map((n,i)=>n-lo[i]),longest=Math.max(...span);
        if(longest===1){cells.push({region,index:lo[0]+16*(lo[1]+16*lo[2]),distance:item.distance});continue;}
        const axis=span.indexOf(longest),middle=Math.floor((lo[axis]+hi[axis])/2),left=hi.slice(),right=lo.slice();left[axis]=right[axis]=middle;enqueue(region,lo,left,size,item.eye);enqueue(region,right,hi,size,item.eye);}
    return cells;
}
/** @param {number[]} lo @param {number[]} hi */
function* gridIndices(lo,hi){for(let z=lo[2];z<hi[2];z++)for(let y=lo[1];y<hi[1];y++)for(let x=lo[0];x<hi[0];x++)yield x+16*(y+16*z);}
/** Solid voxels; an optional budget selects nearest cells without coarsening. @param {number} [budget] */
export function createVoxelDebug(budget=Infinity){const geometry=new THREE.BoxGeometry(1,1,1),material=new THREE.MeshBasicMaterial({vertexColors:false,side:THREE.DoubleSide});let capacity=0,mesh=new THREE.InstancedMesh(geometry,material,capacity);mesh.frustumCulled=false;mesh.count=0;
    material.onBeforeCompile=shader=>{shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nvarying vec3 debugLocal;').replace('#include <color_fragment>','#include <color_fragment>\nvec3 edge=abs(debugLocal);float second=max(min(edge.x,edge.y),max(min(edge.x,edge.z),min(edge.y,edge.z)));diffuseColor.rgb*=1.-.55*smoothstep(.475,.498,second);');shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 debugLocal;').replace('#include <begin_vertex>','#include <begin_vertex>\ndebugLocal=position;');};
    const visibility=createVoxelVisibility(material);
    /** @type {import('./planner.js').View|null} */let capturedView=null;
    let display={width:1,height:1,cull:false,backfaces:true,opacity:1,firstHit:false};
    let colorsAttribute=new THREE.InstancedBufferAttribute(new Float32Array(0),3);mesh.instanceColor=colorsAttribute;const palette=Array.from({length:21},(_,i)=>lodColor(i).toArray()),scene=new THREE.Scene(),origin=new THREE.Vector3(),worldBounds=new THREE.Box3(),matrix=new THREE.Matrix4(),rotation=new THREE.Quaternion();scene.add(mesh);
    let lastKey='',builds=0;const dataIds=new WeakMap();let serial=0;
    /** @type {{drawn:number,eligible:number,culled:number,visibilityBytes:number,selectionBuilds:number,visibility:{width:number,height:number,cull:boolean,backfaces:boolean,opacity:number,firstHit:boolean},blocks:number,totalBlocks:number,scanLimited:boolean,details:string[],limited:boolean,coarsened:boolean,errorPixels:number,maxLevel:number,builds:number,buildMs:number,nearestFirst:boolean,farDistance:number|null}|null} */let lastStats=null;
    /** @param {import('./planner.js').View} view @param {{source:import('./spatial.js').Source,root:number}[]} resolved @param {import('./pageCache.js').Page[]} nodes @param {(id:number)=>boolean} ready @param {number} threshold @param {number} frameUnit @param {{width:number,height:number,errorPixels:number,maxLevel?:number|null,cull?:boolean,backfaces?:boolean,opacity?:number,firstHit?:boolean}} settings @param {THREE.Vector3} [observerEye] */
    function update(view,resolved,nodes,ready,threshold,frameUnit,settings,observerEye=view.camera.position){capturedView=view;display={width:settings.width,height:settings.height,cull:settings.cull??false,backfaces:settings.backfaces??true,opacity:settings.opacity??1,firstHit:settings.firstHit??false};const start=performance.now(),regions=selectVoxelRegions(view,resolved,nodes,ready,settings);
        const key=JSON.stringify([display,display.cull||display.firstHit||!display.backfaces?[view.camera.matrixWorld.elements,view.camera.projectionMatrix.elements]:null,threshold,frameUnit,Number.isFinite(budget)?[budget,...(!lastStats||lastStats.eligible>budget?observerEye.toArray():[])]:null,settings.errorPixels,settings.maxLevel,regions.map(r=>{if(r.page.data&&!dataIds.has(r.page.data))dataIds.set(r.page.data,++serial);return [r.source.id,r.source.position,r.source.rotation,r.source.scale,r.page.id,r.page.data?dataIds.get(r.page.data):0,r.bounds.min,r.bounds.max];})]);
        if(key===lastKey&&lastStats)return lastStats;
        const total=regions.reduce((n,r)=>n+regionCount(r,threshold),0);
        const selected=Number.isFinite(budget)&&total>budget?nearestVoxelCells(regions,observerEye,budget,threshold):null,drawCount=selected?.length??total;
        /** @type {Map<Region,number[]>} */const groups=new Map();if(selected)for(const cell of selected){if(!groups.has(cell.region))groups.set(cell.region,[]);groups.get(cell.region)?.push(cell.index);}
        if(drawCount>capacity){capacity=Math.min(budget,Math.max(drawCount,Math.ceil(capacity*1.25)));scene.remove(mesh);mesh.dispose();mesh=new THREE.InstancedMesh(geometry,material,capacity);mesh.frustumCulled=false;mesh.count=0;colorsAttribute=new THREE.InstancedBufferAttribute(new Float32Array(capacity*3),3);mesh.instanceColor=colorsAttribute;scene.add(mesh);}
        const levels=new Map(),sizes=/** @type {Map<number,number[]>} */(new Map()),transforms=new Map(),matrices=/** @type {Float32Array} */(mesh.instanceMatrix.array),colors=/** @type {Float32Array} */(colorsAttribute.array);origin.copy(view.controls.target);worldBounds.makeEmpty();let count=0;
        const screenTests=new Map(regions.map(r=>[r.source.id,voxelScreenTest(view,r.source)]));let culled=0;
        const seen=new Set();for(const {source} of regions)if(!seen.has(source.id)){seen.add(source.id);const bounds=transformedBounds(source.bounds,p=>sourcePoint(source,p));worldBounds.expandByPoint(new THREE.Vector3(...bounds.min).sub(origin));worldBounds.expandByPoint(new THREE.Vector3(...bounds.max).sub(origin));}
        for(const region of drawCount===0?[]:selected?groups.keys():regions){const {source,page,bounds}=region;if(!page.data)continue;let base=transforms.get(source.id);if(!base){rotation.setFromEuler(new THREE.Euler(...source.rotation));matrix.compose(new THREE.Vector3(...source.position).sub(origin),rotation,new THREE.Vector3().setScalar(source.scale));base=matrix.elements.slice();transforms.set(source.id,base);}
            const size=page.bounds.max.map((n,i)=>(n-page.bounds.min[i])/16),lo=bounds.min.map((n,i)=>Math.max(0,Math.floor((n-page.bounds.min[i])/size[i]+1e-8))),hi=bounds.max.map((n,i)=>Math.min(16,Math.ceil((n-page.bounds.min[i])/size[i]-1e-8))),data=page.data.data,color=palette[Math.min(20,page.level)];if(!sizes.has(page.level))sizes.set(page.level,size.map(n=>n*source.scale*50000/frameUnit));
            for(const index of groups.get(region)??gridIndices(lo,hi)){const x=index%16,y=Math.floor(index/16)%16,z=Math.floor(index/256);const density=data[brickOffset(x,y,z)];if(density<=0||density<threshold)continue;
                const ax=Math.max(page.bounds.min[0]+x*size[0],bounds.min[0]),ay=Math.max(page.bounds.min[1]+y*size[1],bounds.min[1]),az=Math.max(page.bounds.min[2]+z*size[2],bounds.min[2]),bx=Math.min(page.bounds.min[0]+(x+1)*size[0],bounds.max[0]),by=Math.min(page.bounds.min[1]+(y+1)*size[1],bounds.max[1]),bz=Math.min(page.bounds.min[2]+(z+1)*size[2],bounds.max[2]),cx=(ax+bx)/2,cy=(ay+by)/2,cz=(az+bz)/2,offset=count*16;
                if(display.cull&&!screenTests.get(source.id)?.([ax,ay,az],[bx,by,bz])){culled++;continue;}
                for(let row=0;row<3;row++){matrices[offset+row]=base[row]*(bx-ax)*.96;matrices[offset+4+row]=base[4+row]*(by-ay)*.96;matrices[offset+8+row]=base[8+row]*(bz-az)*.96;matrices[offset+12+row]=base[12+row]+base[row]*cx+base[4+row]*cy+base[8+row]*cz;}matrices[offset+3]=matrices[offset+7]=matrices[offset+11]=0;matrices[offset+15]=1;
                for(let c=0;c<3;c++)colors[count*3+c]=color[c]*(.4+.6*Math.sqrt(Math.min(1,density)));levels.set(page.level,(levels.get(page.level)??0)+1);count++;}}
        mesh.count=count;mesh.boundingSphere=worldBounds.getBoundingSphere(new THREE.Sphere());mesh.instanceMatrix.needsUpdate=true;if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;
        lastKey=key;lastStats={drawn:count,eligible:total,culled,visibilityBytes:visibility.bytes(),selectionBuilds:visibility.builds(),visibility:{...display},blocks:new Set(regions.map(r=>r.page.id)).size,totalBlocks:regions.length,scanLimited:false,details:[...levels].sort((a,b)=>a[0]-b[0]).map(([level,n])=>`L${level}: ${n.toLocaleString()} cells/fragments; ${(sizes.get(level)??[]).map(v=>v.toLocaleString(undefined,{maximumSignificantDigits:3})).join(' x ')} ly stored cells`),limited:Number.isFinite(budget)&&total>budget,coarsened:false,nearestFirst:Number.isFinite(budget),farDistance:selected?.at(-1)?.distance??null,errorPixels:settings.errorPixels,maxLevel:Math.max(0,...regions.map(r=>r.page.level)),builds:++builds,buildMs:performance.now()-start};return lastStats;}
    /** @param {THREE.WebGLRenderer} renderer @param {import('./planner.js').View} view */
    function draw(renderer,view){if(capturedView){visibility.prepare(renderer,scene,capturedView,origin,mesh.boundingSphere??new THREE.Sphere(),display,lastKey,mesh.count);const frozen=capturedView.camera.clone();frozen.position.sub(view.controls.target);frozen.updateMatrixWorld();visibility.setCamera(frozen);if(lastStats){lastStats.visibilityBytes=visibility.bytes();lastStats.selectionBuilds=visibility.builds();}}const camera=view.camera.clone();camera.position.sub(view.controls.target);camera.updateMatrixWorld();scene.position.copy(origin).sub(view.controls.target);camera.near=Math.max(1e-12,view.camera.position.distanceTo(view.controls.target)*1e-8);camera.far=Math.max(view.camera.far,camera.position.distanceTo((mesh.boundingSphere?.center??new THREE.Vector3()).clone().add(scene.position))+(mesh.boundingSphere?.radius??0)*1.1,1);if(camera instanceof THREE.OrthographicCamera)camera.near=-camera.far;camera.updateProjectionMatrix();renderer.render(scene,camera);}
    return {update,draw,dispose(){visibility.dispose();geometry.dispose();material.dispose();mesh.dispose();}};
}
