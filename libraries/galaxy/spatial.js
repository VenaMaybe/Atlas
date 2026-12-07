// @ts-check
import { transformPoint } from './field.js';
/** @typedef {[number,number,number]} Vector */
/** @typedef {{min:number[],max:number[]}} Bounds */
/** @typedef {{id:string,position:Vector,rotation:Vector,scale:number,bounds:Bounds,sign?:number,recipe:import('./operators.js').Recipe,key:string}} Source */
/** @param {Source} source @param {Vector} point @param {boolean} [inverse] @returns {Vector} */
export function sourcePoint(source,point,inverse=false){return transformPoint(point,/** @type {import('./field.js').Component} */({center:source.position,rotation:source.rotation,scale:[source.scale,source.scale,source.scale]}),inverse);}
/** @param {Bounds} bounds @param {(point:Vector)=>Vector} transform */
export function transformedBounds(bounds,transform){const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
    for(const x of [bounds.min[0],bounds.max[0]])for(const y of [bounds.min[1],bounds.max[1]])for(const z of [bounds.min[2],bounds.max[2]]){
        const p=transform([x,y,z]);for(let i=0;i<3;i++){min[i]=Math.min(min[i],p[i]);max[i]=Math.max(max[i],p[i]);}}
    return {min,max};}
/** @param {Bounds} a @param {Bounds} b */
export const intersects=(a,b)=>a.min.every((n,i)=>n<=b.max[i]&&a.max[i]>=b.min[i]);
/** @param {Bounds} bounds @param {number} child */
export function childBounds(bounds,child){const center=bounds.min.map((n,i)=>(n+bounds.max[i])/2);return {min:bounds.min.map((n,i)=>child&(1<<i)?center[i]:n),max:bounds.max.map((n,i)=>child&(1<<i)?n:center[i])};}
/** Hierarchical world culling; never scans all recipes at every ray sample.
 * @param {Source[]} sources */
export function createSourceIndex(sources){
    const worldBounds=new Map(sources.map(s=>[s,transformedBounds(s.bounds,p=>sourcePoint(s,p))]));
    /** @typedef {{bounds:Bounds,entries:Source[],children:Node[]}} Node */
    /** @param {Source[]} entries @returns {Node} */
    function build(entries){const boxes=entries.map(s=>/** @type {Bounds} */(worldBounds.get(s))),bounds={min:[0,1,2].map(i=>Math.min(...boxes.map(b=>b.min[i]))),max:[0,1,2].map(i=>Math.max(...boxes.map(b=>b.max[i])))};
        if(entries.length<=8)return {bounds,entries,children:[]};const axis=bounds.max.map((n,i)=>n-bounds.min[i]).reduce((best,n,i,a)=>n>a[best]?i:best,0);
        const sorted=entries.slice().sort((a,b)=>a.position[axis]-b.position[axis]),half=sorted.length>>1;
        return {bounds,entries:[],children:[build(sorted.slice(0,half)),build(sorted.slice(half))]};}
    const root=sources.length?build(sources):null;
    return {
        /** @param {(bounds:Bounds)=>boolean} visible */
        query(visible){const result=/** @type {Source[]} */([]);let visited=0;
            /** @param {Node} node */
            function visit(node){visited++;if(!visible(node.bounds))return;for(const child of node.children)visit(child);for(const source of node.entries)if(visible(/** @type {Bounds} */(worldBounds.get(source))))result.push(source);}
            if(root)visit(root);return {sources:result,visited};},
        /** @param {Bounds} bounds */
        region(bounds){return this.query(b=>intersects(b,bounds)).sources;}
    };
}
