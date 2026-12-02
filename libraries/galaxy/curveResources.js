// @ts-check
import * as THREE from 'three';
import {curveSegments} from './curve.js';
import {transformPoint} from './field.js';
/** @param {number[]} values */
function texture(values){const count=Math.max(1,Math.ceil(values.length/4)),width=Math.ceil(Math.sqrt(count)),height=Math.ceil(count/width),data=new Float32Array(width*height*4);data.set(values);const t=new THREE.DataTexture(data,width,height,THREE.RGBAFormat,THREE.FloatType);t.needsUpdate=true;return t;}
/** Derived segment data and a conservative galaxy-space macrocell index. It never
 * truncates lists. Segment evaluation itself remains in the component-local frame.
 * @param {import('./field.js').Field} field @param {{min:number[],max:number[]}} bounds @param {number} [stride] */
export function createCurveResources(field,bounds,stride=1){
    const cells=Array.from({length:2048},()=>/** @type {number[]} */([])),values=/** @type {number[]} */([]);
    let count=0;
    field.components.forEach((c,component)=>{if(c.kind!=='curve'||!c.curve||!c.enabled)return;
        const original=curveSegments(c.curve);
        for(let j=0;j<original.length;j+=stride){
            let s=original[j];
            if(stride>1){
                const last=original[Math.min(original.length-1,j+stride-1)],direction=new THREE.Vector3(...last.b).sub(new THREE.Vector3(...s.a));if(direction.lengthSq()<1e-16)continue;direction.normalize();
                const across=new THREE.Vector3(...s.across).addScaledVector(direction,-direction.dot(new THREE.Vector3(...s.across))).normalize(),up=direction.clone().cross(across).normalize();
                const width=[s.width[0],last.width[1]],thickness=[s.thickness[0],last.thickness[1]],radius=5*Math.max(...width,...thickness);
                s={...s,b:last.b,across:/** @type {[number,number,number]} */(across.toArray()),up:/** @type {[number,number,number]} */(up.toArray()),width,thickness,strength:[s.strength[0],last.strength[1]],min:/** @type {[number,number,number]} */(s.a.map((n,k)=>Math.min(n,last.b[k])-radius)),max:/** @type {[number,number,number]} */(s.a.map((n,k)=>Math.max(n,last.b[k])+radius))};
            }
            const radius=5*Math.max(...s.width,...s.thickness);
            const index=count++;values.push(...s.a,s.width[0],...s.b,s.width[1],...s.across,s.thickness[0],...s.up,s.thickness[1],s.strength[0],s.strength[1],component,radius);
            const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
            for(const x of [s.min[0],s.max[0]])for(const y of [s.min[1],s.max[1]])for(const z of [s.min[2],s.max[2]]){const p=transformPoint([x,y,z],c);p.forEach((n,a)=>{min[a]=Math.min(min[a],n);max[a]=Math.max(max[a],n);});}
            const lo=min.map((v,a)=>Math.max(0,Math.min([15,7,15][a],Math.floor((v-bounds.min[a])/(bounds.max[a]-bounds.min[a])*[16,8,16][a]))));
            const hi=max.map((v,a)=>Math.max(0,Math.min([15,7,15][a],Math.floor((v-bounds.min[a])/(bounds.max[a]-bounds.min[a])*[16,8,16][a]))));
            for(let z=lo[2];z<=hi[2];z++)for(let y=lo[1];y<=hi[1];y++)for(let x=lo[0];x<=hi[0];x++)cells[x+16*(y+8*z)].push(index);
        }
    });
    const entries=/** @type {number[]} */([]),refs=/** @type {number[]} */([]),shared=new Map();
    for(const cell of cells){const key=cell.join(',');let offset=shared.get(key);if(offset===undefined){offset=refs.length/4;shared.set(key,offset);for(const ref of cell)refs.push(ref,0,0,0);}entries.push(offset,cell.length,0,0);}
    // Match the shader's fixed 64 × 32 cell addressing.
    const cellData=new Float32Array(entries),cellTexture=new THREE.DataTexture(cellData,64,32,THREE.RGBAFormat,THREE.FloatType);cellTexture.needsUpdate=true;
    const data=texture(values),indices=texture(refs);
    return {count,uniforms:{curveData:{value:data},curveCells:{value:cellTexture},curveIndices:{value:indices},curveDataSize:{value:new THREE.Vector2(data.image.width,data.image.height)},curveIndexSize:{value:new THREE.Vector2(indices.image.width,indices.image.height)}},
        bytes:cellData.byteLength+(data.image.data?.byteLength??0)+(indices.image.data?.byteLength??0),dispose(){data.dispose();indices.dispose();cellTexture.dispose();}};
}
