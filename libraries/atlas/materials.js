// @ts-check
/** The current renderer's artistic controls. Sampling/cache budgets remain device preferences.
 * @typedef {{id:string,name:string,renderer:'watercolor-wash',pigment:number,contours:number,grain:number,exposure:number,color:string,washOpacity:number,quantization:number,bandCount:number}} Material */
/** @type {Readonly<Material>} */
export const compatibilityMaterial=Object.freeze({id:'builtin:watercolor',name:'Watercolor wash',renderer:'watercolor-wash',pigment:.65,contours:.28*.28/.85,grain:.25,exposure:1,color:'#7fa9b5',washOpacity:1,quantization:0,bandCount:7});
/** Validate and migrate the former mode selector to independent wash controls.
 * Contour strength 1 is the old Density contours mode at maximum intensity.
 * @param {unknown} value @returns {Material} */
export function validateMaterial(value){
    const raw=/** @type {Record<string,unknown>} */(value);
    if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('Expected a watercolor material.');
    const legacy=raw.renderer==='compatibility-watercolor';
    if(typeof raw.contours!=='number')throw Error('Contour strength must be numeric.');
    const allowed=['id','name','renderer','pigment','contours','grain','exposure','color',...(legacy?['interpretation']:['washOpacity','quantization','bandCount'])];
    if(Object.keys(raw).some(k=>!allowed.includes(k)))throw Error('Unknown watercolor material property.');
    if(legacy&&raw.interpretation!==undefined&&!['wash','contour','bands'].includes(String(raw.interpretation)))throw Error('Invalid legacy watercolor interpretation.');
    const mode=raw.interpretation??'wash';
    const m=/** @type {Material} */(legacy?{...raw,renderer:'watercolor-wash',color:raw.color??'#7fa9b5',
        contours:Number(raw.contours)*(mode==='contour'?.85:mode==='bands'?.3:.28)/.85,
        washOpacity:mode==='contour'?.12:1,quantization:mode==='bands'?1:0,bandCount:7}:structuredClone(raw));
    // The old selector is consumed, not retained as a second competing setting.
    if(legacy)delete /** @type {Record<string,unknown>} */(m).interpretation;
    if(typeof m.id!=='string'||!m.id.trim()||m.id.length>256||m.id.startsWith('builtin:')||typeof m.name!=='string'||!m.name.trim()||m.name.length>256||m.renderer!=='watercolor-wash'||
        ![m.pigment,m.contours,m.grain,m.washOpacity,m.quantization].every(v=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=1)||typeof m.exposure!=='number'||!Number.isFinite(m.exposure)||m.exposure<=0||m.exposure>1e20)throw Error('Material needs an identity, name, watercolor-wash renderer, pigment/contours/grain/washOpacity/quantization in 0–1 and positive exposure (up to 1e20).');
    if(typeof m.color!=='string'||!/^#[0-9a-f]{6}$/i.test(m.color))throw Error('Pigment color must be a six-digit hex color.');
    if(!Number.isInteger(m.bandCount)||m.bandCount<2||m.bandCount>256)throw Error('Band count must be an integer from 2 to 256.');
    return m;
}
/** @param {import('./styles.js').Atlas} atlas */
export function resolveMaterial(atlas){return atlas.materials?.find(m=>m.id===atlas.activeMaterialId)??compatibilityMaterial;}
