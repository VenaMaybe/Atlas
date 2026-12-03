// @ts-check
import * as THREE from 'three';
import { sourcePoint } from './spatial.js';
/** Camera footprint in source coordinates. Orthographic detail depends on zoom,
 * not eye distance. Perspective uses distance to the box, not orbit target.
 * @param {import('./planner.js').View} view @param {import('./spatial.js').Source} source
 * @param {number} width @param {number} height */
export function createLodMetric(view,source,width,height){const eye=sourcePoint(source,/** @type {[number,number,number]} */(view.camera.position.toArray()),true),p=view.camera.projectionMatrix.elements;
    view.camera.updateMatrixWorld();const rotation=new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...source.rotation)),right=new THREE.Vector3().setFromMatrixColumn(view.camera.matrixWorld,0),up=new THREE.Vector3().setFromMatrixColumn(view.camera.matrixWorld,1);const weights=[0,1,2].map(i=>{const axis=new THREE.Vector3().setFromMatrixColumn(rotation,i);return [Math.abs(axis.dot(right))*Math.abs(p[0])*width/2,Math.abs(axis.dot(up))*Math.abs(p[5])*height/2];});
    /** @param {import('./spatial.js').Bounds} bounds */
    return bounds=>{const extent=bounds.max.map((n,i)=>n-bounds.min[i]),voxel=Math.max(...[0,1].map(a=>extent.reduce((sum,n,i)=>sum+n*weights[i][a],0)))/16;
        if(view.camera instanceof THREE.OrthographicCamera)return voxel*source.scale;
        const distance=Math.hypot(...eye.map((n,i)=>Math.max(bounds.min[i]-n,0,n-bounds.max[i])));
        return distance>0?voxel/distance:Infinity;};}
