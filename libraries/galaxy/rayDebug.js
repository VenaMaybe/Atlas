// @ts-check
import * as THREE from 'three';
import {sourcePoint} from './spatial.js';
/** The same pixel-centre camera ray used by sparseShader.js, in host world units.
 * @param {import('./planner.js').View} view @param {number} x @param {number} y @param {number} width @param {number} height */
export function cameraRay(view,x,y,width,height){view.camera.updateMatrixWorld();const p=view.camera.projectionMatrix.elements,sx=(x+.5)/width*2-1,sy=(y+.5)/height*2-1,origin=view.camera.position.clone();
    if(view.camera instanceof THREE.OrthographicCamera){const offset=new THREE.Vector3((sx-p[12])/p[0],(sy-p[13])/p[5],0).applyMatrix3(new THREE.Matrix3().setFromMatrix4(view.camera.matrixWorld));return {origin:origin.add(offset),direction:new THREE.Vector3(0,0,-1).transformDirection(view.camera.matrixWorld)};}
    return {origin,direction:new THREE.Vector3((sx+p[8])/p[0],(sy+p[9])/p[5],-1).transformDirection(view.camera.matrixWorld)};}
/** Full occupied support intervals, merged exactly as in the atlas ray marcher.
 * @param {{origin:THREE.Vector3,direction:THREE.Vector3}} ray @param {import('./spatial.js').Source[]} sources @param {boolean} orthographic */
export function rayIntervals(ray,sources,orthographic){const ranges=[];
    for(const source of sources){const origin=sourcePoint(source,/** @type {[number,number,number]} */(ray.origin.toArray()),true),next=sourcePoint(source,/** @type {[number,number,number]} */(ray.origin.clone().add(ray.direction).toArray()),true),direction=next.map((n,i)=>n-origin[i]);let a=orthographic?-Infinity:0,b=Infinity;
        for(let axis=0;axis<3;axis++){if(Math.abs(direction[axis])<1e-30){if(origin[axis]<source.bounds.min[axis]||origin[axis]>source.bounds.max[axis]){a=1;b=0;break;}}
            else{const lo=(source.bounds.min[axis]-origin[axis])/direction[axis],hi=(source.bounds.max[axis]-origin[axis])/direction[axis];a=Math.max(a,Math.min(lo,hi));b=Math.min(b,Math.max(lo,hi));}}
        if(b>a&&Number.isFinite(a)&&Number.isFinite(b))ranges.push({a,b});}
    ranges.sort((a,b)=>a.a-b.a);
    /** @type {{a:number,b:number}[]} */const merged=[];
    for(const range of ranges){const last=merged.at(-1);if(last&&range.a<=last.b)last.b=Math.max(last.b,range.b);else merged.push({...range});}return merged;}
/** Sparse exact render rays; markers use real sample indices, never invented spacing.
 * @param {import('./planner.js').View} view @param {import('./spatial.js').Source[]} sources @param {number} width @param {number} height @param {number} count @param {number} steps */
export function traceDebugRays(view,sources,width,height,count,steps){const cols=Math.max(1,Math.ceil(Math.sqrt(count*width/height))),rows=Math.ceil(count/cols),seen=new Set(),result=[];
    for(let i=0;i<count;i++){const x=Math.min(width-1,Math.floor((i%cols+.5)/cols*width)),y=Math.min(height-1,Math.floor((Math.floor(i/cols)+.5)/rows*height)),key=x+':'+y;if(seen.has(key))continue;seen.add(key);
        const ray=cameraRay(view,x,y,width,height),intervals=rayIntervals(ray,sources,view.camera instanceof THREE.OrthographicCamera),markers=Math.max(1,Math.floor(20000/count/Math.max(1,intervals.length))),stride=Math.max(1,Math.ceil(steps/markers));
        result.push({...ray,x,y,intervals,stride,steps});}return result;}
export function createRayDebug(){const scene=new THREE.Scene(),origin=new THREE.Vector3(),lineMaterial=new THREE.LineBasicMaterial({vertexColors:true,depthTest:false,transparent:true,opacity:.8}),pointMaterial=new THREE.PointsMaterial({color:'#fff4b0',size:3,sizeAttenuation:false,depthTest:false,transparent:true,opacity:.9});
    let lines=new THREE.LineSegments(new THREE.BufferGeometry(),lineMaterial),points=new THREE.Points(new THREE.BufferGeometry(),pointMaterial),key='';lines.frustumCulled=points.frustumCulled=false;scene.add(lines,points);
    let stats={rays:0,intervals:0,markers:0,steps:0,markerStride:1};
    /** @param {import('./planner.js').View} view @param {import('./spatial.js').Source[]} sources @param {number} width @param {number} height @param {number} count @param {number} steps */
    function update(view,sources,width,height,count,steps){view.camera.updateMatrixWorld();const next=JSON.stringify([view.camera.matrixWorld.elements,view.camera.projectionMatrix.elements,width,height,count,steps,sources.map(s=>[s.id,s.key,s.position,s.rotation,s.scale,s.bounds])]);if(next===key)return stats;key=next;
        origin.copy(view.controls.target);const rays=traceDebugRays(view,sources,width,height,count,steps);const vertices=/** @type {number[]} */([]),colors=/** @type {number[]} */([]),dots=/** @type {number[]} */([]);let intervals=0,stride=1;
        /** @param {THREE.Vector3} a @param {THREE.Vector3} b @param {number[]} color */
        function line(a,b,color){vertices.push(...a.clone().sub(origin).toArray(),...b.clone().sub(origin).toArray());colors.push(...color,...color);}
        for(const ray of rays){stride=Math.max(stride,ray.stride);for(const range of ray.intervals){intervals++;const begin=ray.origin.clone().addScaledVector(ray.direction,range.a),end=ray.origin.clone().addScaledVector(ray.direction,range.b);line(ray.origin,begin,[.15,.4,.6]);line(begin,end,[1,.5,.08]);
                for(let i=0;i<steps;i+=ray.stride)dots.push(...ray.origin.clone().addScaledVector(ray.direction,range.a+(i+.5)*(range.b-range.a)/steps).sub(origin).toArray());}}
        lines.geometry.dispose();points.geometry.dispose();lines.geometry=new THREE.BufferGeometry();lines.geometry.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));lines.geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));points.geometry=new THREE.BufferGeometry();points.geometry.setAttribute('position',new THREE.Float32BufferAttribute(dots,3));
        stats={rays:rays.length,intervals,markers:dots.length/3,steps,markerStride:stride};return stats;}
    /** @param {THREE.WebGLRenderer} renderer @param {import('./planner.js').View} view */
    function draw(renderer,view){const camera=view.camera.clone();camera.position.sub(view.controls.target);camera.near=Math.max(1e-12,view.camera.position.distanceTo(view.controls.target)*1e-8);camera.far=Math.max(view.camera.far,1e15);if(camera instanceof THREE.OrthographicCamera)camera.near=-camera.far;camera.updateProjectionMatrix();camera.updateMatrixWorld();scene.position.copy(origin).sub(view.controls.target);renderer.render(scene,camera);}
    return {update,draw,dispose(){lines.geometry.dispose();points.geometry.dispose();lineMaterial.dispose();pointMaterial.dispose();}};
}
