import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { zoomOrthographicAtPointer } from '../scripts/orthographicZoom.js';
import { createFloorPointer } from '../scripts/floorPointer.js';

test('repeated pointer zoom stays anchored across extreme clipping ranges and frame updates', () => {
    const pointer = new THREE.Vector2(0.53, -0.27);
    const floor = createFloorPointer(), origin = new THREE.Vector3();
    for (const far of [100, 1e15, 1e30]) {
        const camera = new THREE.OrthographicCamera(-10,10,10,-10,1e-24,far);
        camera.position.set(0,50,0);camera.up.set(0,0,-1);camera.lookAt(origin);
        const controls = new OrbitControls(camera,null);
        controls.enableRotate=false;
        for (let i=0;i<190;i++) {
            const before=floor.intersect(camera,pointer,origin,new THREE.Vector3());
            zoomOrthographicAtPointer(camera,controls.target,pointer,camera.zoom*1.108);
            // The map updates controls and reorients its top-down camera each frame.
            for(let frame=0;frame<3;frame++){controls.update();camera.lookAt(controls.target);}
            const after=floor.intersect(camera,pointer,origin,new THREE.Vector3());
            const pixelSize=(camera.top-camera.bottom)/camera.zoom/700;
            assert.ok(before.distanceTo(after)/pixelSize<0.001,`pointer drift at far=${far}, zoom=${camera.zoom}`);
            assert.ok(Math.abs(camera.position.y-50)<1e-10,'zoom must not displace camera depth');
            assert.ok(Math.abs(controls.target.y)<1e-10,'zoom must not displace target depth');
        }
    }
});

test('zooming out and back in preserves an off-center orthographic pointer anchor', () => {
    const camera=new THREE.OrthographicCamera(-10,10,10,-10,0.1,1e25);
    camera.setViewOffset(1000,800,100,50,500,400);
    camera.position.set(2,30,3);camera.up.set(0,0,-1);camera.lookAt(2,0,3);
    camera.updateMatrixWorld();
    const target=new THREE.Vector3(2,0,3),pointer=new THREE.Vector2(-0.6,0.4),start=camera.position.clone();
    zoomOrthographicAtPointer(camera,target,pointer,4);
    zoomOrthographicAtPointer(camera,target,pointer,1);
    assert.ok(camera.position.distanceTo(start)<1e-12);
    assert.ok(target.distanceTo(new THREE.Vector3(2,0,3))<1e-12);
});
