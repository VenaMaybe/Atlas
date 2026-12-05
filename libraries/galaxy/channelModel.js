// @ts-check
/** These contracts describe scalar fields, not a new pigment or transport shader.
 * Their version is independent of the persisted galaxy/project versions.
 * @typedef {import('./operators.js').Channels} Channels
 * @typedef {import('./operators.js').Channel} Channel
 * @typedef {import('./operators.js').Vector} Vector
 * @typedef {'legacy'|'normalized'|'calibrated'} ChannelMode
 * @typedef {{componentId:string,weights:Channels,populationId?:string,color?:string}} ChannelBinding
 * @typedef {{version:1,mode:'legacy'}|{version:1,mode:'normalized',bindings:ChannelBinding[]}|{version:1,mode:'calibrated',bindings:ChannelBinding[],calibration:Channels}} ChannelModel
 * @typedef {{version:1,mode:ChannelMode,channels:Channels}} ChannelSample
 * @typedef {{kind:'legacy-pigment'}|{kind:'column'|'peak',channel:Channel}|{kind:'ordered-transport'}} MaterialRequest
 */
/** @type {readonly Channel[]} */
const ids=Object.freeze(['stellar','emission','dust']);

/** Reject misspellings here; these coefficients must never silently disappear.
 * @param {unknown} value @param {string[]} allowed @returns {Record<string,unknown>} */
function record(value,allowed){
    if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!allowed.includes(k)))throw Error('Invalid channel contract properties.');
    return /** @type {Record<string,unknown>} */(value);
}
/** @param {unknown} value @returns {Channels} */
export function coefficients(value){
    const v=record(value,[...ids]);
    if(ids.some(id=>typeof v[id]!=='number'||!Number.isFinite(v[id])||/** @type {number} */(v[id])<0))throw Error('Channel coefficients must be finite and nonnegative; specify all three channels.');
    return {stellar:/** @type {number} */(v.stellar),emission:/** @type {number} */(v.emission),dust:/** @type {number} */(v.dust)};
}
/** Versioned authored channel contract, shared by persistence and CPU/GPU producers.
 * Every component, including disabled/subtractive shapes, needs an explicit binding.
 * @param {unknown} value @param {import('./field.js').Field} field @returns {ChannelModel} */
export function readChannelModel(value,field){
    const data=record(value,['version','mode','bindings','calibration']);
    if(data.version!==1||!['legacy','normalized','calibrated'].includes(String(data.mode)))throw Error('Unsupported channel model version or mode.');
    if(data.mode==='legacy'){
        if(data.bindings!==undefined||data.calibration!==undefined)throw Error('Legacy mode uses the existing recipe; it cannot reinterpret component bindings or calibrated coefficients.');
        return {version:1,mode:'legacy'};
    }
    if(!Array.isArray(data.bindings)||data.bindings.length!==field.components.length)throw Error('Bind every component exactly once.');
    const seen=new Set(),components=new Set(field.components.map(c=>c.id));
    const bindings=data.bindings.map(input=>{
        const b=record(input,['componentId','weights','populationId','color']);
        if(typeof b.componentId!=='string'||!components.has(b.componentId)||seen.has(b.componentId))throw Error('Unknown or duplicate component channel binding.');
        if(b.populationId!==undefined&&(typeof b.populationId!=='string'||!b.populationId.trim()||b.populationId.length>256))throw Error('Invalid population identity.');
        if(b.color!==undefined&&(typeof b.color!=='string'||!/^#[0-9a-f]{6}$/i.test(b.color)))throw Error('Invalid source color.');
        seen.add(b.componentId);return {componentId:b.componentId,weights:coefficients(b.weights),...(b.populationId===undefined?{}:{populationId:/** @type {string} */(b.populationId)}),...(b.color===undefined?{}:{color:/** @type {string} */(b.color)})};
    });
    if(data.mode==='normalized'){
        if(data.calibration!==undefined)throw Error('Normalized fields have no physical calibration.');
        return {version:1,mode:'normalized',bindings};
    }
    return {version:1,mode:'calibrated',bindings,calibration:coefficients(data.calibration)};
}

/** @param {ChannelMode} mode */
export function channelUnits(mode){
    if(mode==='legacy')return {stellar:'legacy occupancy',emission:'legacy emission proxy',dust:'legacy dust proxy'};
    if(mode==='normalized')return {stellar:'relative strength',emission:'relative strength',dust:'relative strength'};
    if(mode==='calibrated')return {stellar:'W/ly^3',emission:'W/(sr*ly^3)',dust:'1/ly'};
    throw Error('Unknown channel mode.');
}

/** Describe exactly what a material would need. No renderer is selected by this
 * function, and a column or a peak never substitutes for ordered radiance.
 * @param {ChannelMode} mode @param {MaterialRequest} request */
export function channelRequirements(mode,request){
    const units=channelUnits(mode);
    const data=record(request,['kind','channel']);
    /** @type {Channel[]} */let channels;
    let ordered=false,peak=false;
    if(data.kind==='legacy-pigment'){
        if(mode!=='legacy'||data.channel!==undefined)throw Error('The compatibility pigment requires legacy channel semantics.');
        channels=[...ids];peak=true;
    }else if(data.kind==='ordered-transport'){
        if(mode!=='calibrated'||data.channel!==undefined)throw Error('Ordered transport requires calibrated emission and extinction coefficients.');
        channels=['emission','dust'];ordered=true;
    }else if((data.kind==='column'||data.kind==='peak')&&ids.includes(/** @type {Channel} */(data.channel))){
        channels=[/** @type {Channel} */(data.channel)];peak=data.kind==='peak';
    }else throw Error('Unknown channel/material requirement.');
    return {version:1,mode,precision:'float32',channels:channels.map(id=>({id,unit:units[id]})),
        reducer:data.kind,requiresSampleOrder:ordered,requiresStellarPeak:peak&&data.kind==='legacy-pigment',
        lengthUnit:data.kind==='peak'?null:mode==='legacy'?'legacy integration frame':'ly',
        farSummary:ordered?'insufficient for transport':peak?'peak required':'column moments'};
}
