import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {captureProjection,retainedImageTransform} from '../libraries/galaxy/retainedProjection.js';

for(const orthographic of [false,true])test(`retained ${orthographic?'orthographic':'perspective'} image follows resized and offset lenses`,()=>{
 const camera=orthographic?new THREE.OrthographicCamera(-4,4,3,-3,.1,100):new THREE.PerspectiveCamera(50,4/3,.1,100);
 camera.position.set(2,3,10);camera.lookAt(0,0,0);camera.updateMatrixWorld();
 camera.setViewOffset(800,600,30,20,740,560);camera.updateProjectionMatrix();
 const previous=captureProjection(camera),oldCamera=camera.clone();oldCamera.updateMatrixWorld();
 for(const aspect of [.5,1,2,3]){
  camera.clearViewOffset();camera.zoom=1.2;
  if(orthographic){camera.left=-3*aspect;camera.right=3*aspect;}else camera.aspect=aspect;
  camera.setViewOffset(900,700,15,35,870,630);camera.updateProjectionMatrix();
  const [sx,sy,ox,oy]=retainedImageTransform(previous,camera);
  for(const point of [[0,0,0],[1,1,-2],[-2,.4,1]]){
   const current=new THREE.Vector3(...point).project(camera),old=new THREE.Vector3(...point).project(oldCamera);
   assert.ok(Math.abs(current.x*sx+ox-old.x)<1e-12);
   assert.ok(Math.abs(current.y*sy+oy-old.y)<1e-12);
  }
 }
 assert.deepEqual(previous,captureProjection(oldCamera),'snapshot is independent of later camera edits');
 assert.deepEqual(retainedImageTransform(captureProjection(camera),camera),[1,1,0,0]);
 camera.position.x+=1;camera.updateMatrixWorld();
 assert.deepEqual(retainedImageTransform(previous,camera),[1,1,0,0],'camera translation needs depth and keeps the existing motion preview');
 assert.deepEqual(retainedImageTransform(null,camera),[1,1,0,0]);
 const other=orthographic?new THREE.PerspectiveCamera():new THREE.OrthographicCamera();
 assert.deepEqual(retainedImageTransform(previous,other),[1,1,0,0]);
});
