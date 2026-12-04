import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createCameraVisibility, withCameraRelativeCulling} from '../scripts/cameraVisibility.js';

test('kilometer markers at light-year coordinates survive changing camera ranges', () => {
    const camera = new THREE.PerspectiveCamera(75, 849/660, 3.3641563340620338e-18, 1.100033831908934e-11);
    camera.position.set(-3.315245764839239,1.8778915381360468,4.3165481145010745);
    camera.lookAt(-3.3152457648422655,1.877891538134832,4.3165481145002484);
    const marker = new THREE.Mesh(new THREE.SphereGeometry(1));
    marker.position.set(-3.3152457648421385,1.8778915381348316,4.316548114500378);
    marker.scale.setScalar(5e-14);marker.updateMatrixWorld();
    for (const far of [1.100033831908934e-11,4.598362373196241e-10,4.598361930460557e-10,4.5983642326861123e-10]) {
        camera.far=far;camera.updateProjectionMatrix();
        assert.equal(createCameraVisibility(camera).intersectsObject(marker),true);
    }
    marker.position.copy(camera.position).add(camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(-1e-9));
    marker.updateMatrixWorld();
    assert.equal(createCameraVisibility(camera).intersectsObject(marker),false,'behind-camera objects remain culled');
    marker.geometry.dispose();marker.material.dispose();
});

test('both camera types cull offscreen bounds and retain intersecting bounds', () => {
    for (const camera of [new THREE.PerspectiveCamera(60,1,.1,100),new THREE.OrthographicCamera(-5,5,5,-5,.1,100)]) {
        const marker=new THREE.Mesh(new THREE.SphereGeometry(1));
        marker.position.set(0,0,-10);marker.updateMatrixWorld();
        const visibility=createCameraVisibility(camera);
        assert.equal(visibility.intersectsObject(marker),true);
        marker.position.x=100;marker.updateMatrixWorld();assert.equal(visibility.intersectsObject(marker),false);
        marker.position.set(0,0,-200);marker.updateMatrixWorld();assert.equal(visibility.intersectsObject(marker),false);
        marker.geometry.dispose();marker.material.dispose();
    }
});

test('render culling restores flags and layers after errors without hiding children', () => {
    const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(60,1,.1,100);
    const parent=new THREE.Mesh(new THREE.SphereGeometry(1)),child=new THREE.Mesh(parent.geometry,parent.material);
    parent.position.set(100,0,-10);child.position.x=-100;parent.add(child);scene.add(parent);
    parent.layers.set(3);
    const uncullable=new THREE.Points(new THREE.BufferGeometry());uncullable.frustumCulled=false;scene.add(uncullable);
    assert.throws(()=>withCameraRelativeCulling(scene,camera,()=>{
        assert.equal(parent.layers.mask,0);assert.equal(parent.visible,true);
        assert.equal(child.layers.mask,1);assert.equal(child.frustumCulled,false);
        assert.equal(uncullable.frustumCulled,false);
        throw Error('render failed');
    }),/render failed/);
    assert.equal(parent.layers.mask,8);assert.equal(parent.frustumCulled,true);
    assert.equal(child.layers.mask,1);assert.equal(child.frustumCulled,true);
    assert.equal(uncullable.frustumCulled,false);
    parent.geometry.dispose();parent.material.dispose();uncullable.geometry.dispose();uncullable.material.dispose();
});
