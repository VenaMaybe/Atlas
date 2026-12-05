// @ts-check
import {shouldSyncDocumentInput} from './liveDocumentForm.js';
import {labelAnchors} from '../libraries/atlas/labels.js';
/** @param {HTMLElement} host @param {AbortSignal} signal @param {(key:string,value:unknown)=>void} change @param {boolean} [entity] */
export function createLabelControls(host,signal,change,entity=false){
 const group=document.createElement('fieldset'),legend=document.createElement('legend');legend.textContent=entity?'Label placement override':'Label filters and placement';group.append(legend);host.append(group);
 /** @type {Map<string,HTMLInputElement|HTMLSelectElement>} */const fields=new Map();
 const definitions=[['mode','Label placement mode'],['importance','Label importance'],['types','Label class filter'],['contents','Label content filter'],['anchors','Label anchor order'],['preferredAnchor','Label preferred anchor'],['gapPixels','Label gap (px)'],['paddingPixels','Label collision padding (px)'],['hysteresisPixels','Label stability margin (px)'],['fadeMs','Label fade-in (ms)'],['selectedReveal','Reveal selected labels'],['leaderLines','Label leader lines'],['debug','Label collision debug'],...(entity?[['alternateText','Alternate label text'],['pinned','Pin label offset'],['offsetX','Label offset X (px)'],['offsetY','Label offset Y (px)']]:[])];
 for(const [key,label]of definitions){
  const row=document.createElement('label'),input=['mode','preferredAnchor'].includes(key)?document.createElement('select'):document.createElement('input');input.setAttribute('aria-label',label);row.append(label,input);group.append(row);fields.set(key,input);
  if(input instanceof HTMLSelectElement){for(const v of key==='mode'?['auto','always','hidden']:['auto',...labelAnchors])input.add(new Option(v,v));}
  else if(['selectedReveal','leaderLines','debug','pinned'].includes(key))input.type='checkbox';
  else if(['importance','gapPixels','paddingPixels','hysteresisPixels','fadeMs','offsetX','offsetY'].includes(key)){input.type='number';input.step='any';input.min=['importance','offsetX','offsetY'].includes(key)?'-10000':'0';input.max=key==='importance'?'1000000':key==='fadeMs'?'1000':key.startsWith('offset')?'10000':'256';}
  else input.type='text';
  const update=()=>{const v=input instanceof HTMLInputElement&&input.type==='checkbox'?input.checked:input instanceof HTMLInputElement&&input.type==='number'?Number(input.value):['types','contents','anchors'].includes(key)?input.value.split(',').map(s=>s.trim()).filter(Boolean):input.value;change(key,v);};input.addEventListener('change',update,{signal});input.addEventListener('input',update,{signal});
 }
 const help=document.createElement('p');help.className='atlas-field-help';help.textContent='Class filter: comma-separated object types (star, planet, celestialGroup…); empty means all. Content filter: name, properName, bayer, flamsteed, catalogIds. Typography chooses which allowed fields are actually drawn. Hidden classes/content and the names layer always win over selection or Always. Pins are CSS-pixel offsets from the object, shared across cameras; clipped pins stay hidden. Always/selected labels can overlap when no clear position fits.';group.append(help);
 const reset=document.createElement('button');reset.type='button';reset.textContent='Inherit label settings';reset.addEventListener('click',()=>change('',undefined),{signal});group.append(reset);
 return {
  /** @param {import('../libraries/atlas/labels.js').LabelPolicy} policy @param {boolean} blocked */sync(policy,blocked){for(const [key,input]of fields){const v=policy[/** @type {keyof typeof policy} */(key)];if(input instanceof HTMLInputElement&&input.type==='checkbox')input.checked=!!v;else if(shouldSyncDocumentInput(input))input.value=Array.isArray(v)?v.join(', '):String(v);input.disabled=blocked;}reset.disabled=blocked;}};
}
