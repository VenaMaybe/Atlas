// @ts-check
import * as THREE from 'three';
import {axesForPlane} from '../planes.js';
/** @template {import('./types.js').ToolView} V
 * @param {V[]} views
 * @param {{getGridScale:()=>number,setOrigin:(position:import('./types.js').Position)=>void}} adapter */
export function createViewNavigation(views,adapter){
    /** Keep the viewing angle and zoom when moving to another editing origin.
     * @param {import('./types.js').Position} position @param {number} [scaleRatio]
     */
    function focusAt(position, scaleRatio = 1) {
        adapter.setOrigin(position);
        for (const { camera, controls, plane } of views) {
            const offset = camera.position.clone().sub(controls.target).multiplyScalar(scaleRatio);
            if ("top" in camera && !camera.userData.freeOrbit) offset[axesForPlane(plane).normal] = (camera.userData.reverse ? -1 : 1) * 50 * adapter.getGridScale();
            controls.target.set(position.x, position.y, position.z);
            camera.position.copy(controls.target).add(offset);
            if ("top" in camera) {
                camera.top *= scaleRatio;
                camera.bottom *= scaleRatio;
                camera.left *= scaleRatio;
                camera.right *= scaleRatio;
                camera.userData.viewHeight = 20 * adapter.getGridScale();
                camera.updateProjectionMatrix();
            }
            controls.update();
            controls.saveState();
        }
    }

    function reset() {
        // Editors may replace/rebind their cameras while resetting. Iterate a snapshot.
        for (const view of [...views]) {
            if (view.reset) view.reset();
            else view.controls.reset();
        }
    }

    /** Fit an explicit physical support without changing existing focus/reset semantics.
     * @param {number[]} min @param {number[]} max */
    function frameBounds(min,max) {
        const center = new THREE.Vector3(...min.map((n,i) => (n+max[i])/2));
        const radius = Math.hypot(...min.map((n,i) => max[i]-n))/2;
        // Framing is camera navigation only. Each editor remembers the fitted span
        // for Space; Home still uses the unchanged editing frame and grid scale.
        for (const {camera,controls,element,framed} of views) {
            if (radius===0) {
                camera.position.add(center.clone().sub(controls.target));
                controls.target.copy(center);
                framed?.();
                controls.update();controls.dispatchEvent({type:'end'});
                continue;
            }
            const direction = camera.position.clone().sub(controls.target).normalize();
            if (!direction.lengthSq()) direction.set(0,1,0);
            controls.target.copy(center);
            const aspect = Math.max(0.01,element.clientWidth/Math.max(1,element.clientHeight));
            camera.updateMatrixWorld(true);
            const inverseRotation=camera.quaternion.clone().invert();
            const corners=[min[0],max[0]].flatMap(x=>[min[1],max[1]].flatMap(y=>[min[2],max[2]].map(z=>new THREE.Vector3(x,y,z).sub(center).applyQuaternion(inverseRotation))));
            if (camera instanceof THREE.OrthographicCamera) {
                const height = Math.max(...corners.map(p=>Math.max(Math.abs(p.y),Math.abs(p.x)/aspect)))*2.4 || radius*2.4;
                camera.zoom=1; camera.top=height/2;camera.bottom=-height/2;
                camera.left=-height*aspect/2;camera.right=-camera.left;camera.userData.viewHeight=height;
                camera.position.copy(center).addScaledVector(direction,radius*3);
            } else {
                const halfFov=Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov/2))/camera.zoom);
                const tan=Math.tan(halfFov);
                const distance=Math.max(...corners.map(p=>p.z+Math.max(camera.near*1.2,Math.abs(p.y)/tan*1.2,Math.abs(p.x)/(tan*aspect)*1.2)),radius*.01+camera.near);
                camera.position.copy(center).addScaledVector(direction,distance);
            }
            camera.updateProjectionMatrix();controls.update();framed?.();controls.dispatchEvent({type:'end'});
        }
    }

    return {focusAt,reset,frameBounds};
}
