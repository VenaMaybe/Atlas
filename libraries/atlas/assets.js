// @ts-check
import {compileAtlas} from './styles.js';
import {compatibilityMaterial} from './materials.js';
import {symbolCategories} from './symbols.js';
/** @typedef {'style'|'material'} AssetKind */
/** @typedef {import('./styles.js').Style|import('./materials.js').Material} Asset */
/** Storage adapters are the only kind-specific lifecycle operations. */
const definitions={
 style:{fallbackId:'builtin:compatibility',fallbackName:'Compatibility',
  /** @param {import('./styles.js').Atlas} atlas */records:atlas=>atlas.styles,
  /** @param {import('./styles.js').Atlas} atlas @param {Asset[]} records */replace(atlas,records){atlas.styles=/** @type {import('./styles.js').Style[]} */(records);},
  /** @param {import('./styles.js').Atlas} atlas */active:atlas=>atlas.activeStyleId,
  /** @param {import('./styles.js').Atlas} atlas @param {string} id */activate(atlas,id){atlas.activeStyleId=id;},
  /** @param {import('./styles.js').Atlas} atlas @param {string} id */dependents(atlas,id){return atlas.styles.filter(s=>s.extends===id).map(child=>independentStyle(atlas,child));},
  /** @param {Asset} origin @param {string} id @param {boolean} duplicate @returns {Asset} */create(origin,id,duplicate){return duplicate?{...structuredClone(origin),id,name:'Copied atlas style'}:{id,name:'New atlas style',extends:origin.id,variants:{}};}
 },
 material:{fallbackId:compatibilityMaterial.id,fallbackName:compatibilityMaterial.name,
  /** @param {import('./styles.js').Atlas} atlas */records:atlas=>atlas.materials??[],
  /** @param {import('./styles.js').Atlas} atlas @param {Asset[]} records */replace(atlas,records){atlas.materials=/** @type {import('./materials.js').Material[]} */(records);},
  /** @param {import('./styles.js').Atlas} atlas */active:atlas=>atlas.activeMaterialId??compatibilityMaterial.id,
  /** @param {import('./styles.js').Atlas} atlas @param {string} id */activate(atlas,id){atlas.activeMaterialId=id;},
  /** @returns {import('./styles.js').Style[]} */dependents(){return [];},
  /** @param {Asset} origin @param {string} id @returns {Asset} */create(origin,id){return {...structuredClone(origin),id,name:'New watercolor material'};}
 }
};
/** @param {string} key */
export function assetIdentity(key){const split=key.indexOf(':'),kind=key.slice(0,split);if(kind!=='style'&&kind!=='material')throw Error('Expected a style or material asset.');return {kind:/** @type {AssetKind} */(kind),id:key.slice(split+1)};}
/** @param {import('./styles.js').Atlas} atlas @param {AssetKind} kind */
export function activeAssetKey(atlas,kind){return kind+':'+definitions[kind].active(atlas);}
/** Shared button state: previews/drafts never make a custom asset undeletable.
 * @param {import('./styles.js').Atlas} atlas @param {string} key */
export function assetState(atlas,key){const {kind,id}=assetIdentity(key),definition=definitions[kind],builtin=id.startsWith('builtin:'),missing=!builtin&&!definition.records(atlas).some(a=>a.id===id),active=definition.active(atlas)===id;return {active,canDelete:!builtin&&!missing,deleteLabel:active&&!builtin?'Delete and use default':'Delete',deleteTitle:builtin?'Built-in presets cannot be deleted.':missing?'This asset has already been deleted.':`Delete this asset.${active?' Use '+definition.fallbackName+' instead.':''} Dependent appearances and unfinished drafts are preserved. Undo restores the saved assets.`};}
/** @param {import('./styles.js').Atlas} atlas @param {string} key */
export function activateAsset(atlas,key){const {kind,id}=assetIdentity(key);definitions[kind].activate(atlas,id);}
/** @param {import('./styles.js').Atlas} atlas @param {AssetKind} kind @param {Asset} asset */
export function insertAsset(atlas,kind,asset){const definition=definitions[kind];definition.replace(atlas,[...definition.records(atlas),asset]);definition.activate(atlas,asset.id);return kind+':'+asset.id;}
/** @param {import('./styles.js').Atlas} atlas @param {AssetKind} kind @param {Asset} origin @param {string} id @param {boolean} duplicate */
export function createAsset(atlas,kind,origin,id,duplicate){const asset=definitions[kind].create(origin,id,duplicate);insertAsset(atlas,kind,asset);return asset;}
/** Preserve inheritance semantics, including null resets and contextual name expressions.
 * @param {import('./styles.js').Atlas} atlas @param {import('./styles.js').Style} child */
function independentStyle(atlas,child){
 /** @type {import('./styles.js').Style['variants']} */const variants={};
 for(const variant of /** @type {import('./styles.js').Variant[]} */(['dark','light'])){
  const compiled=compileAtlas({...atlas,activeStyleId:child.id},variant);
  /** @type {import('./styles.js').NamePatch} */let names={};
  /** @type {import('./styles.js').Style[]} */const ancestors=[];
  for(let style=child;style;style=/** @type {import('./styles.js').Style} */(atlas.styles.find(s=>s.id===style.extends)))ancestors.unshift(style);
  for(const style of ancestors)names={...names,...style.variants[variant]?.names};
  variants[variant]={palette:compiled.palette,visibility:compiled.visibility,guides:compiled.guides,labels:compiled.labels,typography:compiled.typography,names,symbols:Object.fromEntries(symbolCategories.map(type=>[type,compiled.resolveSymbol(type)]))};
 }
 return {...child,extends:null,variants};
}
/** Pure removal plan. The host patches authored sources and publishes one transaction.
 * @param {import('./styles.js').Atlas} value @param {string} key */
export function removeAsset(value,key){
 const {kind,id}=assetIdentity(key),state=assetState(value,key);if(!state.canDelete)throw Error(id.startsWith('builtin:')?'Built-in assets cannot be deleted.':'This asset has already been deleted.');
 const atlas=structuredClone(value),definition=definitions[kind];
 const replacements=definition.dependents(value,id);
 if(replacements.length)atlas.styles=atlas.styles.map(style=>replacements.find(r=>r.id===style.id)??style);
 // Restore the default explicitly; never leave an active or inheritance reference dangling.
 if(state.active)definition.activate(atlas,definition.fallbackId);
 definition.replace(atlas,definition.records(atlas).filter(asset=>asset.id!==id));
 if(atlas.sources)delete atlas.sources[key];
 return {atlas,nextTarget:activeAssetKey(atlas,kind),affectedKeys:[key,...replacements.map(style=>'style:'+style.id)]};
}
