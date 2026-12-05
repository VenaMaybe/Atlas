// @ts-check
import { compileRecipeSampler } from './operators.js';
import { createSourceIndex, sourcePoint } from './spatial.js';
import { channelMode,channelPreviewValues } from './channelLayout.js';
/** Two border samples support cubic reconstruction across brick boundaries. */
export const brickInterior=16,brickBorder=2,brickSize=brickInterior+2*brickBorder;
/** RGBA offset of an interior voxel. @param {number} x @param {number} y @param {number} z */
export const brickOffset=(x,y,z)=>(x+brickBorder+brickSize*(y+brickBorder+brickSize*(z+brickBorder)))*4;
/** Immutable recipe revisions share their CPU acceleration structure across jobs. */
/** @type {WeakMap<import('./operators.js').Recipe,ReturnType<typeof createSourceIndex>>} */const worldIndices=new WeakMap();
/** Immutable worker generations reuse compiled bindings without per-voxel maps.
 * @type {WeakMap<import('./operators.js').Recipe,ReturnType<typeof compileRecipeSampler>>} */const samplers=new WeakMap();
/** @param {import('./operators.js').Recipe} recipe */
function sampler(recipe){let sample=samplers.get(recipe);if(!sample){sample=compileRecipeSampler(recipe);samplers.set(recipe,sample);}return sample;}
/** Independent trilinear reconstruction used by numerical acceptance diagnostics.
 * @param {ReturnType<typeof produceBrick>} brick @param {import('./spatial.js').Bounds} bounds @param {number[]} p */
export function sampleBrick(brick,bounds,p){const t=p.map((n,i)=>brickBorder+(n-bounds.min[i])/(bounds.max[i]-bounds.min[i])*brickInterior-.5),base=t.map(Math.floor),f=t.map((n,i)=>n-base[i]),result=[0,0,0];
    for(let z=0;z<2;z++)for(let y=0;y<2;y++)for(let x=0;x<2;x++){const corner=[x,y,z],q=base.map((n,i)=>Math.max(0,Math.min(brickSize-1,n+corner[i]))),weight=corner.reduce((w,n,i)=>w*(n?f[i]:1-f[i]),1),offset=(q[0]+brickSize*(q[1]+brickSize*q[2]))*4;for(let c=0;c<3;c++)result[c]+=brick.data[offset+c]*weight;}return result;}
/** Pure producer, run in a worker in the application. It does not depend on Three,
 * camera state, a voxel seed or a GPU resource. Footprints use local physical extent.
 * @param {import('./operators.js').Recipe} recipe @param {import('./spatial.js').Bounds} bounds */
export function produceBrick(recipe,bounds){
    const data=new Float32Array(brickSize**3*4),extent=bounds.max.map((n,i)=>n-bounds.min[i]),footprint=Math.max(...extent)/brickInterior;
    let world=worldIndices.get(recipe)??null;if(!world&&recipe.worldSources){world=createSourceIndex(recipe.worldSources);worldIndices.set(recipe,world);}
    const sample=sampler(recipe),worldSamplers=new Map(recipe.worldSources?.map(s=>[s,sampler(s.recipe)])),mass=[0,0,0],mean=[0,0,0],second=[0,0,0,0,0,0];let peak=0,positive=0;
    for(let z=0;z<brickSize;z++)for(let y=0;y<brickSize;y++)for(let x=0;x<brickSize;x++){
        const p=/** @type {[number,number,number]} */([x,y,z].map((n,i)=>bounds.min[i]+(n-brickBorder+.5)/brickInterior*extent[i]));
        let value;
        if(world){let stellar=0,emission=0,dust=0;for(const source of world.region({min:p,max:p})){const local=sourcePoint(source,p,true),v=/** @type {ReturnType<typeof compileRecipeSampler>} */(worldSamplers.get(source))(local,footprint/source.scale);stellar+=v.stellar;emission+=v.emission;dust+=v.dust;}value={stellar:channelMode(recipe)==='legacy'?Math.min(1,stellar):stellar,emission,dust};}
        else value=sample(p,footprint);
        const index=(x+brickSize*(y+brickSize*z))*4;
        data[index]=value.stellar;data[index+1]=value.emission;data[index+2]=value.dust;data[index+3]=value.stellar;
        if(!Number.isFinite(data[index])||!Number.isFinite(data[index+1])||!Number.isFinite(data[index+2]))throw Error('Galaxy channel coefficients exceed float32 storage range. Reduce source strength or calibration.');
        if(x<brickBorder||y<brickBorder||z<brickBorder||x>=brickBorder+brickInterior||y>=brickBorder+brickInterior||z>=brickBorder+brickInterior)continue;
        peak=Math.max(peak,value.stellar);mass[0]+=value.stellar;mass[1]+=value.emission;mass[2]+=value.dust;
        const preview=channelPreviewValues(recipe,[value.stellar,value.emission,value.dust]),weight=preview[0]+preview[1]+preview[2];positive+=weight;
        for(let i=0;i<3;i++){mean[i]+=p[i]*weight;second[i]+=p[i]*p[i]*weight;}
        second[3]+=p[0]*p[1]*weight;second[4]+=p[0]*p[2]*weight;second[5]+=p[1]*p[2]*weight;
    }
    const voxelVolume=extent.reduce((v,n)=>v*n,1)/brickInterior**3;
    const center=mean.map((n,i)=>positive?n/positive:(bounds.min[i]+bounds.max[i])/2);
    const covariance=second.map((n,i)=>positive?n/positive-(i<3?center[i]**2:i===3?center[0]*center[1]:i===4?center[0]*center[2]:center[1]*center[2]):0);
    return {data,mass:mass.map(n=>n*voxelVolume),center,covariance,peak,footprint};
}
