import test from 'node:test';
import assert from 'node:assert/strict';
import {Vector3,PerspectiveCamera,OrthographicCamera,Quaternion,Euler} from 'three';
import {createParameterDrag,projectParameterAxis,createSpiralProfileController} from '../libraries/interaction/index.js';

test('parameter motion follows the displayed axis; perpendicular movement contributes zero',()=>{
 const drag=createParameterDrag({start:{clientX:10,clientY:20},initial:2,direction:[3,4],unitsPerPixel:.1,min:.001,max:10});
 assert.equal(drag.move({clientX:50,clientY:-10}),2);
 assert.ok(Math.abs(drag.move({clientX:40,clientY:60})-7)<1e-12);
 assert.equal(drag.move({clientX:400,clientY:600}),10);
 const channel=createParameterDrag({start:{clientX:0,clientY:0},initial:.5,direction:[0,-1],unitsPerPixel:1/65,min:0,max:1});
 assert.equal(channel.move({clientX:200,clientY:0}),.5);
 assert.equal(channel.move({clientX:200,clientY:-32.5}),1);
});

test('guide motion retains fine control without jumping when Shift changes mid-drag',()=>{
 const drag=createParameterDrag({start:{clientX:0,clientY:0},initial:1,direction:[1,0],unitsPerPixel:.1});
 assert.equal(drag.move({clientX:10,clientY:0}),2);
 assert.equal(drag.move({clientX:20,clientY:0,shiftKey:true}),2.1);
 assert.equal(drag.move({clientX:20,clientY:100}),2.1);
 assert.equal(drag.move({clientX:30,clientY:100}),3.1);
});

test('transformed dimension guides use real endpoints without end-on relocation',()=>{
 const camera=new PerspectiveCamera(50,1,.01,100);camera.position.set(12,10,14);camera.lookAt(0,0,0);camera.updateMatrixWorld();
 const origin=new Vector3(1,2,0),axis=new Vector3(2,0,0).applyQuaternion(new Quaternion().setFromEuler(new Euler(0,.7,.3))),size={width:600,height:600};
 const guide=projectParameterAxis({origin,axis,value:2,camera,size});assert.ok(guide);assert.equal(guide.degenerate,false);
 const drag=createParameterDrag({start:{clientX:guide.x,clientY:guide.y},initial:2,direction:guide.direction.toArray(),unitsPerPixel:guide.unitsPerPixel});
 assert.ok(Math.abs(drag.move({clientX:guide.x+guide.direction.x/guide.unitsPerPixel,clientY:guide.y+guide.direction.y/guide.unitsPerPixel})-3)<1e-10);
 const top=new OrthographicCamera(-5,5,5,-5,.1,100);top.position.set(0,20,0);top.up.set(0,0,-1);top.lookAt(0,0,0);top.updateMatrixWorld();
 const endOn=projectParameterAxis({origin:new Vector3(),axis:new Vector3(0,1,0),value:.5,camera:top,size});
 assert.ok(endOn.degenerate);assert.ok(Math.hypot(endOn.x-endOn.origin.x,endOn.y-endOn.origin.y)<.000001);
});


test('spiral profile arm count has a minimum of one',()=>{
 let parameters=[3,1.5,.1,.04];const profile=createSpiralProfileController({read:()=>parameters,preview:v=>{parameters=v;}}),arms=profile.parameter(0);
 assert.equal(profile.channels[0].min,1);arms.begin();arms.update(1);arms.commit();assert.equal(parameters[0],1);
 arms.begin();assert.throws(()=>arms.update(.5));assert.equal(parameters[0],1);assert.equal(arms.active,false);profile.dispose();
});


test('orbiting across the former short-axis threshold never relocates a dimension handle',()=>{
 const camera=new PerspectiveCamera(50,1,.01,100),origin=new Vector3(),axis=new Vector3(0,0,1),size={width:600,height:600};let previous=null;
 for(let i=0;i<=200;i++){
  const angle=-.2+i*.002;camera.position.set(Math.sin(angle)*10,0,Math.cos(angle)*10);camera.lookAt(origin);camera.updateMatrixWorld();
  const g=projectParameterAxis({origin,axis,value:2,camera,size}),expected=axis.clone().multiplyScalar(2).project(camera);
  assert.ok(Math.abs(g.x-(expected.x+1)*300)<1e-10);assert.ok(Math.abs(g.y-(1-expected.y)*300)<1e-10);
  if(previous)assert.ok(Math.hypot(g.x-previous.x,g.y-previous.y)<1,'continuous orbit projection');previous=g;
 }
});
