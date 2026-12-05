// @ts-check
import * as THREE from 'three';
import {channelMode,channelPreviewMetadata} from './channelLayout.js';
/** Normalize the intrinsic root in CPU doubles before uploading. This avoids
 * subtracting a large intrinsic offset from a tiny page coordinate in float32.
 * @param {import('./spatial.js').Source} source @param {import('./spatial.js').Bounds} domain
 * @param {number} root @param {THREE.Vector3} focus @param {number} unit @param {{camera:THREE.PerspectiveCamera|THREE.OrthographicCamera,width:number,height:number}} [view] */
export function sourceUniform(source,domain,root,focus,unit,view){const extent=domain.max.map((n,i)=>n-domain.min[i]),inverse=new THREE.Matrix4().compose(new THREE.Vector3(...source.position).sub(focus).divideScalar(unit),new THREE.Quaternion().setFromEuler(new THREE.Euler(...source.rotation)),new THREE.Vector3().setScalar(source.scale/unit)).invert();
    const matrix=new THREE.Matrix4().makeScale(.../** @type {[number,number,number]} */(extent.map(n=>1/n))).multiply(new THREE.Matrix4().makeTranslation(.../** @type {[number,number,number]} */(domain.min.map(n=>-n)))).multiply(inverse);
    let pixelRoot=Math.max(...extent)*source.scale/unit;if(view){const rotation=new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...source.rotation)),p=view.camera.projectionMatrix.elements,right=new THREE.Vector3().setFromMatrixColumn(view.camera.matrixWorld,0),up=new THREE.Vector3().setFromMatrixColumn(view.camera.matrixWorld,1);let x=0,y=0;for(let i=0;i<3;i++){const axis=new THREE.Vector3().setFromMatrixColumn(rotation,i),size=extent[i]*source.scale/unit;x+=Math.abs(axis.dot(right))*size;y+=Math.abs(axis.dot(up))*size;}pixelRoot=Math.max(x*Math.abs(p[0])*view.width,y*Math.abs(p[5])*view.height)/32*(view.camera instanceof THREE.OrthographicCamera?unit:1);}
    // Rows 4/5 retain the unit root box. Row 5.w is the semantic mode; the
    // previously unused row 6.xyz carries preview calibration logs, not extents.
    return [...matrix.elements,0,0,0,root,1,1,1,channelMode(source.recipe)==='legacy'?0:channelMode(source.recipe)==='normalized'?1:2,...channelPreviewMetadata(source.recipe),pixelRoot,...source.bounds.min.map((n,i)=>(n-domain.min[i])/extent[i]),0,...source.bounds.max.map((n,i)=>(n-domain.min[i])/extent[i]),0];}
