// @ts-check
import {curveSegments} from './curve.js';
/** Authoring outlines describe editable dimensions, not conservative sampling bounds.
 * These same paths appear during placement and after selection.
 * @typedef {{points:number[][],closed:boolean,opacity:number}} GuidePath
 * @param {import('./field.js').Component} component @returns {GuidePath[]} */
export function shapeGuides(component){
    const a=component.parameters;
    /** @param {number} x @param {number} z @param {boolean} [vertical] @returns {GuidePath} */
    const ellipse=(x,z,vertical=false)=>({points:Array.from({length:64},(_,i)=>{const angle=i/64*Math.PI*2;return vertical?[x*Math.cos(angle),z*Math.sin(angle),0]:[x*Math.cos(angle),0,z*Math.sin(angle)];}),closed:true,opacity:1});
    if(component.kind==='curve')return component.curve?curveSegments(component.curve).map(s=>({points:[s.a,s.b],closed:false,opacity:1})):[];
    if(component.kind==='gaussian')return [ellipse(a[0],a[2]),ellipse(a[0],a[1],true)];
    if(component.kind!=='spiral')return [ellipse(a[0],a[0])];
    const radius=component.radius??1,low=Math.floor(a[0]),f=a[0]-low,t=f*f*(3-2*f),paths=[ellipse(radius,radius)];
    for(const [count,opacity] of [[low,1-t],[low+1,t]]){
        if(opacity===0)continue;
        for(let arm=0;arm<count;arm++)paths.push({points:Array.from({length:64},(_,i)=>{const q=.07+i/63*.85,r=q*radius,angle=Math.log(q)*a[1]+arm/count*Math.PI*2;return [r*Math.cos(angle),0,r*Math.sin(angle)];}),closed:false,opacity});
    }
    return paths;
}
/** Nominal diameter in equation-local units, independent of almost invisible tails.
 * @param {import('./field.js').Component} component */
export function shapeGuideDiameter(component){
    const points=shapeGuides(component).flatMap(p=>p.points);
    return points.length?Math.max(...[0,1,2].map(i=>Math.max(...points.map(p=>p[i]))-Math.min(...points.map(p=>p[i])))):1;
}
