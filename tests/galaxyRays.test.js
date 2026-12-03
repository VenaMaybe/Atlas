import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {cameraRay,rayIntervals,traceDebugRays} from '../libraries/galaxy/rayDebug.js';
import {createPageCache} from '../libraries/galaxy/pageCache.js';
import {templateGalaxy} from '../libraries/galaxy/definition.js';
const source=(z=0)=>({id:String(z),key:String(z),position:[0,0,z],rotation:[0,0,0],scale:1,bounds:{min:[-1,-1,-1],max:[1,1,1]}});
test('debug rays use exact pixel-centre perspective and orthographic projections, including zoom',()=>{
 for(const camera of [new THREE.PerspectiveCamera(53,1.6,.1,100),new THREE.OrthographicCamera(-4,4,2.5,-2.5,.1,100)]){
  camera.position.set(2,3,5);camera.lookAt(0,0,0);camera.zoom=1.7;camera.updateProjectionMatrix();camera.updateMatrixWorld();const view={camera,controls:{target:new THREE.Vector3()},element:{}};
  const x=123,y=234,width=800,height=500,ray=cameraRay(view,x,y,width,height),a=new THREE.Vector3((x+.5)/width*2-1,(y+.5)/height*2-1,-1).unproject(camera),b=new THREE.Vector3((x+.5)/width*2-1,(y+.5)/height*2-1,1).unproject(camera),expected=b.sub(a).normalize();assert.ok(ray.direction.distanceTo(expected)<1e-12);assert.ok(a.sub(ray.origin).cross(ray.direction).length()<1e-12);
 }
});
test('ray support intervals merge overlapping volumes and retain empty gaps',()=>{
 const ray={origin:new THREE.Vector3(0,0,10),direction:new THREE.Vector3(0,0,-1)};assert.deepEqual(rayIntervals(ray,[source(),source(5)],false),[{a:4,b:6},{a:9,b:11}]);assert.deepEqual(rayIntervals(ray,[source(),source(1),source(5)],false),[{a:4,b:6},{a:8,b:11}]);
 const behind={origin:new THREE.Vector3(),direction:new THREE.Vector3(0,0,-1)};assert.equal(rayIntervals(behind,[source(5)],false).length,0);assert.deepEqual(rayIntervals(behind,[source(5)],true),[{a:-6,b:-4}]);
});
test('ray diagrams retain real sample indices and bound marker work for very large counts',()=>{
 const camera=new THREE.OrthographicCamera(-.5,.5,.5,-.5,.1,100);camera.position.z=10;camera.updateMatrixWorld();const view={camera,controls:{target:new THREE.Vector3()},element:{}},rays=traceDebugRays(view,[source()],100,100,25,1000000);assert.equal(rays.length,25);assert.ok(rays.every(r=>r.steps===1000000&&r.stride===1250));assert.ok(rays.reduce((n,r)=>n+r.intervals.length*Math.ceil(r.steps/r.stride),0)<=20000);
});
test('subdivision can exceed the old level cap and stops at representable coordinate precision',()=>{
 const cache=createPageCache({workers:0,maxNodes:4096}),root=cache.register('precision',templateGalaxy(),{min:[-1,-1,-1],max:[1,1,1]});let node=root,depth=0;
 try{for(;depth<100;depth++){const first=cache.split(node);if(first<0)break;node=first+7;}assert.ok(depth>12&&depth<100);assert.equal(cache.split(node),-1);}finally{cache.dispose();}
});
