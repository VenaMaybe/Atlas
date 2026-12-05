// @ts-check
import {compileExpression} from './expressions.js';
export {compileExpression} from './expressions.js';
import { validateMaterial, compatibilityMaterial } from './materials.js';
import { validateSymbols, compileSymbols, overrideSymbol } from './symbols.js';
import {validateTypography,validateDesignations,defaultTypography,applyTypography} from './typography.js';
import {defaultGuides,validateGuides,applyGuides} from './guides.js';
import {defaultLabels,validateLabels,applyLabels} from './labels.js';
/** @typedef {'dark'|'light'} Variant */
/** @typedef {{background:string,grid:string,axis:string,ruler:string,rulerText:string,nameBackground:string,nameText:string,label:string}} Palette */
/** @typedef {import('./types').Expression} Expression */
/** @typedef {{visible?:Expression,text?:Expression,background?:Expression}} NamePatch */
/** @typedef {{grid:boolean,names:boolean,stems:boolean,footprints:boolean,referenceCube:boolean}} Visibility */
/** @typedef {{palette?:Partial<Record<keyof Palette,string|null>>,names?:NamePatch,visibility?:Partial<Record<keyof Visibility,boolean|null>>,guides?:import('./guides.js').GuidePatch,labels?:import('./labels.js').LabelPatch,symbols?:Record<string,import('./symbols.js').SymbolPatch|null>,typography?:import('./typography.js').TypographyPatch}} Values */
/** @typedef {{entityId:string,names:NamePatch,label?:import('./labels.js').LabelPatch,symbol?:import('./symbols.js').SymbolPatch|null,typography?:import('./typography.js').TypographyPatch,metadata?:import('./typography.js').Designations}} EntityOverride */
/** @typedef {{id:string,name:string,extends:string|null,variants:{dark?:Values,light?:Values}}} Style */
/** @typedef {{kind?:string,type?:string,tags?:string[],selected?:boolean}} Match */
/** @typedef {{version:1,activeStyleId:string,styles:Style[],rules:{id:string,match:Match,names:NamePatch}[],entityOverrides:EntityOverride[],materials?:import('./materials.js').Material[],activeMaterialId?:string,sources?:Record<string,string>}} Atlas */
/** @typedef {{entity?:{id:string,kind:string,type:string,tags?:string[],properties?:{radiusKm:number|null,luminosityW:number|null,temperatureK:number|null}},selected?:boolean,zoom?:number}} Context */
/** @typedef {'number'|'nullableNumber'|'boolean'|'color'|'string'|'null'} ValueType */
/** @typedef {{type:ValueType,read:(context:Context)=>string|number|boolean|null}} Evaluator */

/** Exact pre-atlas colors. Keep legacy projects visually stable. */
export const compatibilityPalettes = {
    dark: { background:'#181a1b',grid:'#939393',axis:'#eeeeee',ruler:'#b7bdbb',rulerText:'#c5ceca',nameBackground:'#101b29cc',nameText:'#cfdfed',label:'#d5dfdb' },
    light: { background:'#faf9f5',grid:'#9caeaf',axis:'#607e80',ruler:'#607e80',rulerText:'#384c4d',nameBackground:'#faf9f5e6',nameText:'#344c50',label:'#384c4d' }
};
/** Same symbol meaning and data in both modes; styling only. */
const atlasPalettes = {
    dark: { background:'#18232b',grid:'#48616c',axis:'#85959a',ruler:'#91a8b0',rulerText:'#ccbea2',nameBackground:'#18232be6',nameText:'#e0d1b1',label:'#d6c7a6' },
    light: { background:'#faf9f5',grid:'#b0c3c5',axis:'#718e92',ruler:'#718e92',rulerText:'#435f64',nameBackground:'#faf9f5e6',nameText:'#283e44',label:'#526d70' }
};
export const builtInStyleIds = Object.freeze(['builtin:compatibility','builtin:atlas']);
for(const variant of ['dark','light']) {Object.freeze(compatibilityPalettes[/** @type {Variant} */(variant)]);Object.freeze(atlasPalettes[/** @type {Variant} */(variant)]);}
Object.freeze(compatibilityPalettes);Object.freeze(atlasPalettes);
/** @returns {Atlas} */
export function defaultAtlas() { return { version:1,activeStyleId:'builtin:compatibility',styles:[],rules:[],entityOverrides:[] }; }
/** @param {unknown} value @returns {Record<string,unknown>} */
function object(value) { if (!value || typeof value!=='object'||Array.isArray(value)) throw Error('Expected an atlas record.'); return /** @type {Record<string,unknown>} */(value); }
/** @param {Record<string,unknown>} value @param {string[]} allowed */
function keys(value,allowed) { if(Object.keys(value).some(key=>!allowed.includes(key)))throw Error('Unknown atlas property.'); }
/** @param {unknown} value @returns {string} */
function id(value) { if(typeof value!=='string'||!value.trim()||value.length>256)throw Error('Atlas identity/name must be nonempty text up to 256 characters.');return value; }
/** @param {unknown} value @param {number} limit @returns {unknown[]} */
function list(value,limit) { if(!Array.isArray(value)||value.length>limit)throw Error('Invalid atlas collection size.');return value; }
/** @param {unknown} value */
function color(value) { return typeof value==='string'&&/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(value); }
/** @param {unknown} value @returns {NamePatch} */
function names(value) {
    const patch=object(value);keys(patch,['visible','text','background']);
    for(const [key,value]of Object.entries(patch))if(value!==null&&compileExpression(value).type!==(key==='visible'?'boolean':'color'))throw Error('Atlas name property has the wrong expression type.');
    return structuredClone(/** @type {NamePatch} */(patch));
}
/** @param {unknown} value @returns {Values} */
function values(value) {
    const data=object(value);keys(data,['palette','names','visibility','guides','labels','symbols','typography']);
    /** @type {Values} */const result={};
    if(data.palette!==undefined){const palette=object(data.palette);keys(palette,Object.keys(compatibilityPalettes.dark));for(const [key,value]of Object.entries(palette)){if(value!==null&&!color(value))throw Error('Atlas palette requires hex colors or null reset.');if(value!==null&&['background','grid','axis','ruler'].includes(key)&&String(value).length!==7)throw Error('Paper and geometry ink require opaque six-digit hex colors.');}result.palette=structuredClone(/** @type {Values['palette']} */(palette));}
    if(data.names!==undefined)result.names=names(data.names);
    if(data.symbols!==undefined)result.symbols=validateSymbols(data.symbols);
    if(data.typography!==undefined)result.typography=validateTypography(data.typography);
    if(data.guides!==undefined)result.guides=validateGuides(data.guides);
    if(data.labels!==undefined)result.labels=validateLabels(data.labels);
    if(data.visibility!==undefined){const v=object(data.visibility);keys(v,['grid','names','stems','footprints','referenceCube']);if(Object.values(v).some(x=>x!==null&&typeof x!=='boolean'))throw Error('Atlas visibility requires boolean values or null reset.');result.visibility=structuredClone(/** @type {Values['visibility']} */(v));}
    return result;
}
/** Validate the entire asset graph before publication. Missing means inherit;
 * null leaf means reset to the built-in compatibility value for this variant.
 * @param {unknown} value @param {Set<string>} [entityIds] @param {Map<string,string>} [entityTypes] @returns {Atlas} */
export function validateAtlas(value,entityIds,entityTypes) {
    const data=object(value);keys(data,['version','activeStyleId','styles','rules','entityOverrides','materials','activeMaterialId','sources']);
    if(data.version!==1)throw Error('Unsupported atlas version.');
    const styles=list(data.styles,128).map(raw=>{const s=object(raw);keys(s,['id','name','extends','variants']);const variants=object(s.variants);keys(variants,['dark','light']);
        const styleId=id(s.id);if(styleId.startsWith('builtin:'))throw Error('Built-in atlas IDs are reserved.');
        return {id:styleId,name:id(s.name),extends:s.extends===null?null:id(s.extends),variants:{...(variants.dark===undefined?{}:{dark:values(variants.dark)}),...(variants.light===undefined?{}:{light:values(variants.light)})}};});
    const styleIds=new Set([...builtInStyleIds,...styles.map(s=>s.id)]);
    if(styleIds.size!==styles.length+builtInStyleIds.length)throw Error('Duplicate atlas style ID.');
    const activeStyleId=id(data.activeStyleId);if(!styleIds.has(activeStyleId))throw Error('Missing active atlas style.');
    for(const style of styles){const seen=new Set([style.id]);let parent=style.extends;while(parent!==null){if(!styleIds.has(parent))throw Error('Missing inherited atlas style.');if(seen.has(parent))throw Error('Cyclic atlas style inheritance.');seen.add(parent);parent=styles.find(s=>s.id===parent)?.extends??null;}}
    const rules=list(data.rules,256).map(raw=>{const r=object(raw);keys(r,['id','match','names']);const m=object(r.match);keys(m,['kind','type','tags','selected']);
        if(m.kind!==undefined&&!['celestialGroup','celestialObject'].includes(String(m.kind)))throw Error('Unknown atlas kind filter.');
        if(m.type!==undefined)id(m.type);if(m.selected!==undefined&&typeof m.selected!=='boolean')throw Error('Invalid selection filter.');
        if(m.tags!==undefined)for(const tag of list(m.tags,64))id(tag);
        /** @type {Match} */const match={};
        if(m.kind!==undefined)match.kind=String(m.kind);if(m.type!==undefined)match.type=String(m.type);
        if(m.tags!==undefined)match.tags=/** @type {string[]} */(structuredClone(m.tags));if(m.selected!==undefined)match.selected=/** @type {boolean} */(m.selected);
        return {id:id(r.id),match,names:names(r.names)};});
    if(new Set(rules.map(r=>r.id)).size!==rules.length)throw Error('Duplicate atlas rule ID.');
    const entityOverrides=list(data.entityOverrides,100000).map(raw=>{const r=object(raw);keys(r,['entityId','names','label','symbol','typography','metadata']);const entityId=id(r.entityId);if(entityIds&&!entityIds.has(entityId))throw Error('Missing atlas override entity.');return {entityId,names:names(r.names),...(r.label===undefined?{}:{label:validateLabels(r.label)}),...(r.symbol===undefined?{}:{symbol:validateSymbols({default:r.symbol}).default}),...(r.typography===undefined?{}:{typography:validateTypography(r.typography)}),...(r.metadata===undefined?{}:{metadata:validateDesignations(r.metadata)})};});
    if(new Set(entityOverrides.map(r=>r.entityId)).size!==entityOverrides.length)throw Error('Duplicate atlas entity override.');
    const materials=data.materials===undefined?undefined:list(data.materials,128).map(validateMaterial);
    if(materials&&new Set(materials.map(m=>m.id)).size!==materials.length)throw Error('Duplicate material identity.');
    const activeMaterialId=data.activeMaterialId===undefined?undefined:id(data.activeMaterialId);
    if(activeMaterialId!==undefined&&activeMaterialId!==compatibilityMaterial.id&&!materials?.some(m=>m.id===activeMaterialId))throw Error('Missing active material.');
    /** @type {Record<string,string>|undefined} */let sources;
    if(data.sources!==undefined){sources={};const raw=object(data.sources);if(Object.keys(raw).length>2048)throw Error('Too many authored atlas documents.');for(const [key,source]of Object.entries(raw)){if(!/^(style|material|entity|galaxy|galaxyPart):.+/.test(key)||typeof source!=='string'||source.length>1000000||['__proto__','constructor','prototype'].includes(key))throw Error('Invalid atlas source document.');Object.defineProperty(sources,key,{value:source,enumerable:true,writable:true,configurable:true});}}
    // Check inherited size ranges before publishing, including inactive assets.
    for(const variant of /** @type {Variant[]} */(['dark','light'])){
        /** @type {Map<string,ReturnType<typeof compileSymbols>>} */const resolvers=new Map();
        for(const styleId of [...builtInStyleIds,...styles.map(s=>s.id)]){
            /** @type {Record<string,import('./symbols.js').SymbolPatch|null>[]} */const layers=[];
            for(let style=styles.find(s=>s.id===styleId);style;style=styles.find(s=>s.id===style?.extends))if(style.variants[variant]?.symbols)layers.unshift(/** @type {NonNullable<Values['symbols']>} */(style.variants[variant]?.symbols));
            resolvers.set(styleId,compileSymbols(layers,variant));
        }
        for(const override of entityOverrides)if(override.symbol!==undefined){const type=entityTypes?.get(override.entityId);overrideSymbol(type?resolvers.get(activeStyleId)?.(type)??null:null,override.symbol,variant);}
    }
    return {version:1,activeStyleId,styles,rules,entityOverrides,...(materials===undefined?{}:{materials}),...(activeMaterialId===undefined?{}:{activeMaterialId}),...(sources===undefined?{}:{sources})};
}
/** Compile once per asset revision and variant; per-view context stays transient.
 * @param {Atlas} value @param {Variant} variant */
export function compileAtlas(value,variant) {
    if(variant!=='dark'&&variant!=='light')throw Error('Unknown atlas palette variant.');
    const atlas=validateAtlas(value),defaults=compatibilityPalettes[variant];
    let typography=defaultTypography(variant);
    let guides={...defaultGuides};
    let labels=defaultLabels();
    /** @type {Palette} */const palette={...defaults};
    /** @type {Visibility} */const visibility={grid:true,names:true,stems:true,footprints:true,referenceCube:true};
    /** @type {Record<string,string>} */const origins=Object.fromEntries(Object.keys(palette).map(key=>['palette.'+key,'builtin:compatibility']));
    /** @type {{patch:NamePatch,origin:string}[]} */const patches=[];
    /** @type {Record<string,import('./symbols.js').SymbolPatch|null>[]} */const symbolLayers=[];
    origins['visibility.grid']='builtin:compatibility';origins['visibility.names']='builtin:compatibility';
    for(const key of ['stems','footprints','referenceCube'])origins['visibility.'+key]='builtin:compatibility';
    for(const key of Object.keys(guides))origins['guides.'+key]='builtin:compatibility';
    /** @param {string} styleId */
    function inherit(styleId) {
        if(styleId==='builtin:compatibility')return;
        if(styleId==='builtin:atlas'){Object.assign(palette,atlasPalettes[variant]);for(const key of Object.keys(palette))origins['palette.'+key]=styleId;return;}
        const style=/** @type {Style} */(atlas.styles.find(s=>s.id===styleId));
        if(style.extends)inherit(style.extends);
        const values=style.variants[variant];if(!values)return;
        for(const [key,value]of Object.entries(values.palette??{})){palette[/** @type {keyof Palette} */(key)]=value??defaults[/** @type {keyof Palette} */(key)];origins['palette.'+key]=style.id;}
        if(values.names)patches.push({patch:values.names,origin:style.id});
        if(values.symbols)symbolLayers.push(values.symbols);
        typography=applyTypography(typography,values.typography,variant);
        guides=applyGuides(guides,values.guides);
        labels=applyLabels(labels,values.labels);
        for(const key of Object.keys(values.guides??{}))origins['guides.'+key]=style.id;
        for(const [key,value]of Object.entries(values.visibility??{})){visibility[/** @type {keyof Visibility} */(key)]=value??true;origins['visibility.'+key]=style.id;}
    }
    inherit(atlas.activeStyleId);
    /** @param {NamePatch} patch @param {string} origin */
    const compilePatch=(patch,origin)=>({origin,entries:Object.entries(patch).map(([key,value])=>({key,evaluator:value===null?null:compileExpression(value)}))});
    const base=patches.map(p=>compilePatch(p.patch,p.origin));
    const rules=atlas.rules.map(r=>({...r,compiled:compilePatch(r.names,r.id)}));
    const overrides=new Map(atlas.entityOverrides.map(r=>[r.entityId,compilePatch(r.names,'entity:'+r.entityId)]));
    const resolveSymbol=compileSymbols(symbolLayers,variant);
    const entityStyles=new Map(atlas.entityOverrides.map(r=>[r.entityId,r]));
    /** @type {Map<string,Map<string,import('./symbols.js').SymbolStyle|null>>} */const entitySymbols=new Map();
    return { palette:{...palette}, visibility:{...visibility}, typography, guides:{...guides},
        labels,
        /** Object overrides cannot widen atlas hard class/content filters. @param {string} [entityId] */
        resolveLabels(entityId){const local=entityId?entityStyles.get(entityId)?.label:undefined,policy=applyLabels(labels,local);if(labels.mode==='hidden')policy.mode='hidden';if(labels.types.length){policy.types=local?.types?.length?policy.types.filter(t=>labels.types.includes(t)):[...labels.types];if(!policy.types.length)policy.mode='hidden';}policy.contents=policy.contents.filter(c=>labels.contents.includes(c));return policy;},
        /** @param {string} type @param {string} [entityId] */
        resolveSymbol(type,entityId){const patch=entityId?entityStyles.get(entityId)?.symbol:undefined;if(patch===undefined)return resolveSymbol(type);const id=/** @type {string} */(entityId);let cached=entitySymbols.get(id);if(!cached){cached=new Map();entitySymbols.set(id,cached);}if(!cached.has(type))cached.set(type,overrideSymbol(resolveSymbol(type),patch,variant));return cached.get(type)??null;},
        /** @param {string} [entityId] */
        resolveTypography:(entityId)=>applyTypography(typography,entityId?entityStyles.get(entityId)?.typography:undefined,variant),
        /** @param {string} entityId */
        metadata:(entityId)=>entityStyles.get(entityId)?.metadata,
        hasContextNames:base.length>0||rules.length>0||overrides.size>0,
        /** @param {Context} [context] */
        resolve(context={}) {
            /** @type {{visible:boolean,text:string,background:string}} */const result={visible:true,text:palette.nameText,background:palette.nameBackground};
            /** @type {Record<string,string>} */const sources={...origins,'names.visible':'builtin:compatibility','names.text':origins['palette.nameText'],'names.background':origins['palette.nameBackground']};
            /** @param {ReturnType<typeof compilePatch>} patch */
            function apply(patch){for(const {key,evaluator}of patch.entries){const fallback=key==='visible'?true:key==='text'?defaults.nameText:defaults.nameBackground;
                const value=evaluator?evaluator.read(context):fallback;
                if(key==='visible')result.visible=/** @type {boolean} */(value);else result[/** @type {'text'|'background'} */(key)]=/** @type {string} */(value);sources['names.'+key]=patch.origin;}}
            base.forEach(apply);
            const entity=context.entity;
            if(entity){for(const r of rules){const m=r.match;if(m.kind!==undefined&&m.kind!==entity.kind||m.type!==undefined&&m.type!==entity.type||m.selected!==undefined&&m.selected!==(context.selected??false)||m.tags?.some(tag=>!entity.tags?.includes(tag)))continue;apply(r.compiled);}const override=overrides.get(entity.id);if(override)apply(override);}
            // Layer visibility is a final gate; per-object rules cannot reveal a hidden layer.
            result.visible=visibility.names&&result.visible;
            if(!visibility.names)sources['names.visible']=origins['visibility.names'];
            return {palette:{...palette},visibility:{...visibility},guides:{...guides},names:result,origins:sources};
        }
    };
}
