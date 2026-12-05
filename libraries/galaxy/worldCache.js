// @ts-check
import { transformedBounds, sourcePoint } from './spatial.js';
import {channelCohort,channelMode} from './channelLayout.js';
/** Cache an actual shared world field when screen contributor lists become crowded.
 * Contributors keep independent intrinsic recipes; this derived producer composes
 * them at spatial samples before filtering, channel integration or material mapping.
 * World coordinates are normalized by the host's physical integration unit.
 * @param {import('./spatial.js').Source[]} sources @param {number} unit
 * @param {number[]} [center] @param {string} [id] @param {(key:string)=>string|number} [keyId] */
export function worldCacheSource(sources,unit,center=[0,0,0],id='world-field',keyId=key=>key){
    if(!sources.length||sources.some(s=>channelCohort(s.recipe)!==channelCohort(sources[0].recipe)))throw Error('World pages require matching channel semantics and preview calibration.');
    const recipes=new Map(),ordered=[...sources].sort((a,b)=>a.id.localeCompare(b.id));
    const normalized=ordered.map(s=>{if(!recipes.has(s.key))recipes.set(s.key,s.recipe);return {...s,recipe:recipes.get(s.key),position:/** @type {[number,number,number]} */(s.position.map((n,i)=>(n-center[i])/unit)),scale:s.scale/unit};});
    const boxes=normalized.map(s=>transformedBounds(s.bounds,p=>sourcePoint(s,p))),bounds={min:[0,1,2].map(i=>Math.min(...boxes.map(b=>b.min[i]))),max:[0,1,2].map(i=>Math.max(...boxes.map(b=>b.max[i])))};
    const keys=[...recipes.keys()],indices=new Map(keys.map((key,i)=>[key,i])),key='world:'+JSON.stringify([unit,keys.map(keyId),normalized.map(s=>[s.id,indices.get(s.key),s.position,s.rotation,s.scale])]);
    return {id,key,position:/** @type {[number,number,number]} */([...center]),scale:unit,rotation:/** @type {[number,number,number]} */([0,0,0]),bounds,
        recipe:{field:{...sources[0].recipe.field,components:[],edits:[]},...(channelMode(sources[0].recipe)==='legacy'?{}:{channels:sources[0].recipe.channels}),worldSources:normalized}};
}
/** Stable spatial cells keep a distant outlier from stretching every nearby cache.
 * Different source scales use different dyadic cells; overlapping cells still sum
 * in the shared field. Crossing a cell boundary is a conservative cache change.
 * @param {import('./spatial.js').Source[]} sources @param {number} unit @param {(key:string)=>string|number} [keyId] */
export function worldCacheSources(sources,unit,keyId){
    /** @type {Map<string,{sources:import('./spatial.js').Source[],center:number[]}>} */const cells=new Map();
    for(const source of sources){const extent=Math.max(...source.bounds.max.map((n,i)=>(n-source.bounds.min[i])*source.scale)),size=2**Math.ceil(Math.log2(Math.max(extent*16,unit))),coordinate=source.position.map(n=>Math.floor(n/size+.5)),key=[size,...coordinate].join(':');
        const cohortKey=channelMode(source.recipe)==='legacy'?key:key+':'+channelCohort(source.recipe);
        if(!cells.has(cohortKey))cells.set(cohortKey,{sources:[],center:coordinate.map(n=>n*size)});cells.get(cohortKey)?.sources.push(source);}
    return [...cells].map(([id,cell])=>worldCacheSource(cell.sources,unit,cell.center,id,keyId));
}
/** Conservative old/new affected world support. Noise/paint stays intrinsic.
 * @param {import('./spatial.js').Source} before @param {import('./spatial.js').Source} after */
export function changedWorldRegion(before,after){const old=new Map(before.recipe.worldSources?.map(s=>[s.id,s])),next=new Map(after.recipe.worldSources?.map(s=>[s.id,s])),min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
    for(const [id,s] of [...old,...next]){const a=old.get(id),b=next.get(id);if(a&&b&&a.key===b.key&&a.scale===b.scale&&a.position.every((n,i)=>n===b.position[i])&&a.rotation.every((n,i)=>n===b.rotation[i]))continue;const box=transformedBounds(s.bounds,p=>sourcePoint(s,p));for(let i=0;i<3;i++){min[i]=Math.min(min[i],box.min[i]);max[i]=Math.max(max[i],box.max[i]);}}return {min,max};}
