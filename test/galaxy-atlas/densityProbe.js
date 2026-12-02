// @ts-check
import * as THREE from 'three';
import { createFieldResources } from './fieldResources.js';
import { fieldShader } from './fieldShader.js';

/** Read the actual GPU evaluator, packed to 24 bits without color conversion.
 * @param {THREE.WebGLRenderer} renderer @param {import('./field.js').Field} field
 * @param {import('./field.js').Vector[]} points @param {number} [footprint]
 * @param {{texture:THREE.Data3DTexture,bounds:{min:number[],max:number[]}}} [cache] */
export function probeDensity(renderer, field, points, footprint = 0, cache) {
    if (!points.length || points.length > 1024) throw Error('Density probes require 1–1024 positions.');
    const resources = createFieldResources(field);
    const positions = new Float32Array(points.length * 4);
    points.forEach((point, i) => positions.set(point, i * 4));
    const input = new THREE.DataTexture(positions, points.length, 1, THREE.RGBAFormat, THREE.FloatType); input.needsUpdate = true;
    const material = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false,
        uniforms: { ...resources.uniforms, positions: { value: input }, probeFootprint: { value: footprint },cache:{value:cache?.texture??resources.texture},cacheMin:{value:new THREE.Vector3(...(cache?.bounds.min??[0,0,0]))},cacheMax:{value:new THREE.Vector3(...(cache?.bounds.max??[1,1,1]))} },
        vertexShader: `void main(){gl_Position=vec4(position.xy,0.0,1.0);}`,
        fragmentShader: `precision highp float; precision highp sampler3D; ${cache?'uniform sampler3D cache;uniform vec3 cacheMin,cacheMax;':fieldShader}
            uniform sampler2D positions; uniform float probeFootprint;
            void main(){
                vec3 p=texelFetch(positions,ivec2(int(gl_FragCoord.x),0),0).xyz;
                // float32 rounds 16777215 + 0.5 up to 16777216. Clamp again so
                // saturated density packs as 0xffffff rather than overflowing red.
                float value=min(16777215.0,floor(clamp(${cache?'texture(cache,(p-cacheMin)/(cacheMax-cacheMin)).r':'proceduralDensity(p,probeFootprint)'},0.0,1.0)*16777215.0+0.5));
                gl_FragColor=vec4(floor(value/65536.0),floor(mod(value,65536.0)/256.0),mod(value,256.0),255.0)/255.0;
            }`
    });
    const geometry = new THREE.PlaneGeometry(2, 2), scene = new THREE.Scene();
    const quad = new THREE.Mesh(geometry, material); quad.frustumCulled = false; scene.add(quad);
    const target = new THREE.WebGLRenderTarget(points.length, 1, { depthBuffer: false });
    const pixels = new Uint8Array(points.length * 4), previous = renderer.getRenderTarget();
    try {
        renderer.setRenderTarget(target); renderer.render(scene, new THREE.Camera()); renderer.readRenderTargetPixels(target, 0, 0, points.length, 1, pixels);
        return points.map((_, i) => (pixels[i * 4] * 65536 + pixels[i * 4 + 1] * 256 + pixels[i * 4 + 2]) / 16777215);
    } finally { renderer.setRenderTarget(previous); resources.dispose(); input.dispose(); geometry.dispose(); material.dispose(); target.dispose(); }
}
