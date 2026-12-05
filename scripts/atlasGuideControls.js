// @ts-check
import {shouldSyncDocumentInput} from './liveDocumentForm.js';
/** @param {HTMLElement} parent @param {AbortSignal} signal
 * @param {(key:string,value:string|number|null|undefined)=>void} change */
export function createGuideControls(parent,signal,change){
 const fields=document.createElement('fieldset'),legend=document.createElement('legend');legend.textContent='Stems and footprints';fields.append(legend);parent.append(fields);
 /** @type {Map<keyof import('../libraries/atlas/guides.js').Guides,HTMLInputElement>} */const inputs=new Map();
 for(const [key,label]of /** @type {[keyof import('../libraries/atlas/guides.js').Guides,string][]} */([
  ['stemColor','Stem color'],['stemOpacity','Stem opacity'],['footprintColor','Footprint color'],['footprintOpacity','Footprint opacity'],['footprintSizePixels','Footprint diameter (px)']
 ])){
  const row=document.createElement('label'),input=document.createElement('input');input.setAttribute('aria-label',label);
  const color=key.endsWith('Color');input.type=color?'color':'number';if(!color){input.min=key==='footprintSizePixels'?'1':'0';input.max=key==='footprintSizePixels'?'256':'1';input.step=key==='footprintSizePixels'?'1':'.01';}
  input.addEventListener('input',()=>{if(input.value==='')return;change(key,color?input.value:Number(input.value));},{signal});row.append(label,input);inputs.set(key,input);
  for(const [label,value]of /** @type {[string,null|undefined][]} */([['Inherit',undefined],['Reset',null]])){
   const button=document.createElement('button');button.type='button';button.textContent=label;button.addEventListener('click',()=>change(key,value),{signal});row.append(button);
  }fields.append(row);
 }
 const help=document.createElement('small');help.textContent='Appearance changes the guides, not object positions. Stems use a one-pixel line. Visibility switches above hide guide art; selection and movement remain available.';fields.append(help);
 return {
  /** @param {import('../libraries/atlas/guides.js').Guides} guides @param {boolean} disabled */
  sync(guides,disabled){for(const [key,input]of inputs){if(shouldSyncDocumentInput(input))input.value=String(guides[key]);input.disabled=disabled;}for(const button of fields.querySelectorAll('button'))button.disabled=disabled;}
 };
}
