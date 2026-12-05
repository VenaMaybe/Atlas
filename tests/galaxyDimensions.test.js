import test from 'node:test';
import assert from 'node:assert/strict';
import {newComponent} from '../libraries/galaxy/authoring.js';
import {componentBounds,componentHeight,fieldBounds,readField,sampleComponent,sampleField,transformPoint} from '../libraries/galaxy/field.js';
import {templateGalaxy,readGalaxyDefinition} from '../libraries/galaxy/definition.js';
import {produceBrick,sampleBrick} from '../libraries/galaxy/producer.js';
import {readOperators,operatorBounds,sampleChannels} from '../libraries/galaxy/operators.js';
import {curveSegments} from '../libraries/galaxy/curve.js';

const field=c=>({...templateGalaxy().field,irregularity:0,components:[c],edits:[]});
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-10,`${a} != ${b}`);

test('disks scale their full radial profile and support beyond the old unit circle',()=>{
 for(const scale of [.00001,1,1000]){
  const c=newComponent('disk','disk');c.parameters=[4.93*scale,.11*scale,0,0];
  const p=[4.93*scale,0,0];close(sampleComponent(p,c),Math.exp(-1)*(.65+.175));
  assert.ok(componentBounds(c).max[0]>p[0]*4);assert.ok(sampleComponent([12*scale,0,0],c)>0);
  assert.equal(sampleComponent([5*c.parameters[0],0,0],c),0,'tail termination follows the scale length');
 }
});

test('wide rings and legacy Gaussian ellipsoids follow their own dimensions',()=>{
 const ring=newComponent('ring','ring');ring.parameters=[12,3,4,0];
 close(sampleComponent([12,0,0],ring),1);assert.ok(sampleComponent([20,0,0],ring)>0);assert.ok(componentBounds(ring).max[0]>27);
 const gaussian=newComponent('gaussian','gaussian');gaussian.parameters=[4,2,3,0];gaussian.envelope='legacy';
 close(sampleComponent([4,0,0],gaussian),Math.exp(-.5));assert.deepEqual(componentBounds(gaussian),{min:[-20,-10,-15],max:[20,10,15]});
 const thin=newComponent('disk','thin');thin.parameters[1]=.0001;assert.ok(componentHeight(thin)<.24,'the old minimum height does not enlarge a thin support box');
});

test('spiral extent is authored and normalized winding survives arbitrary outer radii',()=>{
 const c=newComponent('spiral','spiral');c.textured=false;c.radius=20;c.parameters=[2.5,2.4,1,3];
 const q=.5,angle=Math.log(q)*c.parameters[1],p=[q*c.radius*Math.cos(angle),0,q*c.radius*Math.sin(angle)];
 assert.ok(sampleComponent(p,c)>.1);assert.equal(sampleComponent([21,0,0],c),0);assert.equal(componentBounds(c).max[0],20);
 const larger={...c,radius:200,parameters:[2.5,2.4,10,30]};close(sampleComponent(p.map(n=>n*10),larger),sampleComponent(p,c));
 const recipe={...templateGalaxy(),field:field(c)},saved=readGalaxyDefinition(JSON.parse(JSON.stringify(recipe)));assert.equal(saved.field.components[0].radius,20);
});

test('support follows rotated displaced shapes without pinning their bounds to the origin',()=>{
 const c=newComponent('disk','disk');c.parameters=[4.93,.11,0,0];c.center=[100,-50,200];c.rotation=[.2,.3,.4];c.scale=[2,3,4];
 const f=field(c),bounds=fieldBounds(f),point=transformPoint([4.93,0,0],c);
 assert.ok(sampleField(f,point)>.1);assert.ok(point.every((n,i)=>n>bounds.min[i]&&n<bounds.max[i]));assert.ok(bounds.min[0]>0&&bounds.min[2]>0);
});

test('large transforms, curves, stamps and operation radii validate without artistic size ceilings',()=>{
 const curve=newComponent('curve','curve');curve.center=[100,-200,300];curve.scale=[1000,2000,3000];curve.curve.points[0].position=[20,30,40];curve.curve.points[0].width=25;curve.curve.points[0].thickness=12;
 const f=field(curve);f.edits=[{x:1000,y:-1000,z:1000,radius:40,amount:.5}];assert.doesNotThrow(()=>readField(f));
 const disk=newComponent('disk','disk');disk.parameters=[100,.000001,0,0];assert.doesNotThrow(()=>readField(field(disk)));
 const op={id:'op',owner:null,frame:'group',channel:'stellar',kind:'add',position:[0,0,0],radius:1e10,amount:.5,seed:1,frequency:8,octaves:3,roughness:.5,referenceLength:1e13};
 assert.doesNotThrow(()=>readOperators({operators:[op]},f));
 for(const value of [Infinity,NaN,-1,0]){const invalid=structuredClone(disk);invalid.parameters[0]=value;assert.throws(()=>readField(field(invalid)));}
 const invalid={...newComponent('spiral','bad'),radius:Infinity};assert.throws(()=>readField(field(invalid)));
});

test('short density curves are not discarded by an absolute chord-length threshold',()=>{
 const c=newComponent('curve','tiny');c.curve.points=[{position:[0,0,0],width:1e-9,thickness:1e-9,strength:1},{position:[2e-9,0,0],width:1e-9,thickness:1e-9,strength:1}];
 assert.doesNotThrow(()=>readField(field(c)));assert.ok(curveSegments(c.curve).length>0);assert.ok(sampleComponent([1e-9,0,0],c)>.99);
});

test('worker bricks and nested operator bounds retain density beyond the former crop',()=>{
 const c=newComponent('disk','disk');c.parameters=[4.93,.11,0,0];const recipe={...templateGalaxy(),field:field(c)},box={min:[4,-.1,-.1],max:[6,.1,.1]},brick=produceBrick(recipe,box);
 assert.ok(brick.mass[0]>0);assert.ok(sampleBrick(brick,box,[4.9375,.00625,.00625])[0]>.1);
 c.groupId='outer';recipe.groups=[{id:'outer',parentId:null,center:[100,0,0],rotation:[0,.3,0],scale:[2,1,3]}];
 const point=transformPoint([4.93,0,0],recipe.groups[0]),bounds=operatorBounds(recipe,fieldBounds(recipe.field));assert.ok(sampleChannels(recipe,point).stellar>.1);assert.ok(point.every((n,i)=>n>bounds.min[i]&&n<bounds.max[i]));
});
