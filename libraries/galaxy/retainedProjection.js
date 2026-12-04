// @ts-check
import * as THREE from 'three';

/** @typedef {THREE.PerspectiveCamera|THREE.OrthographicCamera} Camera */
/** @param {Camera} camera */
export function captureProjection(camera){
    camera.updateMatrixWorld();
    return {orthographic:camera instanceof THREE.OrthographicCamera,projection:camera.projectionMatrix.elements.slice(),world:camera.matrixWorld.elements.slice()};
}

/** Map current normalized device coordinates into a retained image. A lens change
 * (including resizing) can be corrected exactly without knowing scene depth.
 * Camera motion cannot: preserve the existing navigation preview in that case.
 * @param {ReturnType<typeof captureProjection>|null} previous @param {Camera} camera
 * @returns {[number,number,number,number]} scale X/Y, offset X/Y */
export function retainedImageTransform(previous,camera){
    camera.updateMatrixWorld();
    if(!previous||previous.orthographic!==(camera instanceof THREE.OrthographicCamera)||
        previous.world.some((n,i)=>n!==camera.matrixWorld.elements[i]))return [1,1,0,0];
    const old=previous.projection,p=camera.projectionMatrix.elements,x=old[0]/p[0],y=old[5]/p[5];
    if(!Number.isFinite(x)||!Number.isFinite(y))return [1,1,0,0];
    return previous.orthographic?[x,y,old[12]-p[12]*x,old[13]-p[13]*y]:[x,y,p[8]*x-old[8],p[9]*y-old[9]];
}

// Newly exposed rays have no cached data yet. Discard them instead of smearing
// the texture's clamped edge across the new portion of the viewport.
export const retainedImageSampling=`uniform vec4 imageTransform;
vec2 retainedUV(vec2 screen){return (screen*imageTransform.xy+imageTransform.zw)*.5+.5;}`;
export const retainedImageClip=`vec2 uv=retainedUV(screen);if(any(lessThan(uv,vec2(0.)))||any(greaterThan(uv,vec2(1.))))discard;`;
