// @ts-check
import { sampleField, sampleComponent, componentBounds, multiscaleDetail, frequencyWeight, clampDensity, smoothstep, transformPoint } from './field.js';
import { noise } from './density.js';
import { curveSegments } from './curve.js';
import {sourcePoint,createSourceIndex,transformedBounds} from './spatial.js';

/** @typedef {[number,number,number]} Vector */
/** @typedef {'stellar'|'emission'|'dust'} Channel */
/** @typedef {{id:string,parentId:string|null,center:Vector,rotation:Vector,scale:Vector}} FieldGroup */
/** An operator's coordinates belong to its owner. Curve coordinates are normalized
 * arc length times referenceLength, transported across, transported up.
 * @typedef {{id:string,owner:string|null,frame:'group'|'component'|'curve',channel:Channel,
 * kind:'add'|'carve'|'noise'|'warp'|'mask',position:Vector,radius:number,amount:number,
 * seed:number,frequency:number,octaves:number,roughness:number,referenceLength:number}} Operator */
/** @typedef {{field:import('./field.js').Field,groups?:FieldGroup[],operators?:Operator[],emissivity?:number,channels?:import('./channelModel.js').ChannelModel,worldSources?:import('./spatial.js').Source[],sceneSources?:import('./spatial.js').Source[]}} Recipe */
/** @typedef {{stellar:number,emission:number,dust:number}} Channels */

/** @param {unknown} value @returns {Vector} */
function vector(value){if(!Array.isArray(value)||value.length!==3||!value.every(n=>typeof n==='number'&&Number.isFinite(n)))throw Error('Invalid operator vector.');return /** @type {Vector} */([...value]);}
/** @param {unknown} value @param {number} low @param {number} high */
function finite(value,low,high){if(typeof value!=='number'||!Number.isFinite(value)||value<low||value>high)throw Error('Invalid operator parameter.');return value;}
/** Validate without retaining arbitrary transient properties. Owner IDs are scoped
 * to the recipe. No implicit reparenting or movement of authored map stars.
 * @param {unknown} value @param {import('./field.js').Field} field */
export function readOperators(value,field){
    const data=/** @type {Recipe} */(value);
    if(!data||data.groups!==undefined&&!Array.isArray(data.groups)||data.operators!==undefined&&!Array.isArray(data.operators))throw Error('Invalid operator collections.');
    if(data.groups?.some(g=>!g||typeof g.id!=='string'||!g.id||g.parentId!==null&&typeof g.parentId!=='string'))throw Error('Invalid field group identity.');
    const groups=(data.groups??[]).map(g=>({id:String(g.id),parentId:g.parentId===null?null:String(g.parentId),center:vector(g.center),rotation:vector(g.rotation),scale:vector(g.scale)}));
    if(groups.some(g=>!g.id||g.scale.some(n=>n<=0))||new Set(groups.map(g=>g.id)).size!==groups.length)throw Error('Invalid field groups.');
    const ids=new Set(field.components.map(c=>c.id));
    for(const g of groups){if(ids.has(g.id))throw Error('Duplicate field owner.');ids.add(g.id);}
    for(const g of groups){const visited=new Set([g.id]);let parent=g.parentId;while(parent!==null){if(visited.has(parent))throw Error('Cyclic field groups.');visited.add(parent);const p=groups.find(g=>g.id===parent);if(!p)throw Error('Unknown field parent.');parent=p.parentId;}}
    for(const c of field.components){const parent=/** @type {import('./field.js').Component & {groupId?:string}} */(c).groupId;if(parent!==undefined&&!groups.some(g=>g.id===parent))throw Error('Unknown component field group.');}
    const operators=(data.operators??[]).map(op=>{
        if(!op||typeof op.id!=='string'||!op.id||!['group','component','curve'].includes(op.frame)||!['stellar','emission','dust'].includes(op.channel)||!['add','carve','noise','warp','mask'].includes(op.kind))throw Error('Invalid field operator.');
        if(op.kind==='mask'&&(op.amount<0||op.amount>1))throw Error('A mask amount must be between 0 and 1.');
        if(op.owner!==null&&!ids.has(op.owner))throw Error('Unknown operator owner.');
        if(op.frame==='group'&&op.owner!==null&&!groups.some(g=>g.id===op.owner))throw Error('Group operator requires a group owner.');
        if(op.frame!=='group'&&!field.components.some(c=>c.id===op.owner&&(op.frame!=='curve'||c.kind==='curve')))throw Error('Component/curve operator requires a matching owner.');
        return {id:op.id,owner:op.owner,frame:op.frame,channel:op.channel,kind:op.kind,position:vector(op.position),
            radius:finite(op.radius,1e-12,Infinity),amount:finite(op.amount,-100,100),seed:finite(op.seed,0,2147483647),frequency:finite(op.frequency,1e-12,1e12),
            octaves:finite(op.octaves,1,24),roughness:finite(op.roughness,0,1),referenceLength:finite(op.referenceLength,1e-12,Infinity)};
    });
    if(new Set(operators.map(o=>o.id)).size!==operators.length||operators.some(o=>!Number.isInteger(o.octaves)||!Number.isInteger(o.seed)))throw Error('Invalid operator identity/frequency count.');
    return {groups,operators,emissivity:data.emissivity===undefined?0:finite(data.emissivity,0,100)};
}

/** @param {Vector} p @param {FieldGroup|import('./field.js').Component} owner */
export function ownerPoint(p,owner){return transformPoint(p,/** @type {import('./field.js').Component} */(owner),true);}
/** Continuous seeded bands, independent of camera, voxel address and scheduling.
 * Filtering only removes frequencies that exceed the requested footprint.
 * @param {Vector} p @param {Operator} op @param {number} footprint */
export function operatorNoise(p,op,footprint){
    let value=0,amplitude=1,frequency=op.frequency;
    for(let octave=0;octave<op.octaves;octave++){
        const weight=frequencyWeight(footprint,frequency);if(weight===0)break;
        value+=(noise(p[0]*frequency,p[1]*frequency,p[2]*frequency,op.seed+octave*101)-.5)*2*amplitude*weight;
        amplitude*=op.roughness;frequency*=2;
    }
    return value;
}
/** @param {import('./curve.js').DensityCurve} curve @param {Vector} p @param {number} referenceLength @returns {Vector} */
export function curvePoint(curve,p,referenceLength){
    const segments=curveSegments(curve),last=segments.at(-1);if(!last)return p;
    const length=last.along+Math.hypot(...last.b.map((n,i)=>n-last.a[i]));let best=Infinity,result=/** @type {Vector} */([0,0,0]);
    for(const s of segments){const d=s.b.map((n,i)=>n-s.a[i]),len2=d.reduce((n,x)=>n+x*x,0),v=p.map((n,i)=>n-s.a[i]);
        const raw=v.reduce((n,x,i)=>n+x*d[i],0)/len2,t=Math.max(0,Math.min(1,raw)),offset=v.map((n,i)=>n-t*d[i]),distance=offset.reduce((n,x)=>n+x*x,0);
        const cap=!curve.closed?(s===segments[0]?Math.min(0,raw):s===last?Math.max(0,raw-1):0):0;
        if(distance<best){best=distance;result=[(s.along+(t+cap)*Math.sqrt(len2))/Math.max(length,1e-20)*referenceLength,offset.reduce((n,x,i)=>n+x*s.across[i],0),offset.reduce((n,x,i)=>n+x*s.up[i],0)];}}
    return result;
}

/** @param {Recipe} recipe @param {Vector} position @param {number} [footprint] @returns {Channels} */
export function sampleChannels(recipe,position,footprint=0){
    if(!recipe.sceneSources&&(!recipe.channels||recipe.channels.mode==='legacy'))return evaluateChannels(recipe,position,footprint,null);
    return compileRecipeSampler(recipe)(position,footprint);
}
/** Compile outside a brick's inner loop. The direct canonical sampleChannels API
 * remains sensitive to ordinary in-place edits, rather than caching stale bindings.
 * @param {Recipe} recipe */
export function compileRecipeSampler(recipe){
    const children=recipe.sceneSources?new Map(recipe.sceneSources.map(source=>[source,compileRecipeSampler(source.recipe)])):null,index=children?createSourceIndex([...children.keys()]):null;
    const c=recipe.channels,bindings=c&&c.mode!=='legacy'?new Map(c.bindings.map(b=>[b.componentId,b.weights])):null,s=c?.mode==='calibrated'?c.calibration:{stellar:1,emission:1,dust:1};
    /** @param {Vector} p @param {number} fp */
    const external=children?(/** @type {Vector} */p,/** @type {number} */fp)=>{const sum={stellar:0,emission:0,dust:0};for(const source of index?.region({min:p,max:p})??[]){const sample=children.get(source);if(!sample)continue;const v=sample(sourcePoint(source,p,true),fp/source.scale);for(const channel of /** @type {Channel[]} */(['stellar','emission','dust']))sum[channel]+=v[channel]*(source.sign??1)/(s[channel]||1);}return sum;}:undefined;
    /** @param {Vector} position @param {number} [footprint] */
    return (position,footprint=0)=>{const raw=evaluateChannels(recipe,position,footprint,bindings,external);return bindings?{stellar:raw.stellar*s.stellar,emission:raw.emission*s.emission,dust:raw.dust*s.dust}:raw;};
}
/** CPU reference for explicitly bound phenomena. Unlike legacy stellar occupancy,
 * source strengths add without a unit upper clamp. Calibration is applied by the
 * channel contract after owner-local operations. Production workers compile the
 * persisted model separately; source metadata declares the raw page semantics.
 * @param {Recipe} recipe @param {Map<string,Channels>} bindings
 * @param {Vector} position @param {number} [footprint] */
export function sampleBoundChannels(recipe,bindings,position,footprint=0){
    return evaluateChannels(recipe,position,footprint,bindings);
}
/** @param {Recipe} recipe @param {Vector} position @param {number} footprint @param {Map<string,Channels>|null} bindings @param {((p:Vector,footprint:number)=>Channels)} [external] */
function evaluateChannels(recipe,position,footprint,bindings,external){
    const legacy=bindings===null;
    if(!external&&legacy&&!recipe.groups?.length&&!recipe.operators?.length){const stellar=sampleField(recipe.field,position,footprint);return {stellar,emission:stellar*(recipe.emissivity??0),dust:0};}
    /** @param {number} value @param {Channel} channel */
    const clamp=(value,channel)=>legacy&&channel==='stellar'?clampDensity(value):Math.max(0,value);
    const groups=recipe.groups??[],ops=recipe.operators??[],field=recipe.field;
    /** @param {number} value @param {Vector} p @param {Operator[]} operators @param {Channel} channel @param {number} fp */
    function apply(value,p,operators,channel,fp){
        for(const op of operators){if(op.channel!==channel||op.kind==='warp')continue;const q=p.map((n,i)=>n-op.position[i]),r=Math.hypot(...q)/op.radius;if(r>=1)continue;
            const kernel=1-smoothstep(0,1,r),amount=op.kind==='noise'?op.amount*operatorNoise(/** @type {Vector} */(q),op,fp):op.amount;
            if(op.kind==='mask'){value*=1-op.amount*kernel;continue;}
            value=clamp(value+(op.kind==='carve'?-Math.abs(amount):amount)*kernel,channel);
        }return value;
    }
    /** @param {Vector} p @param {Operator[]} operators @param {number} fp @returns {Vector} */
    function warp(p,operators,fp){let q=/** @type {Vector} */([...p]);for(const op of operators)if(op.kind==='warp'){
        const r=Math.hypot(...q.map((n,i)=>n-op.position[i]))/op.radius;if(r>=1)continue;const a=op.amount*(1-smoothstep(0,1,r));
        q=/** @type {Vector} */(q.map((n,i)=>n+a*operatorNoise(/** @type {Vector} */(q.map((x,j)=>x+(i+1)*(j+1)*17)),op,fp)));}return q;}
    /** @param {string|null} id @param {Vector} point @param {number} fp @returns {Channels} */
    function group(id,point,fp){
        const localOps=ops.filter(o=>o.frame==='group'&&o.owner===id),p=warp(point,localOps,fp);const base=id===null?external?.(p,fp):null;let stellar=base?.stellar??0,emission=base?.emission??0,dust=base?.dust??0;
        const coarse=(noise(p[0]*5,p[1]*10,p[2]*5,field.seed)-.5)*frequencyWeight(fp,10),fine=.5+(noise(p[0]*22,p[1]*32,p[2]*22,field.seed+9)-.5)*frequencyWeight(fp,32);
        const modulation=(.65+coarse*field.irregularity*.7+fine*.35)*(1+multiscaleDetail(p,field,fp));
        for(const c of field.components){if(!c.enabled||(/** @type {import('./field.js').Component & {groupId?:string}} */(c).groupId??null)!==id)continue;
            const componentOps=ops.filter(o=>o.frame!=='group'&&o.owner===c.id),cp=ownerPoint(p,c),cfp=fp/Math.min(...c.scale),warped=warp(cp,componentOps,cfp);
            const canonical=transformPoint(warped,c),raw=sampleComponent(canonical,c,field.irregularity,coarse)*(c.textured?modulation:1);
            const weights=bindings?.get(c.id);
            if(!legacy&&!weights)throw Error('Missing component channel binding: '+c.id);
            let values=weights?{stellar:raw*weights.stellar,emission:raw*weights.emission,dust:raw*weights.dust}:{stellar:raw,emission:Math.max(0,raw)*(recipe.emissivity??0),dust:0};
            for(const op of componentOps){const coordinate=op.frame==='curve'&&c.curve?curvePoint(c.curve,warped,op.referenceLength):warped;
                values[op.channel]=apply(values[op.channel],coordinate,[op],op.channel,cfp);}
            stellar+=values.stellar;emission+=values.emission;dust+=values.dust;
        }
        for(const child of groups.filter(g=>g.parentId===id)){const values=group(child.id,ownerPoint(p,child),fp/Math.min(...child.scale));stellar+=values.stellar;emission+=values.emission;dust+=values.dust;}
        const values={stellar:clamp(stellar,'stellar'),emission:legacy?emission:clamp(emission,'emission'),dust:legacy?dust:clamp(dust,'dust')};
        for(const channel of /** @type {Channel[]} */(['stellar','emission','dust']))values[channel]=apply(values[channel],p,localOps,channel,fp);
        return values;
    }
    const values=group(null,position,footprint);
    // Legacy authoring-order stamps remain root-group operations, after the base.
    for(const b of field.edits){const q=Math.hypot(position[0]-b.x,position[1]-b.y,position[2]-b.z)/b.radius;if(q<1)values.stellar=clamp(values.stellar+b.amount*(1-smoothstep(0,1,q)),'stellar');}
    return values;
}

/** Conservative support includes edits and bounded coordinate warp reach.
 * @param {Recipe} recipe @param {{min:number[],max:number[]}} base */
export function operatorBounds(recipe,base){
    if(recipe.sceneSources?.length){const boxes=recipe.sceneSources.map(s=>transformedBounds(s.bounds,p=>sourcePoint(s,p)));base={min:base.min.map((n,i)=>Math.min(n,...boxes.map(b=>b.min[i]))),max:base.max.map((n,i)=>Math.max(n,...boxes.map(b=>b.max[i])))};}
    if(!recipe.groups?.length&&!recipe.operators?.length)return base;
    const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
    /** @param {Vector} point @param {string|null} parent */
    function ascend(point,parent){let p=point;while(parent){const group=recipe.groups?.find(g=>g.id===parent);if(!group)break;p=transformPoint(p,/** @type {import('./field.js').Component} */(/** @type {unknown} */(group)));parent=group.parentId;}return p;}
    /** @param {{min:number[],max:number[]}} box @param {(p:Vector)=>Vector} transform */
    function include(box,transform){for(const x of [box.min[0],box.max[0]])for(const y of [box.min[1],box.max[1]])for(const z of [box.min[2],box.max[2]]){const p=transform([x,y,z]);for(let i=0;i<3;i++){min[i]=Math.min(min[i],p[i]);max[i]=Math.max(max[i],p[i]);}}}
    if(recipe.sceneSources?.length)include(base,p=>p);
    for(const c of recipe.field.components){if(!c.enabled)continue;const parent=/** @type {import('./field.js').Component & {groupId?:string}} */(c).groupId??null;
        include(componentBounds(c),p=>ascend(transformPoint(p,c),parent));}
    for(const b of recipe.field.edits)include({min:[b.x-b.radius,b.y-b.radius,b.z-b.radius],max:[b.x+b.radius,b.y+b.radius,b.z+b.radius]},p=>p);
    for(const op of recipe.operators??[]){let box={min:op.position.map(n=>n-op.radius),max:op.position.map(n=>n+op.radius)};
        const c=recipe.field.components.find(c=>c.id===op.owner);
        if(c&&op.frame==='curve'&&c.curve){const segments=curveSegments(c.curve),last=segments.at(-1),length=last?last.along+Math.hypot(...last.b.map((n,i)=>n-last.a[i])):1,margin=op.radius*(1+length/op.referenceLength),b=componentBounds(c);box={min:b.min.map(n=>n-margin),max:b.max.map(n=>n+margin)};}
        include(box,p=>c?ascend(transformPoint(p,c),/** @type {import('./field.js').Component & {groupId?:string}} */(c).groupId??null):ascend(p,op.owner));}
    if(!min.every(Number.isFinite))return base;
    const margin=max.map((n,i)=>Math.max(1e-15,(n-min[i])*1e-6));return {min:min.map((n,i)=>n-margin[i]),max:max.map((n,i)=>n+margin[i])};
}
