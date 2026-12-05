// @ts-check
import {readGalaxyDefinition} from './definition.js';
/** Reference-backed children: the recipe remains the single source of truth.
 * These local keys become owner-qualified selection IDs in the host adapter.
 * @typedef {'component'|'group'|'operator'|'brush'} PartKind
 * @typedef {{kind:PartKind,id:string}} Part */
/** @param {import('./definition.js').GalaxyDefinition} recipe @param {Part} part */
export function partValue(recipe,part){
    if(part.kind==='component')return recipe.field.components.find(c=>c.id===part.id)??null;
    if(part.kind==='group')return recipe.groups?.find(g=>g.id===part.id)??null;
    if(part.kind==='operator')return recipe.operators?.find(o=>o.id===part.id)??null;
    return recipe.field.edits[Number(part.id)]??null;
}
/** @param {import('./definition.js').GalaxyDefinition} recipe */
export function recipeParts(recipe){return [
    ...(recipe.groups??[]).map(g=>({kind:/** @type {const} */('group'),id:g.id,parent:g.parentId?{kind:/** @type {const} */('group'),id:g.parentId}:null,name:g.id})),
    ...recipe.field.components.map(c=>({kind:/** @type {const} */('component'),id:c.id,parent:c.groupId?{kind:/** @type {const} */('group'),id:c.groupId}:null,name:c.name})),
    ...(recipe.operators??[]).map(o=>({kind:/** @type {const} */('operator'),id:o.id,parent:o.owner?{kind:o.frame==='group'?/** @type {const} */('group'):/** @type {const} */('component'),id:o.owner}:null,name:`${o.kind} ${o.channel}`})),
    ...recipe.field.edits.map((b,i)=>({kind:/** @type {const} */('brush'),id:String(i),parent:null,name:`Paint ${i+1} (${b.amount>=0?'add':'carve'})`}))
];}
/** Existing equations/presets, never an automatic spiral-to-curve conversion.
 * @param {import('./field.js').Component['kind']|'bar'|'void'} kind @param {string} id
 * @returns {import('./field.js').Component} */
export function newComponent(kind,id){
    const base={id,name:kind,enabled:true,density:1,center:/** @type {[number,number,number]} */([0,0,0]),rotation:/** @type {[number,number,number]} */([0,0,0]),scale:/** @type {[number,number,number]} */([1,1,1]),textured:false};
    if(kind==='curve')return {...base,kind,parameters:[0,0,0,0],curve:{closed:false,points:[{position:[-.3,0,0],width:.04,thickness:.025,strength:1},{position:[.3,0,0],width:.04,thickness:.025,strength:1}]}};
    if(kind==='disk')return {...base,kind,parameters:[.5,.045,0,0]};
    if(kind==='spiral')return {...base,kind,radius:1,textured:true,parameters:[3,1.5,.1,.045]};
    if(kind==='ring')return {...base,kind,parameters:[.57,.1,.045,0]};
    return {...base,kind:'gaussian',name:kind,density:kind==='void'?-1:1,parameters:kind==='bar'?[.4,.04,.08,0]:[.18,.1,.18,0],envelope:'support'};
}
/** @param {import('./definition.js').GalaxyDefinition} recipe @param {Part} part @param {unknown} value @param {unknown} [binding] */
export function replacePart(recipe,part,value,binding){
    const next=structuredClone(recipe);if(!partValue(next,part))throw Error('Galaxy child was deleted.');
    if(part.kind==='component'){
        const c=/** @type {import('./field.js').Component} */(value);if(c.id!==part.id)throw Error('Component identity is immutable.');
        const old=next.field.components.find(c=>c.id===part.id);
        if(old?.curve&&c.curve&&(old.curve.closed!==c.curve.closed||old.curve.points.length!==c.curve.points.length)&&next.operators?.some(op=>op.owner===c.id&&op.frame==='curve'))throw Error('Detach curve operations before changing topology; normalized arc attachments can move.');
        next.field.components=next.field.components.map(old=>old.id===part.id?c:old);
        if(binding!==undefined){if(!next.channels||next.channels.mode==='legacy')throw Error('Enable independent channels before editing bindings.');const b=/** @type {import('./channelModel.js').ChannelBinding} */(binding);if(b.componentId!==part.id)throw Error('Binding identity is immutable.');next.channels.bindings=next.channels.bindings.map(old=>old.componentId===part.id?b:old);}
    }else if(part.kind==='group'){const g=/** @type {import('./operators.js').FieldGroup} */(value);if(g.id!==part.id)throw Error('Group identity is immutable.');next.groups=next.groups?.map(old=>old.id===part.id?g:old);}
    else if(part.kind==='operator'){const op=/** @type {import('./operators.js').Operator} */(value);if(op.id!==part.id)throw Error('Operator identity is immutable.');next.operators=next.operators?.map(old=>old.id===part.id?op:old);}
    else next.field.edits[Number(part.id)]=/** @type {import('./density.js').Brush} */(value);
    return readGalaxyDefinition(next);
}
/** Remove a scope and its owned records atomically, without dangling bindings.
 * @param {import('./definition.js').GalaxyDefinition} recipe @param {Part[]} parts */
export function removeParts(recipe,parts){
    const next=structuredClone(recipe),groups=new Set(parts.filter(p=>p.kind==='group').map(p=>p.id)),components=new Set(parts.filter(p=>p.kind==='component').map(p=>p.id));
    let changed=true;while(changed){changed=false;for(const g of next.groups??[])if(g.parentId&&groups.has(g.parentId)&&!groups.has(g.id)){groups.add(g.id);changed=true;}}
    for(const c of next.field.components)if(c.groupId&&groups.has(c.groupId))components.add(c.id);
    next.groups=next.groups?.filter(g=>!groups.has(g.id));next.field.components=next.field.components.filter(c=>!components.has(c.id));
    next.operators=next.operators?.filter(op=>!(op.owner&&(groups.has(op.owner)||components.has(op.owner)))&&!parts.some(p=>p.kind==='operator'&&p.id===op.id));
    next.field.edits=next.field.edits.filter((b,i)=>!parts.some(p=>p.kind==='brush'&&Number(p.id)===i));
    if(next.channels&&next.channels.mode!=='legacy')next.channels.bindings=next.channels.bindings.filter(b=>!components.has(b.componentId));
    return readGalaxyDefinition(next);
}
/** Deep duplication preserves component/curve attachments by remapping all owners.
 * @param {import('./definition.js').GalaxyDefinition} recipe @param {Part} part @param {()=>string} uuid */
export function duplicatePart(recipe,part,uuid){
    if(!partValue(recipe,part))throw Error('Galaxy child was deleted.');const next=structuredClone(recipe),remap=new Map(),parts=recipeParts(recipe),selected=new Set([`${part.kind}:${part.id}`]);
    let changed=true;while(changed){changed=false;for(const p of parts)if(p.parent&&selected.has(`${p.parent.kind}:${p.parent.id}`)&&!selected.has(`${p.kind}:${p.id}`)){selected.add(`${p.kind}:${p.id}`);changed=true;}}
    for(const p of parts)if(selected.has(`${p.kind}:${p.id}`)&&p.kind!=='brush')remap.set(`${p.kind}:${p.id}`,uuid());
    /** @type {Part|null} */let result=null;
    for(const p of parts)if(selected.has(`${p.kind}:${p.id}`)){
        if(p.kind==='component'){const c=structuredClone(/** @type {import('./field.js').Component} */(partValue(recipe,p)));c.id=remap.get(`component:${c.id}`);c.name+=' copy';if(c.groupId)c.groupId=remap.get(`group:${c.groupId}`)??c.groupId;next.field.components.push(c);
            if(next.channels&&next.channels.mode!=='legacy'){const original=next.channels.bindings.find(b=>b.componentId===p.id);if(original)next.channels.bindings.push({...structuredClone(original),componentId:c.id});}}
        else if(p.kind==='group'){const g=structuredClone(/** @type {import('./operators.js').FieldGroup} */(partValue(recipe,p)));g.id=remap.get(`group:${g.id}`);if(g.parentId)g.parentId=remap.get(`group:${g.parentId}`)??g.parentId;(next.groups??=[]).push(g);}
        else if(p.kind==='operator'){const op=structuredClone(/** @type {import('./operators.js').Operator} */(partValue(recipe,p)));op.id=remap.get(`operator:${op.id}`);if(op.owner)op.owner=remap.get(`${op.frame==='group'?'group':'component'}:${op.owner}`)??op.owner;(next.operators??=[]).push(op);}
        else next.field.edits.push(structuredClone(recipe.field.edits[Number(p.id)]));
        if(p.kind===part.kind&&p.id===part.id)result={kind:p.kind,id:p.kind==='brush'?String(next.field.edits.length-1):remap.get(`${p.kind}:${p.id}`)};
    }
    return {recipe:readGalaxyDefinition(next),part:/** @type {Part} */(result)};
}
