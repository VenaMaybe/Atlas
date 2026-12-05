import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createReferenceProjector,referenceRay} from '../libraries/galaxy/reference.js';
import {newComponent} from '../libraries/galaxy/authoring.js';
import {templateGalaxy} from '../libraries/galaxy/definition.js';
import {fieldBounds} from '../libraries/galaxy/field.js';
import {operatorBounds,compileRecipeSampler} from '../libraries/galaxy/operators.js';
import {cameraRay} from '../libraries/galaxy/rayDebug.js';
import {phenomenaFixture} from '../test/atlas-baseline/phenomena.js';

function source(recipe,id='s'){return {id,key:id,recipe,position:[0,0,0],rotation:[0,0,0],scale:1,bounds:operatorBounds(recipe,fieldBounds(recipe.field))};}
function gaussian(){const recipe=templateGalaxy(),c=newComponent('gaussian','g');c.parameters=[.2,.2,.2,0];c.textured=false;recipe.field.components=[c];recipe.field.irregularity=0;return recipe;}
const camera={origin:[0,0,3],basis:[1,0,0,0,1,0,0,0,1],lens:[1,1,0,0],orthographic:true};
function job(sources,patch={}){return {camera,sources,width:1,height:1,steps:1024,exposure:1,contours:true,...patch};}
const close=(a,b,tolerance=1e-7)=>assert.ok(Math.abs(a-b)<tolerance,`${a} != ${b}`);

test('procedural projection finds a smooth analytic Gaussian maximum and integrates without voxels',()=>{
 const s=source(gaussian()),j=job([s]),v=createReferenceProjector(j).pixel(0,0);
 close(v[0],Math.sqrt(2*Math.PI)*.2*(1-5.7330314376e-7));close(v[3],1,1e-6);assert.deepEqual(v.slice(1,3),[0,0]);
 const low=createReferenceProjector(job([s],{steps:32})).pixel(0,0),raw=createReferenceProjector(job([s],{steps:32,contours:false})).pixel(0,0);
 assert.ok(Math.abs(low[3]-1)<Math.abs(raw[3]-1)*.01);close(low[0],raw[0]);
 const exposed=createReferenceProjector(job([s],{exposure:3})).pixel(0,0);close(exposed[0],v[0]*3);close(exposed[3],v[3]);
 assert.deepEqual(createReferenceProjector(job([s],{camera:{...camera,origin:[10,10,3]}})).pixel(0,0),[0,0,0,0]);
});

test('direct camera rays match the production camera conventions including shifted lenses and interior views',()=>{
 for(const ortho of [true,false])for(const position of [[2,3,4],[-3,-2,1],[0,0,0]]){
  const c=ortho?new THREE.OrthographicCamera(-2,3,2,-1,.01,100):new THREE.PerspectiveCamera(53,1.3,.01,100);c.position.fromArray(position);c.lookAt(0,0,-1);if(!ortho)c.setViewOffset(400,300,25,15,320,240);c.updateProjectionMatrix();c.updateMatrixWorld();const p=c.projectionMatrix.elements,spec={origin:c.position.toArray(),basis:new THREE.Matrix3().setFromMatrix4(c.matrixWorld).elements,lens:[1/p[0],1/p[5],p[ortho?12:8],p[ortho?13:9]],orthographic:ortho};
  for(const [x,y] of [[0,0],[4,3],[8,6]]){const a=referenceRay(spec,x,y,9,7),b=cameraRay({camera:c},x,y,9,7);a.origin.forEach((n,i)=>close(n,b.origin.getComponent(i)));a.direction.forEach((n,i)=>close(n,b.direction.getComponent(i)));}
 }
});

test('overlapping direct sources preserve legacy clamping and normalized/calibrated preview channels',()=>{
 const legacy=gaussian();legacy.field.components[0].density=4;
 const normalized=gaussian();normalized.version=3;normalized.field.components[0].density=2;normalized.channels={version:1,mode:'normalized',bindings:[{componentId:'g',weights:{stellar:1,emission:.5,dust:.25}}]};
 const calibrated=structuredClone(normalized);calibrated.channels={...calibrated.channels,mode:'calibrated',calibration:{stellar:3,emission:.2,dust:7}};
 const n=createReferenceProjector(job([source(normalized)])).pixel(0,0),c=createReferenceProjector(job([source(calibrated)])).pixel(0,0);n.forEach((v,i)=>close(v,c[i]));
 const l=createReferenceProjector(job([source(legacy)])).pixel(0,0),mixed=createReferenceProjector(job([source(legacy),source(legacy,'l2'),source(normalized,'n')])).pixel(0,0);assert.ok(mixed[0]>l[0]+n[0]&&mixed[0]<2*l[0]+n[0],'legacy tails add before their spatial clamp');close(mixed[3],3,2e-6);close(mixed[1],n[1]);close(mixed[2],n[2]);
});

test('direct reference includes grouped geometry, local masks and root paint from the canonical sampler',()=>{
 const r=phenomenaFixture();r.groups=[{id:'frame',parentId:null,center:[0,.1,0],rotation:[.2,0,0],scale:[1,2,1]}];r.field.components[0].groupId='frame';r.operators=[{id:'mask',owner:'gas',frame:'component',channel:'emission',kind:'mask',position:[0,0,0],radius:.25,amount:.6,seed:1,frequency:8,octaves:3,roughness:.5,referenceLength:1}];r.field.edits=[{x:0,y:0,z:0,radius:.15,amount:.4}];
 const s=source(r),steps=256,j=job([s],{steps,contours:false}),v=createReferenceProjector(j).pixel(0,0),sample=compileRecipeSampler(r),lo=s.bounds.min[2],hi=s.bounds.max[2],ds=(hi-lo)/steps,expected=[0,0,0,0];
 for(let i=0;i<steps;i++){const c=sample([0,0,hi-(i+.5)*ds]);expected[0]+=c.stellar*ds;expected[1]+=c.emission*ds;expected[2]+=c.dust*ds;expected[3]=Math.max(expected[3],c.stellar);}v.forEach((n,i)=>close(n,expected[i]));assert.ok(v[0]>0&&v[1]>0&&v[2]>0);
});
