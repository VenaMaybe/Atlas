import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createViewNavigation} from '../libraries/interaction/tools/viewNavigation.js';

for(const perspective of [false,true])test(`framing fits a flat selection to the ${perspective?'perspective':'orthographic'} viewport and preserves its angle`,()=>{
    const camera=perspective?new THREE.PerspectiveCamera(50,2,.01,10000):new THREE.OrthographicCamera(-20,20,10,-10,.01,10000);
    camera.position.set(0,100,0);camera.up.set(0,0,-1);camera.lookAt(0,0,0);camera.updateMatrixWorld(true);
    const angle=camera.quaternion.clone(),target=new THREE.Vector3();let frames=0;
    const controls={target,update(){camera.lookAt(target);camera.updateMatrixWorld(true);},dispatchEvent(){},saveState(){},reset(){}};
    const navigation=createViewNavigation([{camera,controls,element:{clientWidth:1000,clientHeight:500},framed(){frames++;}}],{getGridScale:()=>1,setOrigin(){throw Error('Framing must preserve the editing origin');}});
    navigation.frameBounds([-10,-.1,-2],[10,.1,2]);
    assert.ok(camera.quaternion.angleTo(angle)<1e-7);assert.equal(frames,1);
    const points=[-10,10].flatMap(x=>[-.1,.1].flatMap(y=>[-2,2].map(z=>new THREE.Vector3(x,y,z).project(camera))));
    const coverage=Math.max(...points.map(p=>Math.max(Math.abs(p.x),Math.abs(p.y))));
    assert.ok(coverage>.8&&coverage<.9,`selection fills viewport with modest padding: ${coverage}`);
    assert.ok(points.every(p=>p.z>=-1&&p.z<=1),'all corners remain within clipping planes');
});
