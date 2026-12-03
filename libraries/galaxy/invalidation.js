// @ts-check
import { fieldBounds } from './field.js';
import { operatorBounds } from './operators.js';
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
    if(JSON.stringify([before.groups,before.field.seed,before.field.irregularity,before.field.detail,before.emissivity])!==JSON.stringify([after.groups,after.field.seed,after.field.irregularity,after.field.detail,after.emissivity]))return full();
    for(const recipe of [before,after])for(const c of recipe.field.components){const other=(recipe===before?after:before).field.components.find(o=>o.id===c.id);if(JSON.stringify(c)!==JSON.stringify(other)){
        const field={...recipe.field,components:[c],edits:[]};include(operatorBounds({...recipe,field,operators:recipe.operators?.filter(op=>op.owner===c.id)},fieldBounds(field)));}}
    for(const recipe of [before,after]){
        const other=recipe===before?after:before;
        for(let i=0;i<recipe.field.edits.length;i++){const b=recipe.field.edits[i];if(JSON.stringify(b)!==JSON.stringify(other.field.edits[i]))include({min:[b.x-b.radius,b.y-b.radius,b.z-b.radius],max:[b.x+b.radius,b.y+b.radius,b.z+b.radius]});}
        for(let i=0;i<(recipe.operators?.length??0);i++){const op=/** @type {NonNullable<typeof recipe.operators>[number]} */(recipe.operators?.[i]);if(JSON.stringify(op)===JSON.stringify(other.operators?.[i]))continue;
            const components=recipe.field.components.filter(c=>c.id===op.owner),field={...recipe.field,components,edits:[]};
            include(operatorBounds({...recipe,field,operators:[op]}, {min:[Infinity,Infinity,Infinity],max:[-Infinity,-Infinity,-Infinity]}));}
    }
    return {min,max};
}
