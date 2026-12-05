import {brickSize,brickOffset} from '../libraries/galaxy/producer.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { voxelSlice,voxelPatch,boxFaces,boxPath,lodColor } from '../libraries/galaxy/debug.js';
import { sourceUniform } from '../libraries/galaxy/sourceUniform.js';
import { createLodMetric } from '../libraries/galaxy/lod.js';
import { childBounds } from '../libraries/galaxy/spatial.js';
import { defaultBackendSettings,validateBackendSettings,patchBackendSettings } from '../libraries/galaxy/backend.js';
import { occupiedCells,selectVoxelRegions,createVoxelDebug,nearestVoxelCells } from '../libraries/galaxy/voxelDebug.js';

test('debug voxel slice partitions one layer with exact physical cell dimensions',()=>{
    const bounds={min:[-2,-.5,-2],max:[2,.5,2]};
    for(const fraction of [0,.5,1]){const cells=voxelSlice(bounds,fraction);assert.equal(cells.length,256);
        for(const cell of cells){assert.deepEqual(cell.max.map((n,i)=>n-cell.min[i]),[.25,.0625,.25]);assert.ok(cell.min.every((n,i)=>n>=bounds.min[i]));assert.ok(cell.max.every((n,i)=>n<=bounds.max[i]));}
        assert.equal(new Set(cells.map(c=>JSON.stringify(c.min))).size,256);}
    assert.equal(voxelSlice(bounds,0)[0].min[1],-.5);assert.equal(voxelSlice(bounds,1)[0].max[1],.5);
});
test('debug box projection clips camera-crossing edges and respects source transforms',()=>{
    const camera=new THREE.PerspectiveCamera(60,1,.1,100);camera.updateMatrixWorld();
    const view={camera,controls:{target:new THREE.Vector3()},element:/** @type {HTMLElement} */({})};
    const bounds={min:[-1,-1,-1],max:[1,1,1]},source={id:'debug',key:'debug',recipe:/** @type {any} */({}),bounds,position:[0,0,-3],rotation:[0,0,0],scale:1};
    const path=boxPath(view,source,bounds,800,800);assert.ok(path.startsWith('M'));assert.ok(!/NaN|Infinity/.test(path));
    const moved=boxPath(view,{...source,position:[1,0,-3]},bounds,800,800);assert.notEqual(path,moved);
    const crossing=boxPath(view,{...source,position:[0,0,-.5]},bounds,800,800);assert.ok(!/NaN|Infinity/.test(crossing));
    assert.equal(boxPath(view,{...source,position:[0,0,3]},bounds,800,800),'');
    assert.ok(boxPath(view,{...source,position:[0,0,-1000]},bounds,800,800),'diagnostic edges survive the ordinary scene far plane');
});

test('Minecraft extraction uses actual interior voxel values and excludes filtering borders',()=>{
    const data=new Float32Array(brickSize**3*4);data[0]=1;data[brickOffset(0,0,0)]=.3;data[brickOffset(15,15,15)]=.8;
    const page={bounds:{min:[0,0,0],max:[16,32,48]},data:{data}};
    const cells=occupiedCells(page,.2);assert.equal(cells.length,2);assert.deepEqual(cells[0].center,[.5,1,1.5]);assert.deepEqual(cells[0].size,[1,2,3]);assert.deepEqual(cells[1].center,[15.5,31,46.5]);
    assert.equal(occupiedCells(page,.5).length,1);assert.equal(occupiedCells(page,.9).length,0);
});
test('debug options reject invalid modes and slices without accepting arbitrary settings',()=>{
    for(let debugMode=0;debugMode<=6;debugMode++)assert.equal(validateBackendSettings({...defaultBackendSettings,debugMode}).debugMode,debugMode);
    for(const patch of [{debugMode:7},{debugMode:.5},{debugSlice:-.1},{debugSlice:1.1},{debugDensity:-1},{debugDensity:1.1},{debugVoxelLimit:0},{debugVoxelLimit:250001},{debugVoxelLimit:1000.5},{maxInFlight:0},{maxInFlight:3},{densityBlocks:0},{densityBlocks:2049},{densityBlocks:64.5},{pixelBudget:0},{pixelBudget:1.5}])assert.throws(()=>validateBackendSettings({...defaultBackendSettings,...patch}));
    for(const densityBlocks of [1,64,512,1024,2048])assert.equal(validateBackendSettings({...defaultBackendSettings,densityBlocks}).densityBlocks,densityBlocks);
    assert.equal(validateBackendSettings({...defaultBackendSettings,pixelBudget:1}).pixelBudget,1);
    assert.equal(new Set(Array.from({length:21},(_,i)=>lodColor(i).getHexString())).size,21);
});

test('solid voxel patch remains bounded and camera-inside faces stay visible',()=>{const bounds={min:[-1,-1,-1],max:[1,1,1]};for(const focus of [[0,0,0],[100,100,100],[-100,-100,-100]]){const cells=voxelPatch(bounds,focus);assert.equal(cells.length,64);assert.equal(new Set(cells.map(c=>JSON.stringify(c.min))).size,64);assert.ok(cells.every(c=>c.min.every((n,i)=>n>=bounds.min[i])&&c.max.every((n,i)=>n<=bounds.max[i])));}const camera=new THREE.PerspectiveCamera(60,1,.01,100);camera.updateMatrixWorld();const view={camera,controls:{target:new THREE.Vector3()},element:{}};const source={id:'test',key:'test',bounds,position:[0,0,0],rotation:[0,0,0],scale:1,recipe:{}};assert.ok(boxFaces(view,source,bounds,800,800).length>0);});

function debugTree(depth=3){const nodes=[],data=new Float32Array(brickSize**3*4);for(let i=0;i<data.length;i+=4)data[i]=.4;
 function add(bounds,level,id=nodes.length){const page={id,key:'test',bounds,level,children:-1,data:{data},slot:id};nodes[id]=page;if(level<depth){page.children=nodes.length;for(let i=0;i<8;i++)nodes.push(null);for(let i=0;i<8;i++)add(childBounds(bounds,i),level+1,page.children+i);}return page;}
 const bounds={min:[-1,-1,-1],max:[1,1,1]};add(bounds,0);const source={id:'test',key:'test',bounds,position:[0,0,0],rotation:[0,0,0],scale:1,recipe:{}};return {nodes,source};}
function debugView(perspective=true){const camera=perspective?new THREE.PerspectiveCamera(60,4/3,.001,100):new THREE.OrthographicCamera(-10,10,7.5,-7.5,.001,100);camera.position.set(-.8,.13,.17);camera.lookAt(1,.13,.17);camera.updateMatrixWorld();return {camera,controls:{target:new THREE.Vector3(0,.13,.17)},element:{}};}
test('LOD error follows camera position, ignores orbit target, and treats orthographic distance independently',()=>{const {source}=debugTree(0),v=debugView(),metric=createLodMetric(v,source,320,240),near={min:[-.8,0,0],max:[-.55,.25,.25]},far={min:[.5,0,0],max:[.75,.25,.25]};assert.ok(metric(near)>metric(far)*4);v.controls.target.set(100,200,300);assert.equal(createLodMetric(v,source,320,240)(far),metric(far));const ortho=debugView(false),a=createLodMetric(ortho,source,320,240)(far);ortho.camera.position.multiplyScalar(100);assert.equal(createLodMetric(ortho,source,320,240)(far),a);});
test('debug selects small nearby cells and coarse far cells from one shared cache, with no overlapping coverage',()=>{const {nodes,source}=debugTree(),v=debugView(),settings={width:320,height:240,errorPixels:8,maxLevel:3},regions=selectVoxelRegions(v,[{source,root:0}],nodes,()=>true,settings);assert.ok(new Set(regions.map(r=>r.page.level)).size>=2);for(let x=-.79;x<.99;x+=.037){const p=[x,.13,.17],owners=regions.filter(r=>p.every((n,i)=>n>r.bounds.min[i]&&n<r.bounds.max[i]));assert.equal(owners.length,1,'every forward point has exactly one owner');}const far=selectVoxelRegions(debugView(false),[{source,root:0}],nodes,()=>true,settings);assert.equal(far.length,1);assert.equal(far[0].page.level,0);});
test('missing intermediate or sibling pages retain fallback coverage instead of cutting holes',()=>{const {nodes,source}=debugTree(),v=debugView(),regions=selectVoxelRegions(v,[{source,root:0}],nodes,id=>id===0||nodes[id].level===3&&nodes[id].bounds.min[0]<-.5,{width:320,height:240,errorPixels:8,maxLevel:3});for(let x=-.79;x<.99;x+=.037){assert.equal(regions.filter(r=>[x,.13,.17].every((n,i)=>n>r.bounds.min[i]&&n<r.bounds.max[i])).length,1);}assert.ok(regions.some(r=>r.page.level===0)&&regions.some(r=>r.page.level===3));});
test('anisotropic voxel error measures screen axes and matches the GPU source coefficient',()=>{const {source}=debugTree(0),v=debugView(false),a={min:[-1,-1,-1],max:[1,1,1]},b={min:[-1000,-1,-1],max:[1000,1,1]},metric=createLodMetric(v,source,320,240);assert.ok(Math.abs(metric(a)-metric(b))<1e-9,'length along the viewing direction does not force finer screen LOD');const rotated={...source,rotation:[.2,.7,.4],scale:123},domain={min:[-2,-.5,-2],max:[2,.5,2]},packed=sourceUniform(rotated,domain,0,new THREE.Vector3(),50000,{camera:v.camera,width:320,height:240});assert.ok(Math.abs(packed[27]-createLodMetric(v,rotated,320,240)(domain))<1e-9,'CPU request and GPU lookup use the same physical projection units');});


test('filled cube debugger renders more than 30000 cells without display coarsening or truncation',()=>{
 const {nodes,source}=debugTree(1);for(const node of nodes)node.data={data:new Float32Array(brickSize**3*4).fill(1)};
 const v=debugView(false);v.camera.position.set(0,4,0);v.camera.up.set(0,0,-1);v.camera.lookAt(0,0,0);v.camera.updateMatrixWorld();const debug=createVoxelDebug();
 try{const args=[v,[{source,root:0}],nodes,()=>true,.05,50000,{width:320,height:240,errorPixels:.001,maxLevel:1}],stats=debug.update(...args);
 assert.equal(stats.drawn,8*4096);assert.equal(stats.eligible,stats.drawn);assert.equal(stats.coarsened,false);assert.equal(stats.limited,false);assert.equal(stats.maxLevel,1);assert.equal(stats.errorPixels,.001);assert.equal(debug.update(...args).builds,stats.builds);
 }finally{debug.dispose();}
});

test('nearest-first voxel budget selects exact closest boxes across rotated sources without changing their size',()=>{
 const {nodes,source}=debugTree(1);for(const node of nodes)node.data={data:new Float32Array(brickSize**3*4).fill(1)};
 const sources=[{...source,id:'near',position:[0,0,0],rotation:[.2,.6,.1],scale:2},{...source,id:'far',position:[100,0,0]}],regions=sources.flatMap(s=>nodes.slice(1).map(page=>({source:s,page,bounds:page.bounds}))),eye=new THREE.Vector3(-2.3,.13,.17),budget=37;
 const selected=nearestVoxelCells(regions,eye,budget,.05),all=regions.flatMap(region=>{const local=eye.clone().sub(new THREE.Vector3(...region.source.position)).applyQuaternion(new THREE.Quaternion().setFromEuler(new THREE.Euler(...region.source.rotation)).invert()).divideScalar(region.source.scale);return occupiedCells(region.page,.05).map(c=>Math.hypot(...c.center.map((n,i)=>Math.max(Math.abs(local.getComponent(i)-n)-c.size[i]/2,0)))*region.source.scale);}).sort((a,b)=>a-b);
 assert.equal(selected.length,budget);assert.ok(selected.every(c=>c.region.source.id==='near'));selected.forEach((c,i)=>assert.ok(Math.abs(c.distance-all[i])<1e-10));
 assert.deepEqual(nearestVoxelCells(regions,eye,10,.05),selected.slice(0,10));assert.equal(new Set(selected.map(c=>c.region.source.id+':'+c.region.page.id+':'+c.index)).size,budget);
 const v=debugView(false),debug=createVoxelDebug(37);try{const stats=debug.update(v,[{source,root:0}],nodes,()=>true,.05,50000,{width:320,height:240,errorPixels:.001,maxLevel:1},eye);assert.equal(stats.drawn,37);assert.equal(stats.eligible,32768);assert.equal(stats.coarsened,false);assert.equal(stats.limited,true);assert.equal(stats.nearestFirst,true);assert.equal(stats.maxLevel,1);assert.equal(stats.errorPixels,.001);}finally{debug.dispose();}
});

test('ray counts accept arbitrary positive GPU integers and depth defaults to unlimited',()=>{
 for(const steps of [1,7,33,177,257,1000])assert.equal(validateBackendSettings({...defaultBackendSettings,steps}).steps,steps);
 for(const steps of [0,-1,1.5,Infinity,2147483648])assert.throws(()=>validateBackendSettings({...defaultBackendSettings,steps}));
 assert.equal(defaultBackendSettings.maxLevel,null);assert.equal(validateBackendSettings({...defaultBackendSettings,maxLevel:0}).maxLevel,0);
 const layers=patchBackendSettings(defaultBackendSettings,{debugLayers:2|8|16});assert.equal(layers.debugLayers,26);assert.equal(patchBackendSettings(layers,{steps:257}).debugLayers,26);assert.equal(patchBackendSettings(layers,{debugMode:5}).debugLayers,4);
});


test('frozen screen culling excludes individual off-screen cells without changing selected voxel sizes',()=>{
 const {nodes,source}=debugTree(0),v=debugView();v.camera.position.set(0,0,0);v.camera.lookAt(1,0,0);v.camera.fov=30;v.camera.updateProjectionMatrix();v.camera.updateMatrixWorld();const debug=createVoxelDebug();
 try{const options={width:320,height:240,errorPixels:16},a=debug.update(v,[{source,root:0}],nodes,()=>true,.05,50000,options),b=debug.update(v,[{source,root:0}],nodes,()=>true,.05,50000,{...options,cull:true});assert.ok(b.drawn<a.drawn);assert.ok(b.culled>0);assert.equal(b.drawn+b.culled,a.drawn);assert.equal(b.coarsened,false);assert.equal(b.limited,false);assert.equal(b.maxLevel,a.maxLevel);}finally{debug.dispose();}
});

test('voxel visibility settings reject invalid opacity and nonboolean filters atomically',()=>{
 for(const patch of [{debugOpacity:-.1},{debugOpacity:1.1},{debugOpacity:NaN},{debugFirstHit:1},{debugCull:'yes'},{debugBackfaces:null}])assert.throws(()=>patchBackendSettings(defaultBackendSettings,patch));
 const settings=patchBackendSettings(defaultBackendSettings,{debugCull:true,debugBackfaces:false,debugFirstHit:true,debugOpacity:.25});assert.equal(settings.debugOpacity,.25);assert.equal(settings.debugFirstHit,true);
});
