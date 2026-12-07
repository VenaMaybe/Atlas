// @ts-check
import { fieldBounds } from './field.js';
import { operatorBounds } from './operators.js';
import { channelMode } from './channelLayout.js';
/** Stable dyadic domains allow unchanged pages to survive local recipe edits.
 * Domain growth is explicit, rather than rescaling every voxel after a small edit.
 * @param {import('./spatial.js').Bounds} support */
export function cacheDomain(support){const min=[],max=[];for(let i=0;i<3;i++){let size=2**Math.ceil(Math.log2(Math.max(support.max[i]-support.min[i],1e-15))),center=Math.round((support.min[i]+support.max[i])/size)*size/2;
        while(center-size/2>support.min[i]||center+size/2<support.max[i]){size*=2;center=Math.round((support.min[i]+support.max[i])/size)*size/2;}
        min.push(center-size/2);max.push(center+size/2);}return {min,max};}
/** @param {import('./operators.js').Recipe} before @param {import('./operators.js').Recipe} after */
export function changedRegion(before,after){
    const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
    /** @param {import('./spatial.js').Bounds} box */const include=box=>{for(let i=0;i<3;i++){min[i]=Math.min(min[i],box.min[i]);max[i]=Math.max(max[i],box.max[i]);}};
    const full=()=>{include(operatorBounds(before,fieldBounds(before.field)));include(operatorBounds(after,fieldBounds(after.field)));return {min,max};};
    /** @param {import('./operators.js').Recipe} r */const global=r=>[r.sceneSources,r.groups,r.field.seed,r.field.irregularity,r.field.detail,r.emissivity,channelMode(r),r.channels?.mode==='calibrated'?r.channels.calibration:null];
    /** @param {import('./operators.js').Recipe} r @param {string} id */const binding=(r,id)=>r.channels&&r.channels.mode!=='legacy'?r.channels.bindings.find(b=>b.componentId===id)?.weights:null;
    if(JSON.stringify(global(before))!==JSON.stringify(global(after)))return full();
    for(const recipe of [before,after])for(const c of recipe.field.components){const comparison=recipe===before?after:before,other=comparison.field.components.find(o=>o.id===c.id);if(JSON.stringify(c)!==JSON.stringify(other)||JSON.stringify(binding(recipe,c.id))!==JSON.stringify(binding(comparison,c.id))){
        const field={...recipe.field,components:[c],edits:[]};include(operatorBounds({...recipe,field,operators:recipe.operators?.filter(op=>op.owner===c.id||op.kind==='warp')},fieldBounds(field)));}}
    for(const recipe of [before,after]){
        const other=recipe===before?after:before;
        for(let i=0;i<recipe.field.edits.length;i++){const b=recipe.field.edits[i];if(JSON.stringify(b)!==JSON.stringify(other.field.edits[i]))include({min:[b.x-b.radius,b.y-b.radius,b.z-b.radius],max:[b.x+b.radius,b.y+b.radius,b.z+b.radius]});}
        for(let i=0;i<(recipe.operators?.length??0);i++){const op=/** @type {NonNullable<typeof recipe.operators>[number]} */(recipe.operators?.[i]);if(JSON.stringify(op)===JSON.stringify(other.operators?.[i]))continue;
            const components=recipe.field.components.filter(c=>c.id===op.owner),field={...recipe.field,components,edits:[]};
            include(operatorBounds({...recipe,field,operators:[op]}, {min:[Infinity,Infinity,Infinity],max:[-Infinity,-Infinity,-Infinity]}));}
    }
    return {min,max};
}
